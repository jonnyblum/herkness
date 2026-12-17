// OAuth 2.1 for the MCP connector (what Claude uses when someone adds herkness).
// - Discovery: protected-resource metadata + authorization-server metadata.
// - Dynamic client registration (public clients, PKCE S256 required).
// - Authorize page: one button. Signed in already -> connect that account. Otherwise -> create an
//   anonymous space on the spot. Claiming it with an email comes later, from any publish reply.

import { UNCLAIMED_SPACE_DAYS } from "../../../packages/core/src/accounts.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import type { Accounts, User } from "../../../packages/core/src/accounts.ts";
import { escapeHtml as e, page } from "./auth.ts";

export interface OAuthContext {
  accounts: Accounts;
  origin: string; // https://control-host
  currentUser: (req: IncomingMessage) => User | undefined;
  readBody: (req: IncomingMessage) => Promise<Buffer>;
}

const json = (res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}) =>
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*", ...extra }).end(JSON.stringify(body));

function validRedirect(u: string): boolean {
  try {
    const x = new URL(u);
    return x.protocol === "https:" || (x.protocol === "http:" && (x.hostname === "localhost" || x.hostname === "127.0.0.1"));
  } catch { return false; }
}

const s256 = (v: string) => createHash("sha256").update(v).digest("base64url");

