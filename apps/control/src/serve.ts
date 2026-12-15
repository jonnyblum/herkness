// Serve files from an immutable deployment bundle.

import type { ServerResponse, IncomingMessage } from "node:http";
import type { Store } from "../../../packages/core/src/store.ts";

export function securityHeaders(contentType: string): Record<string, string> {
  return {
    "content-type": contentType,
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    // Only our own pages may frame an app (the future portal); no third-party embedding.
    "content-security-policy": "frame-ancestors 'self'",
    "strict-transport-security": "max-age=31536000",
  };
}

/** `path` is relative to the bundle root, without a leading slash; "" means the entry page. */
export function serveFromDeployment(store: Store, req: IncomingMessage, res: ServerResponse, deploymentId: string, path: string) {
  let p = decodeURIComponent(path).replace(/^\/+/, "");
  if (p === "" || p.endsWith("/")) p += "index.html";
  if (p.split("/").some(seg => seg === ".." || seg === ".")) { res.writeHead(400).end(); return; }
  let f = store.deploymentFile(deploymentId, p);
  // Single-page apps route client-side: unknown paths without a file extension get the entry page.
  if (!f && !/\.[a-z0-9]{1,8}$/i.test(p)) { p = "index.html"; f = store.deploymentFile(deploymentId, p); }
  if (!f) { res.writeHead(404, { "content-type": "text/plain" }).end("not found"); return; }

  const etag = `"${f.sha256}"`;
  const isHtml = f.contentType.startsWith("text/html");
  const headers = {
    ...securityHeaders(f.contentType),
    etag,
    // Behind a login: never in shared caches; pages always revalidate so a rollback shows at once.
    "cache-control": isHtml ? "private, no-cache" : "private, max-age=3600",
  };
  if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers).end(); return; }
  const body = store.getBlob(f.sha256);
  res.writeHead(200, { ...headers, "content-length": String(body.length) });
  res.end(req.method === "HEAD" ? undefined : body);
}
