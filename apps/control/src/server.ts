// Control plane HTTP server.
//   GET  /healthz
//   POST /mcp/:key       MCP (streamable HTTP, stateless) — the connector URL given to Claude
//   GET  /o/:key/p/:slug project status (owner only): versions and last-imported time
//
// Auth for now: a long random connector key in the path, held by the one owner.
// This is a test-stage measure. It's replaced by OAuth (magic link sign-in) before anyone else
// gets a connector, because a key in a URL can't be scoped per user or revoked per device.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual, createHash } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Store } from "../../../packages/core/src/store.ts";
import { buildMcpServer, type PendingUpload } from "./mcp.ts";

const MAX_BODY = 20 * 1024 * 1024;

export interface ControlConfig {
  port: number;
  dataDir: string;
  connectorKey: string;
  ownerEmail: string;
  publicBaseUrl: string;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let n = 0;
    req.on("data", (c: Buffer) => { n += c.length; if (n > MAX_BODY) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function keyOk(given: string, expected: string): boolean {
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export function createControlServer(cfg: ControlConfig) {
  const store = new Store(cfg.dataDir);
  const uploads = new Map<string, PendingUpload>();

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? "/", "http://x");

      if (url.pathname === "/healthz") { res.writeHead(200, { "content-type": "text/plain" }).end("ok"); return; }

      const mcp = url.pathname.match(/^\/mcp\/([^/]+)\/?$/);
      if (mcp) {
        if (!keyOk(mcp[1], cfg.connectorKey)) { res.writeHead(404).end(); return; }
        if (req.method !== "POST") { res.writeHead(405, { allow: "POST" }).end(); return; }
        const body = JSON.parse((await readBody(req)).toString("utf8") || "null");
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        const mcpServer = buildMcpServer({ store, userId: cfg.ownerEmail, publicBaseUrl: cfg.publicBaseUrl, uploads });
        res.on("close", () => { transport.close(); mcpServer.close(); });
        await mcpServer.connect(transport);
        await transport.handleRequest(req, res, body);
        return;
      }

      // Single-use upload targets handed out by import_artifact (called without file contents). The id is the credential:
      // 256 random bits, expires in 15 minutes, only accepts the declared paths with the declared sha256.
      const up = url.pathname.match(/^\/upload\/([A-Za-z0-9_-]{43})\/(.+)$/);
      if (up) {
        if (req.method !== "PUT" && req.method !== "POST") { res.writeHead(405, { allow: "PUT" }).end(); return; }
        const u = uploads.get(up[1]);
        if (!u || u.expiresAt < Date.now()) { res.writeHead(404, { "content-type": "text/plain" }).end("unknown or expired upload id\n"); return; }
        const path = up[2].split("/").map(decodeURIComponent).join("/");
        const exp = u.expected.get(path);
        if (!exp) { res.writeHead(404, { "content-type": "text/plain" }).end(`${path} was not declared in begin_import\n`); return; }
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

      // Owner-only until the magic-link login lands: same secret as the connector, in the path.
      const proj = url.pathname.match(/^\/o\/([^/]+)\/p\/([a-z0-9-]+)\/?$/);
      if (proj && req.method === "GET") {
        if (!keyOk(proj[1], cfg.connectorKey)) { res.writeHead(404).end("not found"); return; }
        const p = store.getProject(proj[2]);
        if (!p) { res.writeHead(404).end("not found"); return; }
        const versions = store.listVersions(p.id) as Array<Record<string, unknown>>;
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><meta charset=utf-8><title>${esc(p.name)} · assignlink</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#222}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:6px 8px;border-bottom:1px solid #ddd}.big{font-size:20px;font-weight:600}</style>
<p class=big>${esc(p.name)}</p>
<p><b>Last imported:</b> <time datetime="${esc(p.last_imported_at)}">${esc(p.last_imported_at)}</time><br>
<b>Source:</b> ${esc(p.source_kind)} ${p.upstream_url ? `<a href="${esc(p.upstream_url)}">${esc(p.upstream_url)}</a>` : ""}<br>
<b>Owner:</b> ${esc(p.owner)}</p>
<table><tr><th>#</th><th>Imported</th><th>Via</th><th>Upstream version</th><th>Content</th></tr>
${versions.map(v => `<tr><td>${esc(v.seq)}</td><td>${esc(v.acquired_at)}</td><td>${esc(v.channel)}</td><td>${esc(v.upstream_version)}</td><td><code>${esc(String(v.content_hash).slice(0, 12))}</code></td></tr>`).join("")}
</table>`);
        return;
      }

      res.writeHead(404).end("not found");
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
    ownerEmail: env.AL_OWNER_EMAIL ?? "owner",
    publicBaseUrl: (env.AL_PUBLIC_BASE_URL
      ?? (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : `http://localhost:${env.PORT ?? 8080}`)).replace(/\/$/, ""),
  };
  if (cfg.connectorKey.length < 32) { console.error("AL_CONNECTOR_KEY must be set (32+ random characters)."); process.exit(1); }
  createControlServer(cfg).server.listen(cfg.port, () => console.log(`assignlink control on :${cfg.port}`));
}
