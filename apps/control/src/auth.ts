// Magic-link sign-in for the product (control domain) and for viewers of hosted apps.
// - Tokens and session ids are 256-bit random; only their sha256 is stored.
// - A link is single-use, expires in 15 minutes, and only works on the host it was issued for.
// - A session cookie is per host (no Domain attribute), HttpOnly, Secure, SameSite=Lax.
// - The sign-in form answers the same way whether or not the email has access.
// - A link can carry a claim: signing in attaches the email to an anonymous space.

import { randomBytes, createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Store } from "../../../packages/core/src/store.ts";
import type { Accounts, User } from "../../../packages/core/src/accounts.ts";

// __Host- prefix: only settable by this exact host, over HTTPS, for the whole site, so a page on
// any subdomain can never plant or overwrite this cookie.
export const COOKIE = "__Host-hk_session";
const LINK_TTL = 15 * 60 * 1000;
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

export interface Mailer { send(to: string, subject: string, text: string, html: string): Promise<void>; describe: string }

export function makeMailer(env: NodeJS.ProcessEnv): Mailer {
  const key = env.RESEND_API_KEY, from = env.AL_MAIL_FROM;
  if (key && from) {
    return {
      describe: `email via Resend from ${from}`,
      async send(to, subject, text, html) {
        const r = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
          body: JSON.stringify({ from, to: [to], subject, text, html }),
        });
        if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
      },
    };
  }
  // No mail provider configured: write the link to the server log. Only for setup: anyone who can
  // read the logs can sign in, so the product shows a warning while this is active.
  return {
    describe: "server log (no mail provider configured)",
    async send(to, subject, text) { console.log(`[magic-link] to=${to} subject="${subject}"\n${text}`); },
  };
}

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch {} }
  }
  return out;
}

export function currentUser(accounts: Accounts, req: IncomingMessage, host: string): User | undefined {
  const t = parseCookies(req)[COOKIE];
  return t ? accounts.sessionUser(hash(t), host) : undefined;
}

export function normalizeEmail(e: string): string | undefined {
  const s = e.trim().toLowerCase();
  return /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/.test(s) && s.length <= 254 ? s : undefined;
}

/** Start a session for a user on a host; returns the Set-Cookie value. */
export function startSession(accounts: Accounts, user: User, host: string): string {
  const session = randomBytes(32).toString("base64url");
  accounts.createSession(hash(session), user, host, SESSION_TTL);
  return `${COOKIE}=${session}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL / 1000}`;
}

// Simple per-email throttle so the form can't be used to flood an inbox.
const recent = new Map<string, number[]>();
function throttled(email: string): boolean {
  const now = Date.now();
  const list = (recent.get(email) ?? []).filter(t => now - t < 15 * 60 * 1000);
  list.push(now); recent.set(email, list);
  return list.length > 5;
}

export async function requestLink(opts: {
  store: Store; mailer: Mailer; email: string; host: string; returnTo: string; allowed: boolean; siteName: string; claimUserId?: string; authPath?: string;
}): Promise<void> {
  if (!opts.allowed || throttled(opts.email)) return; // same answer to the user either way
  const token = randomBytes(32).toString("base64url");
  opts.store.db.prepare("INSERT INTO magic_tokens (token_hash, email, host, return_to, expires_at, claim_user_id) VALUES (?,?,?,?,?,?)")
    .run(hash(token), opts.email, opts.host, opts.returnTo, Date.now() + LINK_TTL, opts.claimUserId ?? null);
  const link = `https://${opts.host}${opts.authPath ?? "/__al/auth"}?t=${token}`;
  const verb = opts.claimUserId ? "Claim your space on" : "Sign in to";
  const text = `${verb} ${opts.siteName}:\n\n${link}\n\nThis link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.`;
  const html = `<div style="font:15px/1.5 -apple-system,Segoe UI,sans-serif;color:#111;max-width:440px"><p>${verb} <b>${escapeHtml(opts.siteName)}</b></p><p><a href="${link}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:12px 20px;border-radius:99px;font-weight:600">${opts.claimUserId ? "Claim it" : "Sign in"}</a></p><p style="color:#777;font-size:13px">This link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.</p></div>`;
  await opts.mailer.send(opts.email, `${verb} ${opts.siteName}`, text, html);
  opts.store.audit(opts.email, opts.claimUserId ? "auth.claim_link_sent" : "auth.link_sent", null, { host: opts.host });
}

