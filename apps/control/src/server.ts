// One HTTP server, routed by Host:
//
// Control host (AL_PUBLIC_BASE_URL / Railway domain):
//   GET  /healthz
//   POST /mcp/:key                 MCP connector (key in path until OAuth replaces it)
//   PUT  /upload/:id/:path         single-use uploads handed out by import_artifact
//   /__al/login|auth|logout        owner sign-in (magic link)
//   GET  /                         redirects to the most recently published public app
//   /console, /console/p/:slug     owner console
//   /preview/:deployment/…         any deployment, owner only
//
// Any other host that is attached to a project:
//   /__al/login|auth|logout        viewer sign-in for that project
//   everything else                the project's live deployment, signed-in viewers only

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual, createHash } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Store, type ProjectRow } from "../../../packages/core/src/store.ts";
import { buildMcpServer, type PendingUpload } from "./mcp.ts";
import { makeMailer, type Mailer, currentEmail, requestLink, completeSignIn, signOut, loginPage, page, normalizeEmail, allowedBy, safeReturn, escapeHtml } from "./auth.ts";
import { serveFromDeployment, securityHeaders } from "./serve.ts";
import { projectsPage, projectPage } from "./console.ts";
import { stageVerifyMaybePromote, projectLayers } from "./deploy.ts";

const MAX_BODY = 20 * 1024 * 1024;

