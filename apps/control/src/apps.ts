// Serving hosted artifacts and portals: the shared apps domain (public links by unguessable path)
// and customers' own domains. Our wrapper page does the access check, then frames the artifact's
// signed, sandboxed content. Artifact code never runs with this origin.

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Store, ProjectRow } from "../../../packages/core/src/store.ts";
import type { Accounts, Portal, User, Space } from "../../../packages/core/src/accounts.ts";
import { signContentPath, verifyContentToken, contentCsp, SANDBOX } from "./sign.ts";
import { serveContent } from "./serve.ts";
import { escapeHtml as e, page as brandPage } from "./auth.ts";
import { PNG } from "pngjs";

/** The sign-in backdrop: the top of the page averaged down to 32×20 pixels, so only colors and blocks
 *  remain. The browser blurs it further; nothing readable ever leaves the server. */
const backdropCache = new Map<string, Buffer>();
export function backdropImage(screenshot: Buffer, hash: string): Buffer {
  const hit = backdropCache.get(hash);
  if (hit) return hit;
  const src = PNG.sync.read(screenshot);
  const W = 32, H = 20, cropH = Math.min(src.height, Math.round(src.width * H / W));
  const out = new PNG({ width: W, height: H });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.floor(x * src.width / W), x1 = Math.max(x0 + 1, Math.floor((x + 1) * src.width / W));
    const y0 = Math.floor(y * cropH / H), y1 = Math.max(y0 + 1, Math.floor((y + 1) * cropH / H));
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y0; yy < y1; yy += 2) for (let xx = x0; xx < x1; xx += 2) { const i = (yy * src.width + xx) * 4; r += src.data[i]; g += src.data[i + 1]; b += src.data[i + 2]; n++; }
    const o = (y * W + x) * 4; out.data[o] = r / n; out.data[o + 1] = g / n; out.data[o + 2] = b / n; out.data[o + 3] = 255;
  }
  const buf = PNG.sync.write(out);
  if (backdropCache.size > 200) backdropCache.clear();
  backdropCache.set(hash, buf);
  return buf;
}

/** Link previews (iMessage, Slack, LinkedIn…): the top of the artifact as rendered at publish, 1.91:1. */
const previewCache = new Map<string, Buffer>();
export function previewImage(screenshot: Buffer, hash: string): Buffer {
  const hit = previewCache.get(hash);
  if (hit) return hit;
  const src = PNG.sync.read(screenshot);
  const w = src.width, h = Math.min(src.height, Math.round(w / 1.905));
  const out = new PNG({ width: w, height: h });
  PNG.bitblt(src, out, 0, 0, w, h, 0, 0);
  const buf = PNG.sync.write(out);
  if (previewCache.size > 200) previewCache.clear();
  previewCache.set(hash, buf);
  return buf;
}

export interface LinkPreview { url: string; image?: string; site: string; description: string }
function previewTags(title: string, lp?: LinkPreview): string {
  if (!lp) return "";
  const t = e(title);
  return `<link rel="canonical" href="${e(lp.url)}"><meta property="og:type" content="website"><meta property="og:title" content="${t}"><meta property="og:site_name" content="${e(lp.site)}"><meta property="og:url" content="${e(lp.url)}"><meta property="og:description" content="${e(lp.description)}"><meta name="description" content="${e(lp.description)}">`
    + (lp.image ? `<meta property="og:image" content="${e(lp.image)}"><meta property="og:image:alt" content="${t}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${e(lp.image)}">` : `<meta name="twitter:card" content="summary">`)
    + `<meta name="twitter:title" content="${t}">`;
}

export interface AppsContext {
  store: Store;
  accounts: Accounts;
  key: Buffer;
  controlOrigin: string; // the product UI may frame content for previews
  currentUser: (req: IncomingMessage, host: string) => User | undefined;
  /** Sign-in routes at /__al/* on a host; canSignIn gets the email and the page they were heading to. */
  authRoutes: (req: IncomingMessage, res: ServerResponse, url: URL, host: string, siteName: (returnTo: string) => string, canSignIn: (email: string, returnTo: string) => boolean, backdrop?: (returnTo: string) => Buffer | undefined) => Promise<boolean>;
}

const WRAP_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=31536000",
  "cache-control": "private, no-cache",
};

function wrapperCsp(): string {
  // Our wrapper: only our inline bootstrap, frames from this origin.
  return "default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";
}

