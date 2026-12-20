// One HTTP server, routed by Host.
//
// Control host (the product):
//   /                    landing (drop a file, or connect Claude)
//   /mcp                 MCP connector, OAuth bearer tokens (/mcp/:key: legacy owner key)
//   /oauth/*, /.well-known/*   connector sign-in (one-click anonymous connect)
//   /upload/:id/:path    single-use uploads handed out by publish
//   /publish             web upload (paste/drop) -> link moment
//   /claim/:token        open an unclaimed space from a publish reply; /claim to add an email
//   /__al/*              sign-in by magic link
//   /l/:slug             the link moment
//   /s, /s/a/:slug, /s/p/:slug, /s/p/new, /s/settings    the space
//   /thumb/:dep.png      version thumbnails (space members only)
//
// Apps host: /<public path>/ for every artifact and portal (wrapper + sandboxed content).
// Any other host attached to an artifact or portal: that artifact or portal at its root.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Store, type ProjectRow } from "../../../packages/core/src/store.ts";
import { Accounts, VISIBILITIES, type Portal, type User, type Visibility, type Role, type Space } from "../../../packages/core/src/accounts.ts";
import { buildMcpServer, type PendingUpload, type FileIn, publishFiles, finishUpload } from "./mcp.ts";
import { page as brandPage, escapeHtml } from "./auth.ts";
import { startHtml, startMarkdown } from "./start.ts";
import { themeChoice, themeCookie, type ThemeChoice } from "./theme.ts";
import { termsHtml, privacyHtml } from "./legal.ts";
const ICONS: Record<string, [string, string]> = {
  "/favicon.ico": ["image/x-icon", "favicon.ico"], "/favicon.svg": ["image/svg+xml", "favicon.svg"],
  "/apple-touch-icon.png": ["image/png", "apple-touch-icon.png"], "/icon-192.png": ["image/png", "icon-192.png"], "/og.jpg": ["image/jpeg", "og.jpg"],
};
import { GUIDES, guide, guideHtml, guideMarkdown, guidesIndexHtml, guidesMarkdown, sitemapXml, INDEXABLE, ROBOTS_CONTROL } from "./guides.ts";
import { makeMailer, type Mailer, currentUser, requestLink, completeSignIn, signOut, loginPage, normalizeEmail, safeReturn, startSession, page as smallPage } from "./auth.ts";
import { createOAuth } from "./oauth.ts";
import { createAppsHandlers } from "./apps.ts";
import { loadSigningKey, signContentPath } from "./sign.ts";
import { landingHtml } from "./landing.ts";
import { linkMomentPage, spacePage, artifactPage, portalPageUi, settingsPage, type UiContext, keepNotice, dnsHost } from "./ui.ts";
import { stageVerifyMaybePromote, projectLayers, proposedLayers } from "./deploy.ts";
import { railwayProvider, cloudflareProvider, createDomainService, type DomainProvider } from "./domains.ts";
import { fontRegistry } from "../../../packages/builder/src/build.ts";

const MAX_BODY = 20 * 1024 * 1024;
const PUBLISH_MAX_MB = 5;
const PUBLISH_MAX_FILES = 100;
const UNCLAIMED_DAYS = 7;

/** Publishes per address per hour without an account: enough for real use, not for mass hosting. */
function rateLimiter(perHour: number) {
  const seen = new Map<string, number[]>();
  return {
    take(key: string): boolean {
      const now = Date.now(), recent = (seen.get(key) ?? []).filter(t => now - t < 3600_000);
      if (recent.length >= perHour) { seen.set(key, recent); return false; }
      recent.push(now); seen.set(key, recent);
      if (seen.size > 50_000) seen.clear();
      return true;
    },
  };
}
function clientIp(req: IncomingMessage): string {
  return String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() || req.socket.remoteAddress || "?";
}

type PublishBody = { files: FileIn[]; title?: string; filename?: string };
/** What an agent or the drop box sends: raw HTML, a form (fields or files), or JSON with files. */
async function readPublishBody(req: IncomingMessage): Promise<PublishBody> {
  const ctype = String(req.headers["content-type"] ?? "").toLowerCase();
  const raw = await readBody(req);
  if (raw.length > PUBLISH_MAX_MB * 1024 * 1024) throw new Error("too large");
  const enc = new TextEncoder();
  const files: FileIn[] = [];
  let title: string | undefined, filename: string | undefined;
  const add = (path: string, bytes: Uint8Array) => {
    const clean = path.replace(/\\/g, "/").replace(/^\.?\/+/, "");
    if (!clean || clean.split("/").some(seg => seg === ".." || seg === "" ) || clean.length > 200) throw new Error(`Bad file path: ${path}`);
    files.push({ path: clean, bytes });
  };
  if (ctype.startsWith("application/json")) {
    let j: any;
    try { j = JSON.parse(raw.toString("utf8")); } catch { throw new Error("The JSON body doesn't parse."); }
    title = typeof j.title === "string" ? j.title : undefined;
    if (typeof j.html === "string") add("index.html", enc.encode(j.html));
    for (const f of Array.isArray(j.files) ? j.files : []) {
      if (typeof f?.path !== "string") throw new Error("Each file needs a path.");
      if (typeof f.content === "string") add(f.path, enc.encode(f.content));
      else if (typeof f.content_base64 === "string") add(f.path, new Uint8Array(Buffer.from(f.content_base64, "base64")));
      else throw new Error(`No content for ${f.path}.`);
    }
  } else if (ctype.startsWith("multipart/form-data")) {
    const form = await new Request("http://local/", { method: "POST", headers: { "content-type": String(req.headers["content-type"]) }, body: new Uint8Array(raw) }).formData();
    for (const [k, v] of form.entries()) {
      if (typeof v === "string") {
        if (k === "title") title = v;
        else if (k === "filename") filename = v;
        else if (k === "html" && v.trim()) add("index.html", enc.encode(v));
      } else {
        const name = k === "file" || k === "files" || k === "files[]" || k === "html" ? v.name : k;
        add(name || "index.html", new Uint8Array(await v.arrayBuffer()));
      }
    }
  } else if (ctype.startsWith("application/x-www-form-urlencoded")) {
    const form = new URLSearchParams(raw.toString("utf8"));
    filename = form.get("filename") ?? undefined; title = form.get("title") ?? undefined;
    const html = form.get("html") ?? "";
    if (html.trim()) add("index.html", enc.encode(html));
  } else if (raw.length) {
    add("index.html", new Uint8Array(raw));
  }
  if (files.length > PUBLISH_MAX_FILES) throw new Error(`Too many files: up to ${PUBLISH_MAX_FILES}.`);
  // One HTML file under any name is the page.
  const htmls = files.filter(f => /\.html?$/i.test(f.path));
  if (!files.some(f => f.path === "index.html") && htmls.length === 1) { filename ??= htmls[0].path; htmls[0].path = "index.html"; }
  filename = filename?.replace(/[^\w.\- ]/g, "").slice(0, 80);
  return { files, title, filename };
}

