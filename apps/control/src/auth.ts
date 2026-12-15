// Magic-link sign-in, shared by the owner console and every hosted app.
// - Tokens and session ids are 256-bit random; only their sha256 is stored.
// - A link is single-use, expires in 15 minutes, and only works on the host it was issued for.
// - A session cookie is per host (no Domain attribute), HttpOnly, Secure, SameSite=Lax.
// - The sign-in form answers the same way whether or not the email has access.

import { randomBytes, createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Store } from "../../../packages/core/src/store.ts";

export const COOKIE = "al_session";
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
  // read the logs can sign in, so the owner console shows a warning while this is active.
  return {
    describe: "server log (no mail provider configured)",
    async send(to, subject, text) { console.log(`[magic-link] to=${to} subject="${subject}"\n${text}`); },
  };
}

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function currentEmail(store: Store, req: IncomingMessage, host: string): string | undefined {
  const t = parseCookies(req)[COOKIE];
  return t ? store.sessionEmail(hash(t), host) : undefined;
}

export function normalizeEmail(e: string): string | undefined {
  const s = e.trim().toLowerCase();
  return /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/.test(s) && s.length <= 254 ? s : undefined;
}

/** Does this email match any viewer pattern ("a@b.com" or "@b.com")? */
export function allowedBy(patterns: string[], email: string): boolean {
  const domain = email.slice(email.lastIndexOf("@"));
  return patterns.some(p => p === email || (p.startsWith("@") && p === domain));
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
  store: Store; mailer: Mailer; email: string; host: string; returnTo: string; allowed: boolean; siteName: string;
}): Promise<void> {
  if (!opts.allowed || throttled(opts.email)) return; // same answer to the user either way
  const token = randomBytes(32).toString("base64url");
  opts.store.createMagicToken(hash(token), opts.email, opts.host, opts.returnTo, LINK_TTL);
  const link = `https://${opts.host}/__al/auth?t=${token}`;
  const text = `Sign in to ${opts.siteName}:\n\n${link}\n\nThis link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.`;
  const html = `<p>Sign in to <b>${escapeHtml(opts.siteName)}</b>:</p><p><a href="${link}">Sign in</a></p><p style="color:#666">This link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.</p>`;
  await opts.mailer.send(opts.email, `Sign in to ${opts.siteName}`, text, html);
  opts.store.audit(opts.email, "auth.link_sent", null, { host: opts.host });
}

/** Handle /__al/auth?t=…: consume the token, set the session, redirect. */
export function completeSignIn(store: Store, req: IncomingMessage, res: ServerResponse, host: string, token: string) {
  const r = token ? store.consumeMagicToken(hash(token), host) : undefined;
  if (!r) {
    res.writeHead(400, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
      .end(page("Link expired", `<p>This sign-in link has expired or was already used.</p><p><a href="/__al/login">Get a new link</a></p>`));
    return;
  }
  const session = randomBytes(32).toString("base64url");
  store.createSession(hash(session), r.email, host, SESSION_TTL);
  store.audit(r.email, "auth.signed_in", null, { host });
  res.writeHead(303, {
    location: safeReturn(r.return_to),
    "set-cookie": `${COOKIE}=${session}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL / 1000}`,
    "cache-control": "no-store",
  }).end();
}

export function signOut(store: Store, req: IncomingMessage, res: ServerResponse) {
  const t = parseCookies(req)[COOKIE];
  if (t) store.deleteSession(hash(t));
  res.writeHead(303, { location: "/__al/login", "set-cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` }).end();
}

/** Only same-site relative paths. */
export function safeReturn(p: string | null | undefined): string {
  return p && p.startsWith("/") && !p.startsWith("//") && !p.startsWith("/\\") ? p : "/";
}

export function escapeHtml(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

export function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<style>body{font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1d1d1f;background:#fafaf9;margin:0}main{max-width:420px;margin:12vh auto;padding:28px;background:#fff;border:1px solid #e6e4e0;border-radius:14px}
h1{font-size:19px;margin:0 0 14px}input[type=email]{width:100%;box-sizing:border-box;font:inherit;padding:10px 12px;border:1px solid #cfccc6;border-radius:9px}button{margin-top:12px;font:inherit;font-weight:600;padding:10px 16px;border:0;border-radius:9px;background:#1d1d1f;color:#fff;cursor:pointer}.muted{color:#6b6b6b;font-size:13px}</style>
<main>${body}</main></html>`;
}

export function loginPage(siteName: string, returnTo: string, sent = false): string {
  if (sent) return page(`Check your email`, `<h1>Check your email</h1><p>If this address has access to <b>${escapeHtml(siteName)}</b>, a sign-in link is on its way. It works once and expires in 15 minutes.</p><p class="muted"><a href="/__al/login">Use a different email</a></p>`);
  return page(`Sign in · ${siteName}`, `<h1>Sign in to ${escapeHtml(siteName)}</h1>
<form method="post" action="/__al/login"><input type="hidden" name="return_to" value="${escapeHtml(returnTo)}">
<label class="muted" for="e">Email</label><input id="e" type="email" name="email" required autocomplete="email" autofocus>
<button type="submit">Email me a sign-in link</button></form>`);
}