export function createOAuth(ctx: OAuthContext) {
  const { accounts, origin } = ctx;

  function metadataResource() {
    return { resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ["header"], resource_name: "Herkness" };
  }
  function metadataServer() {
    return {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["publish"],
    };
  }

  /** WWW-Authenticate for a 401 on /mcp, pointing clients at discovery. */
  const challenge = `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`;

  function authorizeParams(q: URLSearchParams) {
    const p = {
      response_type: q.get("response_type") ?? "", client_id: q.get("client_id") ?? "", redirect_uri: q.get("redirect_uri") ?? "",
      code_challenge: q.get("code_challenge") ?? "", code_challenge_method: q.get("code_challenge_method") ?? "", state: q.get("state") ?? "", scope: q.get("scope") ?? "",
    };
    const client = accounts.getClient(p.client_id);
    let error = "";
    if (!client) error = "Unknown app. Remove the connector in Claude and add it again.";
    else if (p.response_type !== "code") error = "Unsupported request.";
    else if (!client.redirect_uris.includes(p.redirect_uri)) error = "This return address isn't registered for the app.";
    else if (!p.code_challenge || p.code_challenge_method !== "S256") error = "The app must use PKCE (S256).";
    return { p, client, error };
  }

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname;
    if (req.method === "OPTIONS" && (path.startsWith("/oauth/") || path.startsWith("/.well-known/"))) {
      res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type,authorization,mcp-protocol-version" }).end();
      return true;
    }
    if (path === "/.well-known/oauth-protected-resource" || path === "/.well-known/oauth-protected-resource/mcp") { json(res, 200, metadataResource()); return true; }
    if (path === "/.well-known/oauth-authorization-server" || path === "/.well-known/openid-configuration") { json(res, 200, metadataServer()); return true; }

    if (path === "/oauth/register" && req.method === "POST") {
      let body: any;
      try { body = JSON.parse((await ctx.readBody(req)).toString("utf8")); } catch { json(res, 400, { error: "invalid_client_metadata" }); return true; }
      const uris: string[] = Array.isArray(body?.redirect_uris) ? body.redirect_uris.filter((u: unknown) => typeof u === "string") : [];
      if (!uris.length || !uris.every(validRedirect)) { json(res, 400, { error: "invalid_redirect_uri" }); return true; }
      const name = typeof body.client_name === "string" ? body.client_name.slice(0, 80) : undefined;
      const client_id = accounts.registerClient(name, uris);
      json(res, 201, { client_id, client_name: name, redirect_uris: uris, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] });
      return true;
    }

    if (path === "/oauth/authorize" && req.method === "GET") {
      const { p, client, error } = authorizeParams(url.searchParams);
      if (error) { res.writeHead(400, { "content-type": "text/html; charset=utf-8" }).end(page("Can't connect", `<h1>Can't connect</h1><p>${e(error)}</p>`)); return true; }
      const user = ctx.currentUser(req);
      const hidden = Object.entries(p).map(([k, v]) => `<input type="hidden" name="${k}" value="${e(v)}">`).join("");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src data:; form-action 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'" })
        .end(page("Connect Herkness", `<h1>Connect Herkness${client?.name ? ` to ${e(client.name)}` : ""}</h1>
<p>Turn anything you make in Claude into a production app at a real link, in seconds.</p>
<form method="post" action="/oauth/authorize">${hidden}<button type="submit">Connect</button></form>
<p class="muted" style="margin-top:14px">${user?.email ? `Connecting as ${e(user.email)}.` : "No account needed. Claim your space with your email any time; unclaimed links stop working after ${UNCLAIMED_SPACE_DAYS} days."}</p>`));
      return true;
    }

    if (path === "/oauth/authorize" && req.method === "POST") {
      const origin_ = req.headers.origin;
      if (origin_ && origin_ !== "null" && new URL(origin_).origin !== new URL(origin).origin) { res.writeHead(403).end(); return true; }
      const form = new URLSearchParams((await ctx.readBody(req)).toString("utf8"));
      const { p, error } = authorizeParams(form);
      if (error) { res.writeHead(400, { "content-type": "text/html; charset=utf-8" }).end(page("Can't connect", `<h1>Can't connect</h1><p>${e(error)}</p>`)); return true; }
      let user = ctx.currentUser(req);
      if (!user) { const a = accounts.createAnonymous(); user = a.user; accounts.markUnclaimed(a.space.id, Date.now() + UNCLAIMED_SPACE_DAYS * 86400_000, "connector"); }
      const code = accounts.createCode(p.client_id, user.id, p.redirect_uri, p.code_challenge, p.scope || null);
      const back = new URL(p.redirect_uri);
      back.searchParams.set("code", code);
      if (p.state) back.searchParams.set("state", p.state);
      accounts.store.audit(user.id, "oauth.connected", null, { clientId: p.client_id });
      res.writeHead(302, { location: back.toString(), "cache-control": "no-store" }).end();
      return true;
    }

    if (path === "/oauth/token" && req.method === "POST") {
      const raw = (await ctx.readBody(req)).toString("utf8");
      const ct = String(req.headers["content-type"] ?? "");
      const form = ct.includes("json") ? new URLSearchParams(Object.entries(JSON.parse(raw || "{}")).map(([k, v]) => [k, String(v)])) : new URLSearchParams(raw);
      const grant = form.get("grant_type");
      if (grant === "authorization_code") {
        const c = accounts.consumeCode(form.get("code") ?? "");
        if (!c || c.client_id !== form.get("client_id") || c.redirect_uri !== form.get("redirect_uri") || s256(form.get("code_verifier") ?? "") !== c.code_challenge) {
          json(res, 400, { error: "invalid_grant" }); return true;
        }
        const t = accounts.issueTokens(c.client_id, c.user_id);
        json(res, 200, { ...t, token_type: "Bearer", scope: "publish" });
        return true;
      }
      if (grant === "refresh_token") {
        const rt = form.get("refresh_token") ?? "";
        const found = accounts.tokenUser(rt, "refresh");
        if (!found || (form.get("client_id") && form.get("client_id") !== found.client_id)) { json(res, 400, { error: "invalid_grant" }); return true; }
        accounts.revokeToken(rt); // rotate
        json(res, 200, { ...accounts.issueTokens(found.client_id, found.user.id), token_type: "Bearer", scope: "publish" });
        return true;
      }
      json(res, 400, { error: "unsupported_grant_type" });
      return true;
    }

    if (path === "/oauth/revoke" && req.method === "POST") {
      const form = new URLSearchParams((await ctx.readBody(req)).toString("utf8"));
      if (form.get("token")) accounts.revokeToken(form.get("token")!);
      res.writeHead(200).end();
      return true;
    }
    return false;
  }

  /** The user behind an Authorization: Bearer header on /mcp, if valid. */
  function bearerUser(req: IncomingMessage): User | undefined {
    const h = String(req.headers.authorization ?? "");
    const m = h.match(/^Bearer\s+(\S+)$/i);
    return m ? accounts.tokenUser(m[1], "access")?.user : undefined;
  }

  return { handle, bearerUser, challenge };
}