/** A full-viewport sandboxed frame; the URL fragment is passed through (e.g. #update deep links). */
export function artifactWrapper(title: string, src: string, lp?: LinkPreview, badgeHref?: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title>${previewTags(title, lp)}
<style>html,body{margin:0;height:100%;background:#fff}iframe{display:block;border:0;width:100%;height:100%}.hk{position:fixed;right:12px;bottom:12px;z-index:2;display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:99px;background:rgba(255,255,255,.94);box-shadow:0 0 0 1px rgba(0,0,0,.08),0 4px 14px -6px rgba(0,0,0,.25);font:500 12px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#3a3a3f;text-decoration:none}.hk i{width:6px;height:6px;border-radius:50%;background:#4a87ec}</style></head>
<body>${badgeHref ? `<a class="hk" href="${e(badgeHref)}" target="_blank" rel="noopener">Published with Herkness<i></i></a>` : ""}<iframe id="a" title="${e(title)}" sandbox="${SANDBOX}" src="${e(src)}"></iframe>
<script>(function(){var f=document.getElementById("a");if(location.hash)f.src=f.getAttribute("src")+location.hash;addEventListener("hashchange",function(){f.src=f.getAttribute("src")+location.hash})})()</script>
</body></html>`;
}

export function portalPage(portal: Portal, tiles: Array<{ name: string; src: string }>, viewer: User | undefined, lp?: LinkPreview): string {
  const layout = JSON.parse(portal.layout_json);
  const brand = JSON.parse(portal.branding_json || "{}");
  const accent = /^#[0-9a-f]{3,8}$/i.test(brand.accent ?? "") ? brand.accent : "#111111";
  const grid = layout.style === "grid";
  const tabs = tiles.map((t, i) => `<button role="tab" aria-selected="${i === 0}" data-i="${i}">${e(t.name)}</button>`).join("");
  const frames = tiles.map((t, i) => `<section class="tile" data-i="${i}"${!grid && i ? " hidden" : ""}>${grid ? `<h2>${e(t.name)}</h2>` : ""}<iframe title="${e(t.name)}" sandbox="${SANDBOX}" ${i === 0 || grid ? `src="${e(t.src)}"` : `data-src="${e(t.src)}"`} loading="lazy"></iframe></section>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(portal.name)}</title>${previewTags(portal.name, lp)}
<style>
:root{--accent:${accent}}*{box-sizing:border-box}html,body{margin:0;height:100%;font:14px/1.4 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:#111;background:#f6f5f2}
header{display:flex;align-items:center;gap:20px;height:56px;padding:0 20px;background:#fff;border-bottom:1px solid #ebe9e4}
header b{font-size:15px;letter-spacing:-.01em}nav{display:flex;gap:4px;overflow-x:auto}
nav button{font:inherit;font-weight:600;border:0;background:none;padding:8px 12px;border-radius:99px;color:#666;cursor:pointer;white-space:nowrap}
nav button[aria-selected=true]{background:var(--accent);color:#fff}
main{height:calc(100% - 56px)}.tile{height:100%}.tile iframe{border:0;width:100%;height:100%;background:#fff;display:block}
main.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,560px),1fr));gap:16px;padding:16px;height:auto;min-height:calc(100% - 56px)}
main.grid .tile{height:620px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 1px 2px rgba(0,0,0,.04)}main.grid .tile h2{margin:0;padding:12px 16px;font-size:13px;border-bottom:1px solid #f0eee9}
main.grid .tile iframe{height:calc(100% - 42px)}.empty{padding:80px 20px;text-align:center;color:#777}
</style></head><body>
<header>${brand.logo && /^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(brand.logo) ? `<img src="${brand.logo}" alt="" height="28">` : ""}<b>${e(portal.name)}</b>${grid ? "" : `<nav role="tablist">${tabs}</nav>`}</header>
<main class="${grid ? "grid" : ""}">${frames || `<div class="empty">${viewer ? "Nothing here is shared with you yet." : "Nothing here is public."}</div>`}</main>
<script>(function(){var b=document.querySelectorAll("nav button"),t=document.querySelectorAll(".tile");b.forEach(function(x){x.addEventListener("click",function(){var i=x.dataset.i;b.forEach(function(y){y.setAttribute("aria-selected",y===x)});t.forEach(function(s){var on=s.dataset.i===i;s.hidden=!on;var f=s.querySelector("iframe");if(on&&f.dataset.src&&!f.src){f.src=f.dataset.src}})})})})()</script>
</body></html>`;
}

function page(status: number, res: ServerResponse, title: string, body: string) {
  res.writeHead(status, { ...WRAP_HEADERS, "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src data:; form-action 'self'; frame-ancestors 'none'" })
    .end(brandPage(title, body));
}

export function createAppsHandlers(ctx: AppsContext) {
  const { store, accounts, key } = ctx;
  const ancestors = [ctx.controlOrigin];

  /** Signed sandboxed content: /v/<token>/<file>. The token is the only credential. */
  function content(req: IncomingMessage, res: ServerResponse, url: URL): boolean {
    const m = url.pathname.match(/^\/v\/([^/]+)(\/.*)?$/);
    if (!m) return false;
    const dep = verifyContentToken(key, m[1]);
    if (!dep || !store.getDeployment(dep)) { res.writeHead(404, { "content-type": "text/plain" }).end("link expired: reload the page"); return true; }
    if (!m[2]) { res.writeHead(301, { location: `/v/${m[1]}/` }).end(); return true; }
    const exp = Number(m[1].split(".")[1]);
    serveContent(store, req, res, dep, m[2], { csp: contentCsp(ancestors), maxAge: exp - Math.floor(Date.now() / 1000) });
    return true;
  }

  function canSignInFor(target: { kind: "project"; row: ProjectRow } | { kind: "portal"; row: Portal }) {
    return (email: string) => {
      const existing = accounts.userByEmail(email);
      const probe: User = existing ?? { id: "", email, created_at: "", claimed_at: null };
      if (target.kind === "project") return accounts.canView(target.row, "project", target.row.id, probe);
      if (accounts.canView(target.row, "portal", target.row.id, probe)) return true;
      return tilesOf(target.row).some(p => accounts.canView(p, "project", p.id, probe));
    };
  }

  function tilesOf(portal: Portal): ProjectRow[] {
    return (JSON.parse(portal.layout_json).tiles as Array<{ project: string }>)
      .map(t => store.getProject(t.project)).filter((p): p is ProjectRow => Boolean(p && p.space_id === portal.space_id));
  }

  /** Render an artifact or portal for this viewer, or send them to sign in. */
  async function serveTarget(req: IncomingMessage, res: ServerResponse, url: URL, host: string, target: { kind: "project"; row: ProjectRow } | { kind: "portal"; row: Portal }) {
    const viewer = ctx.currentUser(req, host);
    // Previews are only for things anyone with the link can open: never a picture of something private.
    const isPreview = url.pathname.endsWith("/__preview.png");
    const base = url.pathname.slice(0, url.pathname.lastIndexOf("/") + 1);
    const origin = `${String(req.headers["x-forwarded-proto"] ?? "").split(",")[0] === "https" || !/^(localhost|127\.|[a-z0-9.-]*\.localhost)/.test(host) ? "https" : "http"}://${host}`;
    const shotOf = (p: ProjectRow | undefined) => { const d = p?.live_deployment_id ? store.getDeployment(p.live_deployment_id) : undefined; const v = d?.verify_json ? JSON.parse(d.verify_json) : undefined; return v?.screenshot as string | undefined; };
    const linkPreview = (title: string, shot: string | undefined): LinkPreview => {
      const sp = target.row.space_id ? accounts.getSpace(target.row.space_id) : undefined;
      return { url: origin + base, image: shot ? `${origin}${base}__preview.png` : undefined, site: sp?.name ?? "Herkness", description: sp ? `${sp.name} · on Herkness` : "On Herkness" };
    };
    // Published without an account and never claimed: the link stops working after its expiry.
    const unclaimed = accounts.unclaimedUntil(target.row.space_id);
    // The pill on unclaimed pages: our homepage, tagged with which page sent the visitor.
    const badgeLink = (row: { space_id: string | null; space_path?: string | null }) => {
      const sp = row.space_id ? accounts.getSpace(row.space_id) : undefined;
      return sp?.subdomain && row.space_path ? `${ctx.controlOrigin}/?ref=${sp.subdomain}/${row.space_path}` : `${ctx.controlOrigin}/`;
    };
    if (unclaimed && unclaimed < Date.now())
      return page(410, res, "Link expired", `<h1>This link has expired</h1><p>It was published without an account and wasn't claimed in time. If it's yours, publish it again and claim it with your email to keep it.</p><a class="btn" href="${e(ctx.controlOrigin)}/start">Publish again</a>`);
    if (isPreview) {
      const pub = target.kind === "project" ? (target.row.visibility === "public" ? target.row : undefined)
        : (target.row.visibility === "public" ? tilesOf(target.row).find(p => p.visibility === "public" && p.live_deployment_id) : undefined);
      const h = shotOf(pub);
      if (!h) { res.writeHead(404, { "content-type": "text/plain" }).end("no preview"); return; }
      res.writeHead(200, { "content-type": "image/png", "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" }).end(previewImage(store.getBlob(h), h));
      return;
    }
    const login = () => res.writeHead(303, { location: `/__al/login?return_to=${encodeURIComponent(url.pathname)}`, "cache-control": "no-store" }).end();
    const basePath = "/";
    if (target.kind === "project") {
      const p = target.row;
      if (!accounts.canView(p, "project", p.id, viewer)) {
        if (!viewer) return login();
        return page(403, res, "No access", `<h1>No access</h1><p>${e(viewer.email ?? "This account")} can't open ${e(p.name)}. Ask the person who shared it to add you.</p><form method="post" action="/__al/logout"><button>Use a different email</button></form>`);
      }
      if (!p.live_deployment_id) return page(503, res, p.name, `<h1>${e(p.name)}</h1><p>This hasn't been published yet.</p>`);
      // Search engines may index a page only when anyone can open it and its space is claimed.
      if (p.visibility === "public" && !unclaimed) res.removeHeader("x-robots-tag");
      res.writeHead(200, { ...WRAP_HEADERS, "content-security-policy": wrapperCsp() }).end(artifactWrapper(p.name, signContentPath(key, p.live_deployment_id), p.visibility === "public" ? linkPreview(p.name, shotOf(p)) : undefined, unclaimed ? badgeLink(p) : undefined));
      return;
    }

    const portal = target.row;
    const portalVisible = accounts.canView(portal, "portal", portal.id, viewer);
    const tiles = tilesOf(portal).filter(p => p.live_deployment_id && accounts.canView(p, "project", p.id, viewer));
    if (!portalVisible && !tiles.length) {
      if (!viewer) return login();
      return page(403, res, "No access", `<h1>No access</h1><p>${e(viewer.email ?? "This account")} can't open ${e(portal.name)}.</p><form method="post" action="/__al/logout"><button>Use a different email</button></form>`);
    }
    // Portal access never widens an artifact's own access: tiles the viewer can't open are left out.
    const html = portalPage(portal, tiles.map(p => ({ name: p.name, src: signContentPath(key, p.live_deployment_id!) })), viewer,
      portal.visibility === "public" ? linkPreview(portal.name, shotOf(tilesOf(portal).find(p => p.visibility === "public" && p.live_deployment_id))) : undefined);
    if (portal.visibility === "public" && !unclaimed) res.removeHeader("x-robots-tag");
    res.writeHead(200, { ...WRAP_HEADERS, "content-security-policy": wrapperCsp() }).end(html);
  }

  function targetForPublicPath(path: string): { kind: "project"; row: ProjectRow } | { kind: "portal"; row: Portal } | undefined {
    const seg = path.match(/^\/([a-z0-9-]{8,80})/)?.[1];
    if (!seg) return undefined;
    const p = store.projectByPublicPath(seg);
    if (p) return { kind: "project", row: p };
    const portal = accounts.portalByPublicPath(seg);
    return portal ? { kind: "portal", row: portal } : undefined;
  }

  /** What's behind a sign-in, reduced to a few colors (artifacts: their page; portals: their first tile). */
  function backdropFor(t: { kind: "project"; row: ProjectRow } | { kind: "portal"; row: Portal } | undefined): Buffer | undefined {
    if (!t) return undefined;
    const p = t.kind === "project" ? t.row : tilesOf(t.row)[0];
    const d = p?.live_deployment_id ? store.getDeployment(p.live_deployment_id) : undefined;
    const h = d?.verify_json ? (JSON.parse(d.verify_json).screenshot as string | undefined) : undefined;
    if (!h) return undefined;
    try { return backdropImage(store.getBlob(h), h); } catch { return undefined; }
  }

  /** The shared apps domain: /<public path>/… for artifacts and portals. */
  async function appsHost(req: IncomingMessage, res: ServerResponse, url: URL, host: string) {
    if (content(req, res, url)) return;
    if (url.pathname.startsWith("/__al/")) {
      const handled = await ctx.authRoutes(req, res, url, host,
        rt => targetForPublicPath(rt)?.row.name ?? "Herkness",
        (email, rt) => { const t = targetForPublicPath(rt); return t ? canSignInFor(t)(email) : false; }, rt => backdropFor(targetForPublicPath(rt)));
      if (!handled) res.writeHead(404).end();
      return;
    }
    const m = url.pathname.match(/^\/([a-z0-9-]{8,80})(\/.*)?$/);
    const p = m ? store.projectByPublicPath(m[1]) : undefined;
    const portal = m && !p ? accounts.portalByPublicPath(m[1]) : undefined;
    if (!m || (!p && !portal)) { res.writeHead(404, { "content-type": "text/plain" }).end("not found"); return; }
    if (!m[2]) { res.writeHead(301, { location: `/${m[1]}/` }).end(); return; }
    await serveTarget(req, res, url, host, p ? { kind: "project", row: p } : { kind: "portal", row: portal! });
  }

  /** A customer's own domain: the whole host is one artifact or portal. */
  async function customHost(req: IncomingMessage, res: ServerResponse, url: URL, host: string): Promise<boolean> {
    const t = accounts.targetForHost(host);
    if (!t) return false;
    if (content(req, res, url)) return true;
    if (url.pathname.startsWith("/__al/")) {
      if (!(await ctx.authRoutes(req, res, url, host, () => t.row.name, email => canSignInFor(t)(email), () => backdropFor(t)))) res.writeHead(404).end();
      return true;
    }
    await serveTarget(req, res, url, host, t);
    return true;
  }

  /** A space's own subdomain (nike.herkness.com): /<path>/ for each artifact and portal. */
  async function spaceHost(req: IncomingMessage, res: ServerResponse, url: URL, host: string, space: Space) {
    if (content(req, res, url)) return;
    const targetFor = (path: string) => { const seg = path.match(/^\/([a-z0-9-]{1,80})/)?.[1]; return seg ? accounts.targetInSpace(space.id, seg) : undefined; };
    if (url.pathname.startsWith("/__al/")) {
      const handled = await ctx.authRoutes(req, res, url, host, rt => targetFor(rt)?.row.name ?? space.name,
        (email, rt) => { const t = targetFor(rt); if (t) return canSignInFor(t)(email);
          const u = accounts.userByEmail(email); return Boolean(u && accounts.roleIn(space.id, u.id)) || Boolean(space.email_domain && email.endsWith("@" + space.email_domain)); }, rt => backdropFor(targetFor(rt)));
      if (!handled) res.writeHead(404).end();
      return;
    }
    if (url.pathname === "/") {
      // The space's front door: what this viewer can open here. Public links aren't listed (they're for link holders).
      const viewer = ctx.currentUser(req, host);
      const items = viewer ? [
        ...accounts.projectsIn(space.id).filter(p => p.live_deployment_id && p.space_path && p.visibility !== "public" && accounts.canView(p, "project", p.id, viewer)).map(p => ({ name: p.name, path: p.space_path! })),
        ...accounts.portalsIn(space.id).filter(p => (p as any).space_path && p.visibility !== "public" && accounts.canView(p, "portal", p.id, viewer)).map(p => ({ name: p.name, path: (p as any).space_path as string })),
      ] : [];
      return page(200, res, space.name, `<h1>${e(space.name)}</h1>${viewer
        ? (items.length ? `<p>Shared with you</p><div class="list">${items.map(i => `<a href="/${e(i.path)}/">${e(i.name)}</a>`).join("")}</div>` : "<p>Nothing here is shared with you yet.</p>") + `<form method="post" action="/__al/logout"><button class="btn ghost">Sign out</button></form>`
        : `<p>Sign in to see what's shared with you.</p><a class="btn" href="/__al/login?return_to=/">Sign in</a>`}`);
    }
    const m = url.pathname.match(/^\/([a-z0-9-]{1,80})(\/.*)?$/);
    const t = m ? accounts.targetInSpace(space.id, m[1]) : undefined;
    const moved = m && !t ? accounts.pathRedirect(space.id, m[1]) : undefined;
    if (moved) { res.writeHead(301, { location: `/${moved}${m![2] ?? "/"}${url.search}` }).end(); return; }
    if (!m || !t) return page(404, res, "Not found", `<h1>Not found</h1><p>There's nothing at this address in ${e(space.name)}.</p>`);
    if (!m[2]) { res.writeHead(301, { location: `/${m[1]}/` }).end(); return; }
    await serveTarget(req, res, url, host, t);
  }

  return { appsHost, customHost, spaceHost, content };
}
