// Serve files from an immutable deployment bundle.

import type { ServerResponse, IncomingMessage } from "node:http";
import type { Store } from "../../../packages/core/src/store.ts";

export function securityHeaders(contentType: string): Record<string, string> {
  return {
    "content-type": contentType,
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    "content-security-policy": "frame-ancestors 'self'",
    "strict-transport-security": "max-age=31536000",
  };
}

export interface ContentOptions {
  /** CSP for the content (sandbox + who may frame it). */
  csp: string;
  /** Seconds the signed URL stays valid; caps caching. */
  maxAge: number;
}

/**
 * `path` is relative to the bundle root, without a leading slash; "" means the entry page.
 * Artifact content is always sent sandboxed: it runs with an opaque origin, so it can't read any
 * session or another artifact, and its requests are cross-origin (hence CORS on every file).
 */
export function serveContent(store: Store, req: IncomingMessage, res: ServerResponse, deploymentId: string, path: string, opts: ContentOptions) {
  let p: string;
  try { p = decodeURIComponent(path).replace(/^\/+/, ""); } catch { res.writeHead(400).end(); return; }
  if (p === "" || p.endsWith("/")) p += "index.html";
  if (p.split("/").some(seg => seg === ".." || seg === ".")) { res.writeHead(400).end(); return; }
  let f = store.deploymentFile(deploymentId, p);
  // Single-page apps route client-side: unknown paths without a file extension get the entry page.
  if (!f && !/\.[a-z0-9]{1,8}$/i.test(p)) { p = "index.html"; f = store.deploymentFile(deploymentId, p); }
  if (!f) { res.writeHead(404, { "content-type": "text/plain", "access-control-allow-origin": "*" }).end("not found"); return; }

  const etag = `"${f.sha256}"`;
  const headers: Record<string, string> = {
    "content-type": f.contentType,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",          // never leak the signed path
    "content-security-policy": opts.csp,
    "access-control-allow-origin": "*",        // the sandboxed page's own requests come from an opaque origin
    "cross-origin-resource-policy": "cross-origin",
    "strict-transport-security": "max-age=31536000",
    etag,
    "cache-control": `private, max-age=${Math.max(0, Math.min(opts.maxAge, 6 * 3600))}`,
  };
  if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers).end(); return; }
  const body = store.getBlob(f.sha256);
  res.writeHead(200, { ...headers, "content-length": String(body.length) });
  res.end(req.method === "HEAD" ? undefined : body);
}