/** /__al/auth?t=…: consume the token, sign in (claiming if the link carries a claim), redirect. */
export function completeSignIn(store: Store, accounts: Accounts, res: ServerResponse, host: string, token: string, opts: { productSignup: boolean; loginPath?: string }) {
  const h = token ? hash(token) : "";
  const r = h ? store.db.prepare("SELECT email, return_to, expires_at, used_at, host, claim_user_id FROM magic_tokens WHERE token_hash = ?").get(h) as
    { email: string; return_to: string; expires_at: number; used_at: number | null; host: string; claim_user_id: string | null } | undefined : undefined;
  const ok = r && !r.used_at && r.expires_at > Date.now() && r.host === host
    && store.db.prepare("UPDATE magic_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").run(Date.now(), h).changes === 1;
  if (!ok || !r) {
    res.writeHead(400, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
      .end(page("Link expired", `<h1>That link has expired</h1><p>Sign-in links work once, for 15 minutes.</p><a class="btn" href="${opts.loginPath ?? "/__al/login"}">Get a new one</a>`));
    return;
  }
  const user = r.claim_user_id ? accounts.claim(r.claim_user_id, r.email) : accounts.ensureUser(r.email, { withSpace: opts.productSignup });
  store.audit(user.id, "auth.signed_in", null, { host, claimed: Boolean(r.claim_user_id) });
  res.writeHead(303, { location: safeReturn(r.return_to), "set-cookie": startSession(accounts, user, host), "cache-control": "no-store" }).end();
}

export function signOut(accounts: Accounts, req: IncomingMessage, res: ServerResponse) {
  const t = parseCookies(req)[COOKIE];
  if (t) accounts.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash(t));
  res.writeHead(303, { location: "/", "set-cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` }).end();
}

/** Only same-site relative paths. */
export function safeReturn(p: string | null | undefined): string {
  return p && p.startsWith("/") && !p.startsWith("//") && !p.startsWith("/\\") ? p : "/";
}

export function escapeHtml(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

/** A soft city skyline, drawn once: blurred behind the sign-in card. */
const SKYLINE = (() => {
  const heights = [38, 62, 46, 84, 52, 70, 108, 58, 44, 92, 66, 124, 72, 50, 88, 60, 140, 78, 54, 96, 64, 46, 82, 58, 112, 68, 48, 76, 56, 90, 44, 64];
  let x = 0, rects = "";
  for (const [i, h] of heights.entries()) {
    const w = 26 + ((i * 7) % 3) * 8;
    rects += `<rect x="${x}" y="${160 - h}" width="${w}" height="${h}"/>`;
    if (h > 100) rects += `<rect x="${x + w / 2 - 1}" y="${160 - h - 18}" width="2" height="18"/>`;
    x += w + 4;
  }
  return `<svg class="sky" viewBox="0 0 ${x} 160" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="skyg" x1="0" x2="1"><stop offset="0" stop-color="#ffb38a"/><stop offset=".5" stop-color="#c7a6ff"/><stop offset="1" stop-color="#7f9cff"/></linearGradient></defs><g fill="url(#skyg)">${rects}</g></svg>`;
})();

/** Small standalone page (sign-in, errors) in the product's visual language. */
export function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230b0b0c'/%3E%3Crect x='12' y='12' width='8' height='8' rx='2' fill='%233b5bfd'/%3E%3C/svg%3E">
<style>
@font-face{font-family:Geist;font-style:normal;font-weight:100 900;font-display:swap;src:url(/static/fonts/geist/geist-latin-wght-normal.woff2) format("woff2")}
*{box-sizing:border-box}html,body{height:100%}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font:15px/1.55 Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#0b0b0c;-webkit-font-smoothing:antialiased;overflow:hidden;
background:radial-gradient(900px 600px at 12% 6%,#ffe4d2 0,transparent 60%),radial-gradient(800px 620px at 88% 12%,#efe3ff 0,transparent 58%),radial-gradient(900px 700px at 85% 95%,#dfe7ff 0,transparent 55%),#fafafb}
.sky{position:fixed;left:-2%;right:-2%;bottom:-6px;width:104%;height:34vh;opacity:.42;filter:blur(7px);pointer-events:none}
main{position:relative;width:min(420px,100%);padding:34px 32px 28px;background:rgba(255,255,255,.92);backdrop-filter:blur(10px);border:1px solid rgba(0,0,0,.06);border-radius:20px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 30px 70px -30px rgba(40,40,90,.3)}
.mark{display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px;letter-spacing:-.02em;margin:0 0 26px}
.mark i{width:9px;height:9px;border-radius:3px;background:#3b5bfd;display:block}
h1{font-size:25px;font-weight:600;letter-spacing:-.035em;line-height:1.15;margin:0 0 8px}
p{margin:0 0 20px;color:#55555c}
input[type=email]{width:100%;height:48px;font:inherit;padding:0 14px;border:1px solid #e3e3e8;border-radius:12px;outline:none;background:#fff;transition:border-color .15s,box-shadow .15s}
input[type=email]:focus{border-color:#3b5bfd;box-shadow:0 0 0 4px rgba(59,91,253,.12)}
button,.btn{display:flex;align-items:center;justify-content:center;width:100%;height:48px;margin-top:10px;font:inherit;font-weight:500;border:0;border-radius:12px;background:#0b0b0c;color:#fff;cursor:pointer;text-decoration:none}
button:hover,.btn:hover{background:#2a2a2e}
.muted{color:#86868b;font-size:13px}a{color:#0b0b0c}
.foot{margin:22px 0 0;padding-top:16px;border-top:1px solid #f0f0f3;display:flex;justify-content:space-between;align-items:center;font-size:12px;color:#a1a1a8}
.foot a{color:#86868b;text-decoration:none}.foot a:hover{color:#0b0b0c}
</style>${SKYLINE}<main><div class="mark"><i></i>herkness</div>${body}<div class="foot"><span>Secured by herkness</span><a href="https://herkness.com">herkness.com</a></div></main></html>`;
}

export function loginPage(siteName: string, returnTo: string, sent = false, claim = false, loginPath = "/__al/login"): string {
  const back = returnTo && returnTo !== "/s" && returnTo !== "/" ? `${loginPath}?next=${encodeURIComponent(returnTo)}` : loginPath;
  if (sent) return page("Check your email", `<h1>Check your email</h1><p>If this address can open <b>${escapeHtml(siteName)}</b>, a sign-in link is on its way. It works once, for 15 minutes.</p><p class="muted" style="margin:0"><a href="${back}">Use a different email</a></p>`);
  const title = claim ? "Keep what you published" : siteName === "herkness" ? "Sign in" : `Sign in to ${escapeHtml(siteName)}`;
  return page(`${claim ? "Claim your space" : "Sign in"} · ${siteName}`, `<h1>${title}</h1>
<p>${claim ? "Add your email and everything you've published stays yours." : "We'll email you a link. No password needed."}</p>
<form method="post" action="${loginPath}"><input type="hidden" name="return_to" value="${escapeHtml(returnTo)}">${claim ? '<input type="hidden" name="claim" value="1">' : ""}
<input type="email" name="email" required autocomplete="email" autofocus placeholder="you@company.com" aria-label="Email">
<button type="submit">${claim ? "Claim it" : "Continue with email"}</button></form>`);
}
