// Magic-link sign-in for the product (control domain) and for viewers of hosted apps.
// - Tokens and session ids are 256-bit random; only their sha256 is stored.
// - A link is single-use, expires in 15 minutes, and only works on the host it was issued for.
// - A session cookie is per host (no Domain attribute), HttpOnly, Secure, SameSite=Lax.
// - The sign-in form answers the same way whether or not the email has access.
// - A link can carry a claim: signing in attaches the email to an anonymous space.

import { themed, THEME_BOOT } from "./theme.ts";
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
  const html = `<div style="font:15px/1.5 -apple-system,Segoe UI,sans-serif;color:#111;max-width:440px"><p>${verb} <b>${escapeHtml(opts.siteName)}</b></p><p><a href="${link}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${opts.claimUserId ? "Claim it" : "Sign in"}</a></p><p style="color:#777;font-size:13px">This link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.</p></div>`;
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
  const to = safeReturn(r.return_to);
  res.writeHead(303, { location: opts.productSignup && to === "/" ? "/s" : to, "set-cookie": startSession(accounts, user, host), "cache-control": "no-store" }).end();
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

/** Small standalone page (sign-in, errors) in the product's visual language. */
export function page(title: string, body: string, backdrop?: string): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23ffffff'/%3E%3Cpath fill='%230b0b0c' d='M6.0 24.537783853584475V7.462216146415525H9.655549907397443V15.557486465582778L8.034596379245226 14.40790541196137H17.75568485156655L16.134731323414332 15.557486465582778V7.462216146415525H19.79028123081178V24.537783853584475H16.134731323414332V16.346313152968385L17.75568485156655 17.481464736532995H8.034596379245226L9.655549907397443 16.346313152968385V24.537783853584475Z'/%3E%3Cpath fill='%234a87ec' d='M22.084693209356345 24.537783853584475V20.85334858384953H26.0V24.537783853584475Z'/%3E%3C/svg%3E">
<style>
@font-face{font-family:Geist;font-style:normal;font-weight:100 900;font-display:swap;src:url(/static/fonts/geist/geist-latin-wght-normal.woff2) format("woff2")}
@font-face{font-family:"Geist Mono";font-style:normal;font-weight:100 900;font-display:swap;src:url(/static/fonts/geist-mono/geist-mono-latin-wght-normal.woff2) format("woff2")}
${themed("--ink:#0b0b0c;--ink2:#3a3a3f;--text:#55555c;--muted:#86868b;--faint:#a1a1a8;--line:#e3e3e8;--line-soft:#f0f0f3;--line-hover:#c9cbd3;--chip:#f1f2f6;--chip-line:#e4e5eb;--field:#fff;--card:rgba(255,255,255,.94);--card-line:rgba(255,255,255,.7);--card-shadow:0 1px 2px rgba(10,40,90,.06),0 30px 70px -30px rgba(10,50,120,.35);--on-ink:#fff;--ink-hover:#2a2a2e;--link:#2f56e8;--logo-dot:#4a87ec;--focus:#3b5bfd;--sky:radial-gradient(1100px 760px at 38% 12%,#4c8ff0 0,transparent 62%),radial-gradient(1000px 760px at 18% 92%,#8fdcf9 0,transparent 60%),radial-gradient(900px 900px at 100% 70%,#cfe8fd 0,transparent 62%),linear-gradient(160deg,#5a9cf2 0%,#7cc4f6 55%,#b7dcfb 100%)", "--ink:#ededf0;--ink2:#b9b9c0;--text:#a9a9b1;--muted:#8d8d95;--faint:#6f6f77;--line:#2c2c33;--line-soft:#25252b;--line-hover:#45454e;--chip:#222227;--chip-line:#2f2f36;--field:#111114;--card:rgba(20,20,24,.9);--card-line:rgba(255,255,255,.08);--card-shadow:0 1px 2px rgba(0,0,0,.4),0 30px 70px -30px rgba(0,0,0,.8);--on-ink:#0d0d0f;--ink-hover:#d4d4d9;--link:#7c98ff;--logo-dot:#5b94f0;--focus:#6f8cff;--sky:radial-gradient(1100px 760px at 38% 12%,#1d3f7d 0,transparent 62%),radial-gradient(1000px 760px at 18% 92%,#123d55 0,transparent 60%),radial-gradient(900px 900px at 100% 70%,#1b2a4d 0,transparent 62%),linear-gradient(160deg,#0b1427 0%,#0e1d33 55%,#131f35 100%)")}
*{box-sizing:border-box}html,body{height:100%}
body{margin:0;min-height:100vh;display:grid;grid-template-columns:minmax(0,1fr);place-items:center;padding:24px;font:15px/1.55 Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--ink);-webkit-font-smoothing:antialiased;overflow-x:hidden;
background:var(--sky);background-attachment:fixed}
main{position:relative;width:min(420px,100%);padding:34px 32px 28px;background:var(--card);backdrop-filter:blur(12px);border:1px solid var(--card-line);border-radius:20px;box-shadow:var(--card-shadow)}
.mark{font-weight:700;font-size:19px;letter-spacing:-.055em;line-height:1;margin:0 0 26px;color:var(--ink)}
.mark span{color:var(--logo-dot);margin-left:.04em}
h1{font-size:25px;font-weight:600;letter-spacing:-.035em;line-height:1.15;margin:0 0 8px}
p{margin:0 0 20px;color:var(--text)}
input[type=email]{width:100%;height:48px;font:inherit;padding:0 14px;border:1px solid var(--line);border-radius:12px;outline:none;background:var(--field);color:var(--ink);transition:border-color .15s,box-shadow .15s}
input[type=email]:focus{border-color:var(--focus);box-shadow:0 0 0 4px rgba(59,91,253,.12)}
button,.btn{display:flex;align-items:center;justify-content:center;width:100%;height:48px;margin-top:10px;font:inherit;font-weight:500;border:0;border-radius:12px;background:var(--ink);color:var(--on-ink);cursor:pointer;text-decoration:none}
button:hover,.btn:hover{background:var(--ink-hover)}
.muted{color:var(--muted);font-size:13px}a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
.k{display:inline-block;padding:0 7px;border-radius:6px;background:var(--chip);box-shadow:inset 0 0 0 1px var(--chip-line);font-size:.9em;font-weight:500;color:var(--ink);line-height:1.6;white-space:nowrap}
code,.v{font-family:"Geist Mono",ui-monospace,monospace;font-size:.9em;color:var(--ink)}
.steps{list-style:none;counter-reset:s;padding:0;margin:0 0 22px;color:var(--ink2);font-size:14.5px}
.steps li{counter-increment:s;position:relative;padding:0 0 0 36px;margin:0 0 14px;line-height:1.6}.steps li:last-child{margin:0}
.steps li::before{content:counter(s);position:absolute;left:0;top:1px;width:22px;height:22px;border-radius:50%;background:var(--chip);display:grid;place-items:center;font-size:12px;font-weight:600;color:var(--ink2)}
.addr{display:inline-flex;align-items:center;gap:2px;padding:0 2px 0 7px;border-radius:6px;background:var(--chip);box-shadow:inset 0 0 0 1px var(--chip-line);font-size:.9em;font-weight:500;color:var(--ink);line-height:1.6;white-space:nowrap;vertical-align:baseline}
.addr code{font:inherit;color:inherit}
.addr button{display:inline-grid;place-items:center;width:18px;height:18px;margin:0;padding:0;border:0;border-radius:4px;background:transparent;color:var(--muted);cursor:pointer;font-size:0;align-self:center}
.addr button:hover{color:var(--ink);background:var(--hover-chip,rgba(127,127,127,.12))}.addr button.ok{color:#16a34a}.addr svg{width:12px;height:12px;display:block}
.field{display:flex;align-items:center;gap:8px;height:48px;padding:0 6px 0 14px;border:1px solid var(--line);border-radius:12px;background:var(--field);margin:0 0 24px}
.field code{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13px}
.field button{width:auto;height:36px;margin:0;padding:0 14px;border-radius:9px;font-size:14px}
.notes{border-top:1px solid var(--line-soft);padding-top:16px;margin:0}.notes p{margin:0 0 6px;font-size:13px;color:var(--muted)}.notes p:last-child{margin:0}
.list{display:flex;flex-direction:column;gap:8px;margin:0 0 18px}.list a{display:block;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--field);color:var(--ink);font-weight:500}.list a:hover{text-decoration:none;border-color:var(--line-hover)}
.foot a{color:var(--muted)}
.foot{margin:22px 0 0;padding-top:16px;border-top:1px solid var(--line-soft);display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--faint)}
.foot a{color:var(--muted);text-decoration:none}.foot a:hover{color:var(--ink)}
.ghost{background:var(--field)!important;color:var(--ink)!important;box-shadow:inset 0 0 0 1px var(--line)}
.bd{position:fixed;inset:-12%;z-index:-1;background:center top/cover no-repeat;filter:blur(48px) saturate(1.15);transform:scale(1.1)}.bd::after{content:"";position:absolute;inset:0;background:var(--bd-tint,rgba(255,255,255,.18))}html[data-theme=dark] .bd::after{background:rgba(10,10,14,.55)}@media(prefers-color-scheme:dark){html:not([data-theme=light]) .bd::after{background:rgba(10,10,14,.55)}}
h1.clamp{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
p.lead1{white-space:nowrap;font-size:clamp(12.5px,3.65vw,15px)}
@media(max-width:480px){main{padding:28px 22px 24px}}
</style>${THEME_BOOT}${backdrop ? `<div class="bd" style="background-image:url('${backdrop}')" aria-hidden="true"></div>` : ""}<main><div class="mark">Herkness<span>.</span></div>${body}<div class="foot"><span>Secured by Herkness</span><a href="https://herkness.com">herkness.com</a></div></main></html>`;
}

export function loginPage(siteName: string, returnTo: string, sent = false, claim = false, loginPath = "/__al/login", backdrop?: string): string {
  const back = returnTo && returnTo !== "/s" && returnTo !== "/" ? `${loginPath}?next=${encodeURIComponent(returnTo)}` : loginPath;
  if (sent) return page("Check your email", `<h1>Check your email</h1><p>${siteName === "Herkness" ? "We sent you a sign-in link. It expires in 15 minutes." : `If your email has access to ${escapeHtml(siteName)}, we sent you a sign-in link. It expires in 15 minutes.`}</p><p class="muted" style="margin:0"><a href="${back}">Use a different email</a></p>`, backdrop);
  const title = claim ? "Keep what you published" : siteName === "Herkness" ? "Sign in" : `Sign in to view ${escapeHtml(siteName)}`;
  return page(`${claim ? "Claim your space" : "Sign in"} · ${siteName}`, `<h1 class="clamp" title="${title}">${title}</h1>
${claim ? `<p>Add your email and everything you've published stays yours.</p>` : `<p class="lead1">We'll email you a link. No password needed.</p>`}
<form method="post" action="${loginPath}"><input type="hidden" name="return_to" value="${escapeHtml(returnTo)}">${claim ? '<input type="hidden" name="claim" value="1">' : ""}
<input type="email" name="email" required autocomplete="email" autofocus placeholder="you@company.com" aria-label="Email">
<button type="submit">${claim ? "Claim it" : "Continue with email"}</button></form>`, backdrop);
}