export interface ControlConfig {
  port: number;
  dataDir: string;
  connectorKey: string;
  ownerEmail: string;
  publicBaseUrl: string;
  /** Separate origin for public apps, so artifact code never runs on the console's origin. */
  appsBaseUrl?: string;
  mailer?: Mailer;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let n = 0;
    req.on("data", (c: Buffer) => { n += c.length; if (n > MAX_BODY) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readForm(req: IncomingMessage): Promise<URLSearchParams> {
  return new URLSearchParams((await readBody(req)).toString("utf8"));
}

function keyOk(given: string, expected: string): boolean {
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Reject cross-site form posts (on top of SameSite=Lax cookies). */
function sameOrigin(req: IncomingMessage, host: string): boolean {
  const o = req.headers.origin;
  if (!o) return true; // non-browser clients; the session cookie is still required
  try { return new URL(o).host === host; } catch { return false; }
}

function html(res: ServerResponse, status: number, body: string) {
  res.writeHead(status, { ...securityHeaders("text/html; charset=utf-8"), "cache-control": "no-store" }).end(body);
}

export function createControlServer(cfg: ControlConfig) {
  const store = new Store(cfg.dataDir);
  const uploads = new Map<string, PendingUpload>();
  const mailer = cfg.mailer ?? makeMailer(process.env);
  const controlHost = new URL(cfg.publicBaseUrl).host.toLowerCase();
  const appsBaseUrl = cfg.appsBaseUrl?.replace(/\/$/, "");
  const appsHost = appsBaseUrl ? new URL(appsBaseUrl).host.toLowerCase() : undefined;
  const linkFor = (p: ProjectRow) => p.access === "public" && appsBaseUrl ? `${appsBaseUrl}/${p.public_path}/` : undefined;
  const owner = cfg.ownerEmail.toLowerCase();
  const mailWarning = mailer.describe.startsWith("server log")
    ? `<div class="warn"><b>Sign-in emails aren't being sent.</b> No mail provider is configured, so sign-in links are written to the server log. Set <code>RESEND_API_KEY</code> and <code>AL_MAIL_FROM</code> before giving anyone else access.</div>` : "";

  async function authRoutes(req: IncomingMessage, res: ServerResponse, url: URL, host: string, siteName: string, isAllowed: (email: string) => boolean): Promise<boolean> {
    if (url.pathname === "/__al/login" && req.method === "GET") {
      html(res, 200, loginPage(siteName, safeReturn(url.searchParams.get("return_to"))));
      return true;
    }
    if (url.pathname === "/__al/login" && req.method === "POST") {
      if (!sameOrigin(req, host)) { res.writeHead(403).end(); return true; }
      const form = await readForm(req);
      const email = normalizeEmail(form.get("email") ?? "");
      if (email) {
        await requestLink({ store, mailer, email, host, returnTo: safeReturn(form.get("return_to")), allowed: isAllowed(email), siteName })
          .catch(err => console.error("[auth] sending link failed:", err.message));
      }
      html(res, 200, loginPage(siteName, "/", true));
      return true;
    }
    if (url.pathname === "/__al/auth" && req.method === "GET") { completeSignIn(store, req, res, host, url.searchParams.get("t") ?? ""); return true; }
    if (url.pathname === "/__al/logout" && req.method === "POST") { signOut(store, req, res); return true; }
    return false;
  }

  function requireSignIn(req: IncomingMessage, res: ServerResponse, url: URL) {
    res.writeHead(303, { location: `/__al/login?return_to=${encodeURIComponent(url.pathname + url.search)}`, "cache-control": "no-store" }).end();
  }

  async function controlRoutes(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (url.pathname === "/healthz") { res.writeHead(200, { "content-type": "text/plain" }).end("ok"); return; }

    const mcp = url.pathname.match(/^\/mcp\/([^/]+)\/?$/);
    if (mcp) {
      if (!keyOk(mcp[1], cfg.connectorKey)) { res.writeHead(404).end(); return; }
      if (req.method !== "POST") { res.writeHead(405, { allow: "POST" }).end(); return; }
      const body = JSON.parse((await readBody(req)).toString("utf8") || "null");
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      const mcpServer = buildMcpServer({ store, userId: owner, publicBaseUrl: cfg.publicBaseUrl, uploads, linkFor });
      res.on("close", () => { transport.close(); mcpServer.close(); });
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, body);
      return;
    }

    // Single-use upload targets handed out by import_artifact (called without file contents).
    // The id is the credential: 256 random bits, 15 minutes, declared paths and sha256 only.
    const up = url.pathname.match(/^\/upload\/([A-Za-z0-9_-]{43})\/(.+)$/);
    if (up) {
      if (req.method !== "PUT" && req.method !== "POST") { res.writeHead(405, { allow: "PUT" }).end(); return; }
      const u = uploads.get(up[1]);
      if (!u || u.expiresAt < Date.now()) { res.writeHead(404, { "content-type": "text/plain" }).end("unknown or expired upload id\n"); return; }
      const path = up[2].split("/").map(decodeURIComponent).join("/");
      const exp = u.expected.get(path);
      if (!exp) { res.writeHead(404, { "content-type": "text/plain" }).end(`${path} was not declared\n`); return; }
      const body = await readBody(req);
      const got = createHash("sha256").update(body).digest("hex");
      if (got !== exp.sha256) {
        res.writeHead(422, { "content-type": "text/plain" }).end(`refused ${path}: received ${body.length} bytes with sha256 ${got}, expected ${exp.sha256}. Upload the unchanged file.\n`);
        return;
      }
      u.received.set(path, new Uint8Array(body));
      res.writeHead(200, { "content-type": "text/plain" }).end(`ok ${path} ${got}\n`);
      return;
    }

    // The root sends visitors to the most recently published public app (on the apps domain).
    // The console lives at /console.
    if (url.pathname === "/" && (req.method === "GET" || req.method === "HEAD")) {
      const featured = store.latestPublicLive();
      const link = featured && linkFor(featured);
      if (link) { res.writeHead(302, { location: link, "cache-control": "no-store" }).end(); return; }
    }

    if (await authRoutes(req, res, url, controlHost, "assignlink", email => email === owner)) return;

    // Everything below is owner-only.
    const email = currentEmail(store, req, controlHost);
    if (email !== owner) { requireSignIn(req, res, url); return; }

    if (url.pathname === "/console" || url.pathname === "/console/") {
      html(res, 200, projectsPage(store, owner, mailWarning, linkFor)); return;
    }

    const pv = url.pathname.match(/^\/preview\/(dep_[a-z0-9]+)(\/.*)?$/);
    if (pv) {
      if (!pv[2]) { res.writeHead(301, { location: `/preview/${pv[1]}/` }).end(); return; }
      if (!store.getDeployment(pv[1])) { res.writeHead(404).end("not found"); return; }
      serveFromDeployment(store, req, res, pv[1], pv[2]);
      return;
    }

    const img = url.pathname.match(/^\/console\/capture\/(dep_[a-z0-9]+)\/(screenshot|diff)\.png$/);
    if (img) {
      const d = store.getDeployment(img[1]);
      const hash = d?.verify_json ? JSON.parse(d.verify_json)[img[2]] : undefined;
      if (!hash) { res.writeHead(404).end("not found"); return; }
      res.writeHead(200, { ...securityHeaders("image/png"), "cache-control": "private, max-age=86400" }).end(store.getBlob(hash));
      return;
    }

    const cp = url.pathname.match(/^\/console\/p\/([a-z0-9-]+)\/?$/);
    if (cp) {
      const p = store.getProject(cp[1]);
      if (!p) { res.writeHead(404).end("not found"); return; }
      if (req.method === "POST") {
        if (!sameOrigin(req, controlHost)) { res.writeHead(403).end(); return; }
        const msg = await consoleAction(p, await readForm(req));
        res.writeHead(303, { location: `/console/p/${p.slug}${msg ? `?m=${encodeURIComponent(msg)}` : ""}` }).end();
        return;
      }
      const m = url.searchParams.get("m");
      html(res, 200, projectPage(store, owner, store.getProject(p.id)!, mailWarning + (m ? `<div class="warn">${escapeHtml(m)}</div>` : ""), linkFor));
      return;
    }

    res.writeHead(404, { "content-type": "text/plain" }).end("not found");
  }

  async function consoleAction(p: ProjectRow, f: URLSearchParams): Promise<string> {
    try {
      switch (f.get("do")) {
        case "stage": {
          const o = await stageVerifyMaybePromote(store, p.id, owner);
          return `Built ${o.deployment.id}. ${o.report ? `Render check: ${o.report.summary}` : `Render check didn't complete: ${o.verifyError}`}${o.promoted ? " Published automatically." : ""}`;
        }
        case "promote": { store.promote(p.id, f.get("deployment") ?? "", owner); return "Published."; }
        case "layers": {
          const hide = (f.get("hide") ?? "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
          if (hide.some(h => /[{}<>;]/.test(h))) return "Selectors can't contain { } < > or ;";
          store.setProjectLayers(p.id, { ...projectLayers(store, p.id), fonts: f.get("font_inter") ? ["inter"] : [], hide }, owner);
          return "Layer saved. Build the latest version to apply it.";
        }
        case "add_viewer": {
          const v = (f.get("pattern") ?? "").trim().toLowerCase();
          if (!(normalizeEmail(v) || /^@[a-z0-9.-]+\.[a-z]{2,}$/.test(v))) return "Enter an email or @domain.";
          store.addViewer(p.id, v, owner); return `${v} can now sign in.`;
        }
        case "access": {
          const a = f.get("access") === "signin" ? "signin" : "public";
          store.setAccess(p.id, a, owner);
          return a === "public" ? "Anyone with the link can now open it." : "Now sign-in only: viewers open it on its custom domain.";
        }
        case "remove_viewer": { store.removeViewer(p.id, f.get("pattern") ?? "", owner); return "Access removed."; }
        case "add_domain": {
          const h = (f.get("hostname") ?? "").trim().toLowerCase();
          if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(h) || h === controlHost) return "Enter a hostname like dashboard.example.com.";
          if (store.projectForHost(h)) return "That domain is already in use.";
          store.addDomain(p.id, h, owner); return `${h} added. Attach it on the hosting side and point DNS here.`;
        }
      }
      return "";
    } catch (err) {
      return `Couldn't do that: ${(err as Error).message}`;
    }
  }

  /** The shared apps origin: public projects only, by unguessable path. Sets no cookies. */
  function publicAppRoutes(req: IncomingMessage, res: ServerResponse, url: URL) {
    const m = url.pathname.match(/^\/([a-z0-9-]{8,80})(\/.*)?$/);
    const p = m ? store.projectByPublicPath(m[1]) : undefined;
    if (!m || !p || p.access !== "public") { res.writeHead(404, { "content-type": "text/plain" }).end("not found"); return; }
    if (!m[2]) { res.writeHead(301, { location: `/${m[1]}/` }).end(); return; }
    if (!p.live_deployment_id) { html(res, 503, page(p.name, `<h1>${escapeHtml(p.name)}</h1><p>This hasn't been published yet.</p>`)); return; }
    serveFromDeployment(store, req, res, p.live_deployment_id, m[2]);
  }

  async function appRoutes(req: IncomingMessage, res: ServerResponse, url: URL, host: string, p: ProjectRow) {
    if (p.access === "public") {
      if (!p.live_deployment_id) { html(res, 503, page(p.name, `<h1>${escapeHtml(p.name)}</h1><p>This hasn't been published yet.</p>`)); return; }
      serveFromDeployment(store, req, res, p.live_deployment_id, url.pathname); return;
    }
    const isAllowed = (email: string) => email === owner || allowedBy(store.listViewers(p.id), email);
    if (url.pathname.startsWith("/__al/") && !url.pathname.startsWith("/__al/fonts/") && url.pathname !== "/__al/layer.css") {
      if (await authRoutes(req, res, url, host, p.name, isAllowed)) return;
    }
    const email = currentEmail(store, req, host);
    if (!email) { requireSignIn(req, res, url); return; }
    if (!isAllowed(email)) {
      html(res, 403, page("No access", `<h1>No access</h1><p>${escapeHtml(email)} doesn't have access to ${escapeHtml(p.name)}. Ask the person who shared it to add you.</p><form method="post" action="/__al/logout"><button type="submit">Use a different email</button></form>`));
      return;
    }
    if (!p.live_deployment_id) { html(res, 503, page(p.name, `<h1>${escapeHtml(p.name)}</h1><p>This hasn't been published yet.</p>`)); return; }
    serveFromDeployment(store, req, res, p.live_deployment_id, url.pathname);
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://x");
      const host = (req.headers.host ?? "").toLowerCase();
      // Health, the connector and uploads authenticate by their own secrets, so they answer on any host.
      const hostFree = url.pathname === "/healthz" || /^\/(mcp|upload)\//.test(url.pathname);
      if (host === controlHost || hostFree) { await controlRoutes(req, res, url); return; }
      if (appsHost && host === appsHost) { publicAppRoutes(req, res, url); return; }
      const p = store.projectForHost(host.replace(/:\d+$/, ""));
      if (p) { await appRoutes(req, res, url, host.replace(/:\d+$/, ""), p); return; }
      res.writeHead(404, { "content-type": "text/plain" }).end("unknown site");
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" }).end("internal error");
    }
  });
  return { server, store };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const env = process.env;
  const cfg: ControlConfig = {
    port: Number(env.PORT ?? 8080),
    dataDir: env.AL_DATA_DIR ?? ".data",
    connectorKey: env.AL_CONNECTOR_KEY ?? "",
    ownerEmail: env.AL_OWNER_EMAIL ?? "",
    publicBaseUrl: (env.AL_PUBLIC_BASE_URL
      ?? (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : `http://localhost:${env.PORT ?? 8080}`)).replace(/\/$/, ""),
    appsBaseUrl: env.AL_APPS_BASE_URL || undefined,
  };
  if (cfg.connectorKey.length < 32) { console.error("AL_CONNECTOR_KEY must be set (32+ random characters)."); process.exit(1); }
  if (!normalizeEmail(cfg.ownerEmail)) { console.error("AL_OWNER_EMAIL must be set to the owner's email."); process.exit(1); }
  const { server } = createControlServer(cfg);
  server.listen(cfg.port, () => console.log(`assignlink on :${cfg.port}, control host ${new URL(cfg.publicBaseUrl).host}`));
}