export interface ControlConfig {
  port: number;
  dataDir: string;
  /** Legacy single-owner connector key (/mcp/:key). Optional. */
  connectorKey?: string;
  /** Owner bootstrapped on start; existing unowned artifacts join their space. Optional. */
  ownerEmail?: string;
  /** Optional one-time address and name for the owner's space, e.g. "newedition" / "New Edition". */
  ownerSubdomain?: string;
  ownerSpaceName?: string;
  publicBaseUrl: string;
  /** Origin for legacy public links (/<public path>/). */
  appsBaseUrl: string;
  /** Spaces live at <subdomain>.<spacesDomain>, e.g. nike.herkness.com. Optional. */
  spacesDomain?: string;
  /** Older addresses of the product that keep working (connector, uploads) and redirect people. */
  aliasControlHosts?: string[];
  mailer?: Mailer;
  domainProvider?: DomainProvider;
  /** Shared with the Cloudflare Worker in front of customer domains: requests carrying it may say which host they're for. */
  proxySecret?: string;
  signingKey?: string;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let n = 0;
    req.on("data", (c: Buffer) => { n += c.length; if (n > MAX_BODY) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
async function readForm(req: IncomingMessage): Promise<URLSearchParams> { return new URLSearchParams((await readBody(req)).toString("utf8")); }

function keyOk(given: string, expected: string | undefined): boolean {
  if (!expected) return false;
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const CONTROL_CSP = (apps: string) => `default-src 'self'; img-src 'self' data:; frame-src ${apps}; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`;

export function createControlServer(cfg: ControlConfig) {
  const store = new Store(cfg.dataDir);
  const accounts = new Accounts(store);
  const key = loadSigningKey(cfg.dataDir, cfg.signingKey);
  const uploads = new Map<string, PendingUpload>();
  const mailer = cfg.mailer ?? makeMailer(process.env);
  const controlOrigin = new URL(cfg.publicBaseUrl).origin;
  const controlHost = new URL(cfg.publicBaseUrl).host.toLowerCase();
  const appsOrigin = new URL(cfg.appsBaseUrl).origin;
  const appsHost = new URL(cfg.appsBaseUrl).host.toLowerCase();
  const owner = cfg.ownerEmail ? accounts.bootstrapOwner(cfg.ownerEmail, { subdomain: cfg.ownerSubdomain, spaceName: cfg.ownerSpaceName }) : undefined;
  // Cloudflare for SaaS when it's set up (no cap on customer domains); otherwise Railway's custom domains.
  const cf = cloudflareProvider(process.env);
  const domains = createDomainService(accounts, cfg.domainProvider ?? (cf.configured ? cf : railwayProvider(process.env, appsHost)));
  const proxySecret = cfg.proxySecret ?? process.env.HERKNESS_PROXY_SECRET;
  const interFont = readFileSync(new URL("../../../packages/builder/assets/fonts/inter/inter-latin-wght-normal.woff2", import.meta.url));

  const spacesDomain = cfg.spacesDomain?.toLowerCase();
  const aliases = new Set((cfg.aliasControlHosts ?? []).map(h => h.toLowerCase()).filter(h => h && h !== controlHost));
  const linkFor = (kind: "project" | "portal", row: ProjectRow | Portal) => {
    const active = accounts.domainsFor(kind, row.id).find(d => d.status === "active");
    if (active) return `https://${active.hostname}/`;
    const sub = row.space_id ? accounts.getSpace(row.space_id)?.subdomain : undefined;
    const path = (row as any).space_path ?? (row.space_id ? accounts.ensurePath(kind, row.id) : "");
    const own = row.space_id ? accounts.spaceDomain(row.space_id) : undefined;
    if (own?.status === "active" && path) return `https://${own.hostname}/${path}/`;
    if (spacesDomain && sub && path) return `https://${sub}.${spacesDomain}/${path}/`;
    return `${appsOrigin}/${row.public_path}/`;
  };
  const ui: UiContext = {
    store, accounts, appsOrigin, linkFor, dnsTarget: appsHost, mailWarning: mailer.describe.startsWith("server log"),
    previewSrc: dep => appsOrigin + signContentPath(key, dep), connectorUrl: `${controlOrigin}/mcp`, spacesDomain: cfg.spacesDomain,
  };

  const userOn = (req: IncomingMessage, host: string) => currentUser(accounts, req, host);

  const html = (res: ServerResponse, status: number, body: string, extra: Record<string, string> = {}) =>
    res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "same-origin",
      "strict-transport-security": "max-age=31536000", "content-security-policy": CONTROL_CSP(appsOrigin), ...extra }).end(body);
  const redirect = (res: ServerResponse, location: string, extra: Record<string, string> = {}) => res.writeHead(303, { location, "cache-control": "no-store", ...extra }).end();
  const publishLimiter = rateLimiter(10);
  const sameOrigin = (req: IncomingMessage, origin: string) => { const o = req.headers.origin; return !o || o === origin; };

  /** Sign-in on any host. Apps and custom domains use /__al/*; the product uses /login, /auth, /logout. */
  async function authRoutes(req: IncomingMessage, res: ServerResponse, url: URL, host: string, siteName: (rt: string) => string,
    canSignIn: (email: string, rt: string) => boolean, opts: { productSignup?: boolean; claimUser?: User; clean?: boolean; backdrop?: (rt: string) => Buffer | undefined } = {}): Promise<boolean> {
    const paths = opts.clean ? { login: "/login", auth: "/auth", logout: "/logout" } : { login: "/__al/login", auth: "/__al/auth", logout: "/__al/logout" };
    const is = (name: "login" | "auth" | "logout") => url.pathname === paths[name] || url.pathname === `/__al/${name}`;
    // On Herkness itself, signing in with nowhere else to go lands in your space, not the homepage.
    const home = (rt: string) => opts.clean && rt === "/" ? "/s" : rt;
    const rtParam = () => home(safeReturn(url.searchParams.get("next") ?? url.searchParams.get("return_to")));
    // A heavily reduced picture of what's behind the sign-in, for the blurred backdrop (no text survives).
    const backdropUrl = (rt: string) => opts.backdrop?.(rt) ? `/__al/backdrop.png?rt=${encodeURIComponent(rt)}` : undefined;
    if (url.pathname === "/__al/backdrop.png" && req.method === "GET") {
      const img = opts.backdrop?.(safeReturn(url.searchParams.get("rt")));
      if (!img) { res.writeHead(404).end(); return true; }
      res.writeHead(200, { "content-type": "image/png", "cache-control": "private, max-age=600", "x-content-type-options": "nosniff" }).end(img); return true;
    }
    if (is("login") && req.method === "GET") {
      const rt = rtParam();
      html(res, 200, loginPage(siteName(rt), rt, false, false, paths.login, backdropUrl(rt)));
      return true;
    }
    if (is("login") && req.method === "POST") {
      if (!sameOrigin(req, `https://${host}`) && !sameOrigin(req, `http://${host}`)) { res.writeHead(403).end(); return true; }
      const form = await readForm(req);
      const email = normalizeEmail(form.get("email") ?? "");
      const rt = home(safeReturn(form.get("return_to")));
      const claim = form.get("claim") === "1" && opts.claimUser && !opts.claimUser.email ? opts.claimUser : undefined;
      if (email) {
        await requestLink({ store, mailer, email, host, returnTo: rt, allowed: claim ? true : canSignIn(email, rt), siteName: siteName(rt), claimUserId: claim?.id, authPath: paths.auth })
          .catch(err => console.error("[auth] sending link failed:", err.message));
      }
      html(res, 200, loginPage(siteName(rt), rt, true, false, paths.login, backdropUrl(rt)));
      return true;
    }
    if (is("auth") && req.method === "GET") { completeSignIn(store, accounts, res, host, url.searchParams.get("t") ?? "", { productSignup: Boolean(opts.productSignup), loginPath: paths.login }); return true; }
    if (is("logout") && req.method === "POST") { signOut(accounts, req, res); return true; }
    return false;
  }
  const loginUrl = (next?: string) => next && next !== "/s" && next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login";

  const oauth = createOAuth({ accounts, origin: controlOrigin, currentUser: req => userOn(req, controlHost), readBody });
  const apps = createAppsHandlers({ store, accounts, key, controlOrigin, currentUser: userOn, authRoutes: (req, res, url, host, sn, cs, bd) => authRoutes(req, res, url, host, sn, cs, { backdrop: bd }) });

  /** The space a signed-in user is looking at: ?space=, else cookie, else their home space. */
  function currentSpace(req: IncomingMessage, url: URL, user: User): { space: Space & { role: Role }; spaces: Array<Space & { role: Role }>; setCookie?: string } {
    const spaces = accounts.spacesFor(user.id);
    if (!spaces.length) accounts.homeSpace(user.id);
    const all = spaces.length ? spaces : accounts.spacesFor(user.id);
    const want = url.searchParams.get("space") ?? (req.headers.cookie ?? "").match(/(?:^|;\s*)al_space=([^;]+)/)?.[1];
    const space = all.find(s => s.id === want) ?? all[0];
    return { space, spaces: all, setCookie: url.searchParams.get("space") ? `al_space=${space.id}; Path=/; Secure; SameSite=Lax; Max-Age=31536000` : undefined };
  }

  function mcpContext(user: User) {
    return { store, accounts, user, space: accounts.homeSpace(user.id), publicBaseUrl: cfg.publicBaseUrl, uploads, linkFor,
      domains: { service: domains, validHost, dnsTarget: appsHost, spacesDomain } };
  }

  async function controlRoutes(req: IncomingMessage, res: ServerResponse, url: URL) {
    const path = url.pathname;
    if (path === "/healthz") { res.writeHead(200, { "content-type": "text/plain" }).end("ok"); return; }
    const icon = ICONS[path];
    if (icon && req.method === "GET") { res.writeHead(200, { "content-type": icon[0], "cache-control": "public, max-age=86400" }).end(readFileSync(new URL(`../static/icons/${icon[1]}`, import.meta.url))); return; }
    if (path === "/static/inter-latin-wght-normal.woff2") { res.writeHead(200, { "content-type": "font/woff2", "cache-control": "public, max-age=31536000, immutable" }).end(interFont); return; }
    const sf = path.match(/^\/static\/fonts\/([a-z0-9-]+)\/([a-z0-9-]+\.woff2)$/);
    if (sf) {
      const f = fontRegistry()[sf[1]];
      if (!f || !f.files.some(x => x.file === sf[2])) { res.writeHead(404).end(); return; }
      res.writeHead(200, { "content-type": "font/woff2", "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*" })
        .end(readFileSync(new URL(`../../../packages/builder/assets/fonts/${sf[1]}/${sf[2]}`, import.meta.url)));
      return;
    }
    if (await oauth.handle(req, res, url)) return;

    // ---- MCP ----
    const legacy = path.match(/^\/mcp\/([^/]+)\/?$/);
    if (path === "/mcp" || path === "/mcp/" || legacy) {
      let user: User | undefined;
      if (legacy) { if (!keyOk(legacy[1], cfg.connectorKey) || !owner) { res.writeHead(404).end(); return; } user = accounts.getUser(owner.user.id); }
      else user = oauth.bearerUser(req);
      // Someone opened the connector address in a browser: show how to add it, instead of a bare 401.
      // Someone (or an agent) fetched the connector address directly: explain it. MCP clients ask for
      // text/event-stream or POST, and still get the 401 that starts sign-in.
      const accept = String(req.headers.accept ?? "");
      if (!legacy && !user && req.method === "GET" && !/text\/event-stream/.test(accept)) {
        if (/text\/html/.test(accept) && !/^text\/markdown/.test(accept)) return redirect(res, "/start#add");
        res.writeHead(200, { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=300" }).end(startMarkdown(`${controlOrigin}/mcp`)); return;
      }
      if (!user) { res.writeHead(401, { "www-authenticate": oauth.challenge, "content-type": "application/json" }).end(JSON.stringify({ error: "unauthorized", error_description: `This is the Herkness MCP connector. Add ${controlOrigin}/mcp as a custom connector in Claude (Settings → Plugins → Add → Add custom connector). Setup help: ${controlOrigin}/start.md` })); return; }
      if (req.method !== "POST") { res.writeHead(405, { allow: "POST" }).end(); return; }
      const body = JSON.parse((await readBody(req)).toString("utf8") || "null");
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      const mcpServer = buildMcpServer(mcpContext(user));
      res.on("close", () => { transport.close(); mcpServer.close(); });
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, body);
      return;
    }

    // ---- uploads (the id is the credential: 256 bits, 15 minutes, declared paths and sha256 only) ----
    const up = path.match(/^\/upload\/([A-Za-z0-9_-]{43})\/(.+)$/);
    if (up) {
      if (req.method !== "PUT" && req.method !== "POST") { res.writeHead(405, { allow: "PUT" }).end(); return; }
      const u = uploads.get(up[1]);
      if (!u || u.expiresAt < Date.now()) { res.writeHead(404, { "content-type": "text/plain" }).end("unknown or expired upload id\n"); return; }
      let p: string;
      try { p = up[2].split("/").map(decodeURIComponent).join("/"); } catch { res.writeHead(400).end(); return; }
      const exp = u.expected.get(p);
      if (!exp) { res.writeHead(404, { "content-type": "text/plain" }).end(`${p} was not declared\n`); return; }
      const body = await readBody(req);
      const got = createHash("sha256").update(body).digest("hex");
      if (got !== exp.sha256) { res.writeHead(422, { "content-type": "text/plain" }).end(`refused ${p}: received ${body.length} bytes with sha256 ${got}, expected ${exp.sha256}. Upload the unchanged file.\n`); return; }
      u.received.set(p, new Uint8Array(body));
      res.writeHead(200, { "content-type": "text/plain" }).end(`ok ${p} ${got}\n`);
      return;
    }

    // ---- drop page: when an AI can't upload from its sandbox, the person drops the file here instead ----
    const dm = path.match(/^\/u\/([A-Za-z0-9_-]{43})(\/finish)?$/);
    if (dm) {
      const u = uploads.get(dm[1]);
      const gone = !u || u.expiresAt < Date.now();
      if (dm[2]) {
        if (req.method !== "POST" || !sameOrigin(req, controlOrigin)) { res.writeHead(405).end(); return; }
        const json = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
        if (gone) return json(410, { error: "This link has expired. Ask your AI to publish again." });
        const missing = [...u!.expected.keys()].filter(p => !u!.received.has(p));
        if (missing.length) return json(409, { error: `Still missing: ${missing.join(", ")}` });
        const owner = accounts.getUser(u!.userId);
        if (!owner) return json(410, { error: "This link has expired. Ask your AI to publish again." });
        const r: any = await finishUpload(mcpContext(owner), u!);
        const text: string = r.content?.[0]?.text ?? "";
        return json(200, { url: r.structuredContent?.url ?? null, manage: r.structuredContent?.manage_url ?? null, error: r.isError ? "That didn’t work. Ask your AI to try again." : undefined });
      }
      if (req.method !== "GET") { res.writeHead(405).end(); return; }
      if (gone) { html(res, 410, smallPage("Link expired", `<h1>This link has expired</h1><p>Ask your AI to publish again. It'll give you a new one.</p>`)); return; }
      const files = [...u!.expected].map(([p, x]) => ({ path: p, name: p.split("/").pop(), sha256: x.sha256, done: u!.received.has(p) }));
      const one = files.length === 1;
      const body = `<h1>Drop in ${one ? "your file" : "your files"}</h1><p>${one ? `The one your AI gave you: <b>${escapeHtml(files[0].name)}</b>.` : `The ones your AI gave you: ${files.map(f => `<b>${escapeHtml(f.name)}</b>`).join(", ")}.`}</p>
<label class="drop" id="drop"><input type="file" id="pick" ${one ? "" : "multiple"} hidden><span id="dmsg">Drop it here, or click to choose</span></label>
<div id="out"></div>
<style>.drop{display:flex;align-items:center;justify-content:center;min-height:140px;margin:0 0 16px;padding:18px;border:1.5px dashed var(--line-hover);border-radius:14px;color:var(--muted);text-align:center;cursor:pointer;transition:border-color .15s,background .15s}.drop:hover,.drop.over{border-color:var(--ink);color:var(--ink)}.drop.busy{pointer-events:none;opacity:.6}#out .err{color:#c0392b;font-size:14px;margin:0 0 12px}#out .ok{margin:0 0 12px}</style>
<script>(function(){var F=${JSON.stringify(files).replace(/</g, "\\u003c")},ID=${JSON.stringify(dm[1])},drop=document.getElementById("drop"),pick=document.getElementById("pick"),msg=document.getElementById("dmsg"),out=document.getElementById("out");
function hex(b){return [].map.call(new Uint8Array(b),function(x){return ("0"+x.toString(16)).slice(-2)}).join("")}
function say(h){out.innerHTML=h}
function esc(t){var d=document.createElement("div");d.textContent=t;return d.innerHTML}
async function take(list){drop.classList.add("busy");msg.textContent="Uploading…";say("");
 for(var i=0;i<list.length;i++){var f=list[i],buf=await f.arrayBuffer(),h=hex(await crypto.subtle.digest("SHA-256",buf));
  var m=F.find(function(x){return x.sha256===h})||F.find(function(x){return x.name===f.name});
  if(!m){say('<p class="err">'+esc(f.name)+" isn't one of the files your AI asked for.</p>");continue}
  if(m.sha256!==h){say('<p class="err">That '+esc(f.name)+" isn't the same as the one your AI made. Use the file it gave you, unchanged.</p>");continue}
  var r=await fetch("/upload/"+ID+"/"+m.path.split("/").map(encodeURIComponent).join("/"),{method:"PUT",body:buf});if(r.ok)m.done=true;else say('<p class="err">Couldn’t upload '+esc(f.name)+". Try again.</p>")}
 var left=F.filter(function(x){return !x.done});drop.classList.remove("busy");
 if(left.length){msg.textContent="Now drop in: "+left.map(function(x){return x.name}).join(", ");return}
 msg.textContent="Publishing…";drop.classList.add("busy");
 var res=await fetch("/u/"+ID+"/finish",{method:"POST"}),j=await res.json().catch(function(){return{}});drop.style.display="none";
 if(j.url){say('<p class="ok"><b>It’s live.</b> Your AI can see it too.</p><div class="field"><code>'+esc(j.url)+'</code><button type="button" id="cp">Copy</button></div><a class="btn" href="'+esc(j.url)+'" target="_blank" rel="noopener">Open</a>');document.getElementById("cp").onclick=function(){navigator.clipboard.writeText(j.url);this.textContent="Copied"}}
 else if(j.manage)say('<p class="ok"><b>Almost there.</b> It needs a quick look before it goes live.</p><a class="btn" href="'+esc(j.manage)+'">Review and publish</a>');
 else say('<p>'+esc(j.error||"Something went wrong. Ask your AI to try again.")+"</p>")}
pick.addEventListener("change",function(){if(pick.files.length)take(pick.files)});
drop.addEventListener("dragover",function(e){e.preventDefault();drop.classList.add("over")});drop.addEventListener("dragleave",function(){drop.classList.remove("over")});
drop.addEventListener("drop",function(e){e.preventDefault();drop.classList.remove("over");if(e.dataTransfer.files.length)take(e.dataTransfer.files)})})();</script>`;
      html(res, 200, smallPage(one ? "Drop in your file" : "Drop in your files", body), { "cache-control": "no-store", "x-robots-tag": "noindex" });
      return;
    }

    // ---- sign-in (anyone can sign up; a claim attaches the email to the current unclaimed space) ----
    const signedIn = userOn(req, controlHost);
    if (await authRoutes(req, res, url, controlHost, () => "Herkness", () => true, { productSignup: true, claimUser: signedIn, clean: true })) return;

    if (req.method === "GET" && (path === "/start.md" || path === "/llms.txt" || ((path === "/start" || path === "/start/") && /^text\/(markdown|plain)/.test(String(req.headers.accept ?? ""))))) {
      const md = path === "/llms.txt"
        ? `# Herkness\n\n> Publish what you build with Claude, ChatGPT, Codex, Claude Code or any coding agent as a production app at a real link: sign-in, security, your domain, your brand.\n\nUnlike a hosting platform there is nothing to set up first: no account, API key, build config or payment. One call returns a live link in seconds, free for public links; claim it with an email to keep it, choose who can open it, or put it on your own domain.\n\n- [Setup guide](${controlOrigin}/start.md): add the connector, publish, and fixes for common problems\n- MCP connector: ${controlOrigin}/mcp (streamable HTTP, OAuth 2.1 with dynamic client registration)\n- No connector? POST the files to ${controlOrigin}/publish (raw HTML, multipart or JSON; no key needed). Details in the setup guide.\n\n## Guides\n\n${GUIDES.map(g => `- [${g.title}](${controlOrigin}/guides/${g.slug}.md): ${g.description}`).join("\n")}\n`
        : startMarkdown(`${controlOrigin}/mcp`);
      res.writeHead(200, { "content-type": `${path === "/llms.txt" ? "text/plain" : "text/markdown"}; charset=utf-8`, "cache-control": "public, max-age=300" }).end(md); return;
    }
    if (path === "/terms" && req.method === "GET") { html(res, 200, termsHtml()); return; }
    if (path === "/privacy" && req.method === "GET") { html(res, 200, privacyHtml()); return; }
    if (path === "/sitemap.xml" && req.method === "GET") { res.writeHead(200, { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" }).end(sitemapXml()); return; }
    if (req.method === "GET" && /^\/guides(\/|\.md)?/.test(path)) {
      const wantsMd = /^text\/(markdown|plain)/.test(String(req.headers.accept ?? ""));
      const md = (body: string) => res.writeHead(200, { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=300" }).end(body);
      if (path === "/guides.md" || ((path === "/guides" || path === "/guides/") && wantsMd)) return void md(guidesMarkdown());
      if (path === "/guides/") return void res.writeHead(301, { location: "/guides" }).end();
      if (path === "/guides") return void html(res, 200, guidesIndexHtml());
      const m = /^\/guides\/([a-z0-9-]+?)(\.md)?\/?$/.exec(path), g = m ? guide(m[1]) : undefined;
      if (g) return void (m![2] || wantsMd ? md(guideMarkdown(g)) : path.endsWith("/") ? res.writeHead(301, { location: `/guides/${g.slug}` }).end() : html(res, 200, guideHtml(g)));
      return void html(res, 404, guidesIndexHtml());
    }
    if ((path === "/start" || path === "/start/") && req.method === "GET") { html(res, 200, startHtml(`${controlOrigin}/mcp`)); return; }
    if (path === "/" && req.method === "GET") {
      // Arrived from the "Published with Herkness" pill: ?ref=<space>/<page>. Count it.
      const ref = url.searchParams.get("ref") ?? "";
      const rm = ref.match(/^([a-z0-9-]{1,63})\/([a-z0-9-]{1,80})$/);
      const refSpace = rm ? accounts.spaceBySubdomain(rm[1]) : undefined;
      const refTarget = refSpace && rm ? accounts.targetInSpace(refSpace.id, rm[2]) : undefined;
      if (refSpace && refTarget) accounts.recordUsage(refSpace.id, "badge_click", 1, { path: rm![2] });
      html(res, 200, landingHtml(`${controlOrigin}/mcp`, { signedIn: Boolean(signedIn), notice: keepNotice(accounts, signedIn) }));
      return;
    }
    if (path === "/console" || path.startsWith("/console/")) return redirect(res, "/s");

    // ---- claim links ----
    const cl = path.match(/^\/claim\/([A-Za-z0-9_-]{43})$/);
    if (cl) {
      const u = accounts.userForClaimToken(cl[1]);
      if (!u) return redirect(res, loginUrl());
      if (u.email) return redirect(res, loginUrl()); // claimed: sign in by email from now on
      return redirect(res, "/s", { "set-cookie": startSession(accounts, u, controlHost) });
    }
    if (path === "/claim") {
      if (!signedIn) return redirect(res, loginUrl());
      if (signedIn.email) return redirect(res, "/s");
      html(res, 200, loginPage("Herkness", "/s", false, true, "/login"));
      return;
    }

    // ---- web publish (paste / drop) ----
    // ---- publish without the connector: the drop box on our pages, or an agent / script ----
    if ((path === "/publish" || path === "/api/publish") && req.method === "POST") {
      if (!sameOrigin(req, controlOrigin)) { res.writeHead(403).end(); return; }
      const accept = String(req.headers.accept ?? "");
      const agent = path === "/api/publish" || !/text\/html/.test(accept);
      const wantsJson = /application\/json/.test(accept) || (/application\/json/.test(String(req.headers["content-type"] ?? "")) && !/text\/(plain|markdown)/.test(accept));
      const fail = (status: number, message: string) => {
        if (!agent) return redirect(res, `/start?m=${encodeURIComponent(message)}#drop`);
        res.writeHead(status, { "content-type": wantsJson ? "application/json" : "text/plain; charset=utf-8" })
          .end(wantsJson ? JSON.stringify({ status: "error", error: message, help: `${controlOrigin}/start.md` }) : `${message}\nHelp: ${controlOrigin}/start.md\n`);
      };
      if (!signedIn && !publishLimiter.take(clientIp(req))) return fail(429, `Too many publishes from this address. Try again within the hour, or add the connector: ${controlOrigin}/start`);
      let body: PublishBody;
      try { body = await readPublishBody(req); } catch (e) { return fail((e as Error).message === "too large" ? 413 : 400, (e as Error).message === "too large" ? `Too large: up to ${PUBLISH_MAX_MB} MB in all.` : (e as Error).message); }
      if (!body.files.length) return fail(400, "Nothing to publish: send an HTML file (see the examples in the setup guide).");
      let user = signedIn, cookie: string | undefined;
      const fresh = !user;
      if (!user) {
        const a = accounts.createAnonymous(); user = a.user;
        accounts.markUnclaimed(a.space.id, Date.now() + UNCLAIMED_DAYS * 86400_000);
        if (!agent) cookie = startSession(accounts, user, controlHost);
      }
      const r = await publishFiles(mcpContext(user), body.files, {}, { title: body.title, channel: agent ? "api" : "file", filename: body.filename });
      const sc = (r.structuredContent ?? {}) as Record<string, any>;
      if (!agent) return redirect(res, sc.project ? `/l/${sc.project}` : "/s", cookie ? { "set-cookie": cookie } : undefined);
      const until = accounts.unclaimedUntil(accounts.homeSpace(user.id)?.id);
      const expires = fresh && until ? new Date(until).toISOString() : null;
      const report = String(sc.report ?? (r.content?.[0] as any)?.text ?? "");
      const status = r.isError ? 400 : sc.status === "failed" ? 422 : 200;
      res.writeHead(status, { "content-type": wantsJson ? "application/json" : "text/plain; charset=utf-8", "cache-control": "no-store" })
        .end(wantsJson ? JSON.stringify({ status: sc.status ?? "error", link: sc.url ?? null, claim_url: user.email ? null : sc.space_url ?? null, manage_url: sc.manage_url ?? null, expires_at: expires, report }) : report + "\n");
      return;
    }

    // ---- everything below needs a signed-in user ----
    if (!signedIn) return redirect(res, loginUrl(path + url.search));
    const user = signedIn;

    const th = path.match(/^\/thumb\/(dep_[a-z0-9]+)\.png$/);
    if (th) {
      const d = store.getDeployment(th[1]);
      const p = d && store.getProject(d.project_id);
      if (!d || !p || !accounts.roleIn(p.space_id ?? "", user.id)) { res.writeHead(404).end(); return; }
      const v = d.verify_json ? JSON.parse(d.verify_json) : undefined;
      const h = url.searchParams.get("diff") ? v?.diff : v?.screenshot;
      if (!h) { res.writeHead(404).end(); return; }
      res.writeHead(200, { "content-type": "image/png", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" }).end(store.getBlob(h));
      return;
    }

    const lm = path.match(/^\/l\/([a-z0-9-]+)$/);
    if (lm) {
      const p = store.getProject(lm[1]);
      if (!p || !accounts.roleIn(p.space_id ?? "", user.id)) return redirect(res, "/s");
      html(res, 200, linkMomentPage(ui, user, p));
      return;
    }

    const { space, spaces, setCookie } = currentSpace(req, url, user);
    const extra: Record<string, string> = setCookie ? { "set-cookie": setCookie } : {};
    const toast = url.searchParams.get("m") ?? undefined;
    const back = (to: string, msg?: string) => redirect(res, msg ? `${to}${to.includes("?") ? "&" : "?"}m=${encodeURIComponent(msg)}` : to);

    if (path === "/s" || path === "/s/") { html(res, 200, spacePage(ui, user, space, spaces, toast, url.searchParams.get("view") ?? undefined), extra); return; }

    // ---- artifact ----
    const am = path.match(/^\/s\/a\/([a-z0-9-]+)$/);
    if (am) {
      const p = store.getProject(am[1]);
      const role = p ? accounts.roleIn(p.space_id ?? "", user.id) : undefined;
      if (!p || !role) return redirect(res, "/s");
      const sp = { ...accounts.getSpace(p.space_id!)!, role };
      if (req.method === "POST") {
        if (!sameOrigin(req, controlOrigin)) { res.writeHead(403).end(); return; }
        if (!accounts.canEdit(p.space_id, user.id)) return back(path, "You can view this but not change it.");
        return back(...await artifactAction(p, await readForm(req), user));
      }
      html(res, 200, artifactPage(ui, user, sp, spaces, p, toast));
      return;
    }

    // ---- portals ----
    const pm = path.match(/^\/s\/p\/([a-z0-9-]+)$/);
    if (pm) {
      const isNew = pm[1] === "new";
      const portal = isNew ? undefined : accounts.getPortal(pm[1]);
      if (!isNew && !portal) return redirect(res, "/s");
      const spaceId = portal?.space_id ?? space.id;
      const role = accounts.roleIn(spaceId, user.id);
      if (!role) return redirect(res, "/s");
      const sp = { ...accounts.getSpace(spaceId)!, role };
      if (req.method === "POST") {
        if (!sameOrigin(req, controlOrigin)) { res.writeHead(403).end(); return; }
        if (!accounts.canEdit(spaceId, user.id)) return back(path, "You can view this but not change it.");
        return back(...await portalAction(portal, spaceId, await readForm(req), user));
      }
      html(res, 200, portalPageUi(ui, user, sp, spaces, portal, toast), extra);
      return;
    }

    // ---- settings ----
    if (path === "/s/settings") {
      if (req.method === "POST") {
        if (!sameOrigin(req, controlOrigin)) { res.writeHead(403).end(); return; }
        const form = await readForm(req);
        if (form.get("do") === "theme") {
          const t = form.get("theme");
          const choice: ThemeChoice = t === "light" || t === "dark" ? t : "system";
          return redirect(res, "/s/settings", { "set-cookie": themeCookie(choice) });
        }
        return back(...(await settingsAction(space, form, user)));
      }
      html(res, 200, settingsPage(ui, user, space, spaces, toast, themeChoice(req.headers.cookie)), extra);
      return;
    }

    res.writeHead(404, { "content-type": "text/plain" }).end("not found");
  }

  const validPattern = (v: string) => Boolean(normalizeEmail(v) || /^@[a-z0-9.-]+\.[a-z]{2,}$/.test(v));
  const validHost = (h: string) => /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(h) && h !== controlHost && h !== appsHost && !h.endsWith(".up.railway.app");

  const spaceAdmin = (spaceId: string, user: User) => ["owner", "admin"].includes(accounts.roleIn(spaceId, user.id) ?? "");

  async function artifactAction(p: ProjectRow, f: URLSearchParams, user: User): Promise<[string, string?]> {
    const at = `/s/a/${p.slug}`;
    try {
      switch (f.get("do")) {
        case "visibility": {
          const v = f.get("visibility") as Visibility;
          if (!VISIBILITIES.includes(v)) return [at];
          const teamId = v === "team" ? (f.get("team") || accounts.teams(p.space_id!)[0]?.id || null) : null;
          accounts.setVisibility("project", p.id, v, teamId, user.id);
          return [at, "Saved"];
        }
        case "grant": { const v = (f.get("pattern") ?? "").trim().toLowerCase(); if (!validPattern(v)) return [at, "Enter an email or @company.com"]; accounts.grant("project", p.id, v, user.id); if (p.visibility === "private") accounts.setVisibility("project", p.id, "people", null, user.id); return [at, `${v} can open it`]; }
        case "revoke": accounts.revoke("project", p.id, f.get("pattern") ?? "", user.id); return [at, "Removed"];
        case "rename": { const n = (f.get("name") ?? "").trim(); if (n) accounts.rename("project", p.id, n, user.id); return [at, "Renamed"]; }
        case "path": { const err = accounts.setPath("project", p.id, f.get("path") ?? "", user.id); return [at, err || "Link changed. The old one still works."]; }
        case "promote": store.promote(p.id, f.get("deployment") ?? "", user.id); return [at, "It's live"];
        case "layers": {
          const hide = (f.get("hide") ?? "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
          if (hide.some(h => /[{}<>;]/.test(h))) return [at, "Selectors can't contain { } < > or ;"];
          const sv = p.latest_source_version_id ? store.getSourceVersion(p.latest_source_version_id) : undefined;
          const proposed = proposedLayers(sv?.analysis_json ? JSON.parse(sv.analysis_json) : undefined);
          store.setProjectLayers(p.id, { ...projectLayers(store, p.id), fonts: f.get("fonts_auto") ? proposed.fonts : [], hide }, user.id);
          const o = await stageVerifyMaybePromote(store, p.id, user.id);
          return [at, o.promoted ? "Rebuilt and live" : o.report ? `Rebuilt: ${o.report.summary}` : "Rebuilt"];
        }
        case "add_domain": {
          const h = (f.get("hostname") ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
          if (!validHost(h)) return [at, "Enter a domain like reports.yourcompany.com"];
          if (dnsHost(h).host === "@") return [at, `Use a subdomain, like reports.${h}, so ${h} stays your website`];
          if (accounts.domainFor(h)) return [at, "That domain is already in use"];
          if (!spaceAdmin(p.space_id!, user)) return [at, "Only space admins can change the domain"];
          if (accounts.spaceDomain(p.space_id!)) return [at, "This space already has a domain. Remove it first."];
          await domains.add(h, "space", p.space_id!, p.space_id!, user.id);
          return [`${at}?domain=${encodeURIComponent(h)}`, "Domain added"];
        }
        case "remove_domain": { const d = accounts.domainFor(f.get("hostname") ?? ""); if (!d || d.space_id !== p.space_id || !spaceAdmin(d.space_id, user)) return [at]; await domains.remove(d.hostname, user.id); return [at, "Domain removed"]; }
        case "check_domain": { const h = f.get("hostname") ?? ""; if (accounts.domainFor(h)?.space_id !== p.space_id) return [at]; const live = await domains.check(h); return [live ? at : `${at}?domain=${encodeURIComponent(h)}`, live ? `${h} is live` : "Not live yet. DNS changes can take a while."]; }
        case "delete": {
          for (const d of accounts.domainsFor("project", p.id)) await domains.remove(d.hostname, user.id);
          store.db.prepare("UPDATE projects SET space_id = NULL, live_deployment_id = NULL, visibility = 'private', upstream_id = NULL WHERE id = ?").run(p.id);
          store.audit(user.id, "project.deleted", p.id, null);
          return ["/s", "Deleted"];
        }
      }
    } catch (err) { return [at, `Couldn't do that: ${(err as Error).message}`]; }
    return [at];
  }

  async function portalAction(portal: Portal | undefined, spaceId: string, f: URLSearchParams, user: User): Promise<[string, string?]> {
    const tiles = f.getAll("tile").filter(id => store.getProject(id)?.space_id === spaceId);
    if (!portal) {
      if (f.get("do") !== "save") return ["/s/p/new"];
      if (!tiles.length) return ["/s/p/new", "Pick at least one artifact"];
      const p = accounts.createPortal(spaceId, (f.get("name") ?? "").trim() || "Untitled portal", tiles, user.id);
      accounts.updatePortal(p.id, { layout: { style: f.get("style") === "grid" ? "grid" : "tabs", tiles: tiles.map(t => ({ project: t })) } }, user.id);
      return [`/s/p/${p.slug}`, "Portal created"];
    }
    const at = `/s/p/${portal.slug}`;
    try {
      switch (f.get("do")) {
        case "save": {
          // Tiles arrive in the order they're shown: that order is the portal's order.
          const ordered = [...new Set(tiles)];
          accounts.updatePortal(portal.id, { layout: { style: f.get("style") === "grid" ? "grid" : "tabs", tiles: ordered.map(t => ({ project: t })) } }, user.id);
          const n = (f.get("name") ?? "").trim(); if (n && n !== portal.name) accounts.rename("portal", portal.id, n, user.id);
          return [at, "Saved"];
        }
        case "rename": { const n = (f.get("name") ?? "").trim(); if (n) accounts.rename("portal", portal.id, n, user.id); return [at, "Renamed"]; }
        case "path": { const err = accounts.setPath("portal", portal.id, f.get("path") ?? "", user.id); return [at, err || "Link changed. The old one still works."]; }
        case "visibility": {
          const v = f.get("visibility") as Visibility;
          if (!VISIBILITIES.includes(v)) return [at];
          accounts.setVisibility("portal", portal.id, v, v === "team" ? (f.get("team") || accounts.teams(spaceId)[0]?.id || null) : null, user.id);
          return [at, "Saved"];
        }
        case "grant": { const v = (f.get("pattern") ?? "").trim().toLowerCase(); if (!validPattern(v)) return [at, "Enter an email or @company.com"]; accounts.grant("portal", portal.id, v, user.id); return [at, `${v} can open it`]; }
        case "revoke": accounts.revoke("portal", portal.id, f.get("pattern") ?? "", user.id); return [at, "Removed"];
        case "add_domain": {
          const h = (f.get("hostname") ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
          if (!validHost(h)) return [at, "Enter a domain like portal.yourcompany.com"];
          if (dnsHost(h).host === "@") return [at, `Use a subdomain, like portal.${h}, so ${h} stays your website`];
          if (accounts.domainFor(h)) return [at, "That domain is already in use"];
          if (!spaceAdmin(spaceId, user)) return [at, "Only space admins can change the domain"];
          if (accounts.spaceDomain(spaceId)) return [at, "This space already has a domain. Remove it first."];
          await domains.add(h, "space", spaceId, spaceId, user.id);
          return [`${at}?domain=${encodeURIComponent(h)}`, "Domain added"];
        }
        case "remove_domain": { const d = accounts.domainFor(f.get("hostname") ?? ""); if (!d || d.space_id !== spaceId || !spaceAdmin(d.space_id, user)) return [at]; await domains.remove(d.hostname, user.id); return [at, "Domain removed"]; }
        case "check_domain": { const h = f.get("hostname") ?? ""; if (accounts.domainFor(h)?.space_id !== spaceId) return [at]; const live = await domains.check(h); return [live ? at : `${at}?domain=${encodeURIComponent(h)}`, live ? `${h} is live` : "Not live yet. DNS changes can take a while."]; }
        case "delete": for (const d of accounts.domainsFor("portal", portal.id)) await domains.remove(d.hostname, user.id); accounts.deletePortal(portal.id, user.id); return ["/s", "Portal deleted"];
      }
    } catch (err) { return [at, `Couldn't do that: ${(err as Error).message}`]; }
    return [at];
  }

  async function settingsAction(space: Space & { role: Role }, f: URLSearchParams, user: User): Promise<[string, string?]> {
    const at = "/s/settings";
    const admin = accounts.canAdmin(space.id, user.id);
    try {
      switch (f.get("do")) {
        case "space": {
          if (!admin) return [at, "Only admins can change this"];
          const d = (f.get("email_domain") ?? "").trim().toLowerCase().replace(/^@/, "");
          if (d && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return [at, "Enter a domain like company.com"];
          accounts.updateSpace(space.id, { name: (f.get("name") ?? "").trim() || space.name, email_domain: f.has("email_domain") ? d || null : undefined }, user.id);
          const sub = (f.get("subdomain") ?? "").trim().toLowerCase();
          if (sub && sub !== space.subdomain) { const err = accounts.setSubdomain(space.id, sub, user.id); if (err) return [at, err]; }
          return [at, "Saved"];
        }
        case "remove_domain": {
          // Turning the domain off: every link goes back to the space's herkness.com address, which never stopped working.
          const d = accounts.domainFor(f.get("hostname") ?? "");
          if (!admin || !d || d.space_id !== space.id) return [at];
          await domains.remove(d.hostname, user.id);
          return [at, `${d.hostname} removed`];
        }
        case "invite": {
          if (!admin) return [at, "Only admins can add people"];
          const email = normalizeEmail(f.get("email") ?? "");
          const role = (["viewer", "editor", "admin"] as Role[]).find(r => r === f.get("role")) ?? "viewer";
          if (!email) return [at, "Enter an email"];
          accounts.addMember(space.id, email, role, user.id);
          return [at, `${email} added`];
        }
        case "role": {
          if (!admin) return [at];
          const target = f.get("user") ?? "";
          if (f.get("role") === "remove") { accounts.removeMember(space.id, target, user.id); return [at, "Removed"]; }
          const role = (["owner", "admin", "editor", "viewer"] as Role[]).find(r => r === f.get("role"));
          if (role) store.db.prepare("UPDATE memberships SET role = ? WHERE space_id = ? AND user_id = ?").run(role, space.id, target);
          return [at, "Saved"];
        }
        case "team": { if (!admin) return [at]; const n = (f.get("name") ?? "").trim(); if (n) accounts.createTeam(space.id, n, user.id); return [at, "Team created"]; }
        case "team_members": {
          if (!admin) return [at];
          const team = f.get("team") ?? "";
          if (!accounts.teams(space.id).some(t => t.id === team)) return [at];
          const on = new Set(f.getAll("member"));
          for (const m of accounts.members(space.id)) accounts.setTeamMember(team, m.user_id, on.has(m.user_id));
          return [at, "Saved"];
        }
        case "new_space": {
          if (!user.email) return [at, "Claim your space first"];
          const s = accounts.createSpace(user.id, (f.get("name") ?? "").trim() || "Company", "company", (f.get("subdomain") ?? "").trim() || undefined);
          return [`/s?space=${s.id}`, "Space created"];
        }
      }
    } catch (err) { return [at, `Couldn't do that: ${(err as Error).message}`]; }
    return [at];
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://x");
      // Customer domains arrive through our Cloudflare Worker, which says which domain was asked for. Only trust that
      // when the request carries the shared secret; otherwise drop the headers so nobody can claim another host.
      const fwd = req.headers["x-herkness-host"], said = req.headers["x-herkness-proxy"];
      if (typeof fwd === "string" && typeof said === "string" && proxySecret && said.length === proxySecret.length && timingSafeEqual(Buffer.from(said), Buffer.from(proxySecret))) {
        req.headers.host = fwd; req.headers["x-forwarded-proto"] = "https";
      }
      delete req.headers["x-herkness-host"]; delete req.headers["x-herkness-proxy"];
      const host = (req.headers.host ?? "").toLowerCase();
      // Search engines index herkness.com's public pages and claimed public links, nothing else:
      // everything starts noindex, and those pages lift it.
      if (url.pathname === "/robots.txt") {
        const body = host === controlHost ? ROBOTS_CONTROL
          : (spacesDomain && host.endsWith(`.${spacesDomain}`)) || !(aliases.has(host) || host === appsHost || /\.up\.railway\.app$/.test(host)) ? "User-agent: *\nAllow: /\n" : "User-agent: *\nDisallow: /\n";
        res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" }).end(body); return;
      }
      if (!(host === controlHost && INDEXABLE.has(url.pathname))) res.setHeader("x-robots-tag", "noindex");
      // Health, the connector, OAuth and uploads authenticate by their own means, so they answer on any host.
      const hostFree = url.pathname === "/healthz" || /^\/(mcp|upload|oauth|static)(\/|$)/.test(url.pathname) || url.pathname.startsWith("/.well-known/oauth");
      if (host === controlHost || hostFree) { await controlRoutes(req, res, url); return; }
      if (aliases.has(host)) { res.writeHead(301, { location: `${controlOrigin}${url.pathname}${url.search}` }).end(); return; }
      if (spacesDomain && host.endsWith(`.${spacesDomain}`)) {
        const sub = host.slice(0, -(spacesDomain.length + 1));
        const space = !sub.includes(".") ? accounts.spaceBySubdomain(sub) : undefined;
        if (space) { await apps.spaceHost(req, res, url, host, space); return; }
        if (sub === "www") { res.writeHead(301, { location: `${controlOrigin}${url.pathname}` }).end(); return; }
      }
      if (host === appsHost) { await apps.appsHost(req, res, url, host); return; }
      const ownSpace = accounts.spaceForHost(host.replace(/:\d+$/, ""));
      if (ownSpace) { await apps.spaceHost(req, res, url, host, ownSpace); return; }
      if (await apps.customHost(req, res, url, host.replace(/:\d+$/, ""))) return;
      res.writeHead(404, { "content-type": "text/plain" }).end("unknown site");
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" }).end("internal error");
    }
  });
  // Tests drive the connector for a given user and look at pending uploads.
  return { server, store, accounts, domains, uploads, mcpFor: (user: User) => buildMcpServer(mcpContext(user)) };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const env = process.env;
  const publicBaseUrl = (env.AL_PUBLIC_BASE_URL ?? (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : `http://localhost:${env.PORT ?? 8080}`)).replace(/\/$/, "");
  const cfg: ControlConfig = {
    port: Number(env.PORT ?? 8080),
    dataDir: env.AL_DATA_DIR ?? ".data",
    connectorKey: env.AL_CONNECTOR_KEY && env.AL_CONNECTOR_KEY.length >= 32 ? env.AL_CONNECTOR_KEY : undefined,
    ownerEmail: normalizeEmail(env.AL_OWNER_EMAIL ?? "") ?? undefined,
    ownerSubdomain: env.AL_OWNER_SUBDOMAIN || undefined,
    ownerSpaceName: env.AL_OWNER_SPACE_NAME || undefined,
    publicBaseUrl,
    appsBaseUrl: (env.AL_APPS_BASE_URL ?? publicBaseUrl).replace(/\/$/, ""),
    spacesDomain: env.AL_SPACES_DOMAIN || undefined,
    // Railway's own address keeps serving the connector and uploads, and redirects people.
    aliasControlHosts: [env.RAILWAY_PUBLIC_DOMAIN ?? "", ...(env.AL_ALIAS_HOSTS ?? "").split(",")].map(h => h.trim()).filter(Boolean),
    signingKey: env.AL_SIGNING_KEY,
  };
  if (cfg.appsBaseUrl === cfg.publicBaseUrl) console.warn("AL_APPS_BASE_URL is not set: hosted artifacts need their own domain.");
  const { server, domains } = createControlServer(cfg);
  server.listen(cfg.port, () => console.log(`herkness on :${cfg.port}, control ${new URL(cfg.publicBaseUrl).host}, apps ${new URL(cfg.appsBaseUrl).host}, domains ${domains.configured ? "auto-attach on" : "manual"}`));
  setInterval(() => { domains.refreshPending().catch(() => {}); }, 120_000).unref();
  // Railway stops the old container on every deploy. Exit cleanly (code 0) instead of dying on the
  // signal, which the platform reports as a crash: stop taking connections, let requests finish.
  const shutdown = (signal: string) => {
    console.log(`${signal}: shutting down`);
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 8_000).unref();
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}


