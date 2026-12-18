// The product UI. Server-rendered, no client build. Calm, flat, visual: one thing on screen at a
// time, the link is always the hero, and every action is one or two clicks.

import { themed, THEME_BOOT, type ThemeChoice } from "./theme.ts";
import type { Store, ProjectRow, DeploymentRow } from "../../../packages/core/src/store.ts";
import type { Accounts, Portal, Space, User, Visibility, CustomDomain, Role } from "../../../packages/core/src/accounts.ts";
import { escapeHtml as e } from "./auth.ts";

export interface UiContext {
  store: Store;
  accounts: Accounts;
  appsOrigin: string;
  previewSrc: (deploymentId: string) => string; // absolute URL of signed sandboxed content
  linkFor: (kind: "project" | "portal", row: ProjectRow | Portal) => string;
  dnsTarget: string;
  mailWarning: boolean;
  connectorUrl: string;
  spacesDomain?: string;
}

/** For a browser signed in to a space nobody has claimed yet: what's at stake and the one action. */
export type KeepNotice = { kind: "pages" | "space"; text: string; short: string; cta: string };
export function keepNotice(accounts: Accounts, user: User | undefined): KeepNotice | undefined {
  if (!user || user.email) return undefined;
  const spaces = accounts.spacesFor(user.id);
  const infos = spaces.map(s => ({ s, i: accounts.unclaimedInfo(s.id) }));
  const day = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  // Pages published without an account (7 days) come first: they expire soonest.
  const pub = infos.filter(x => x.i?.reason === "publish");
  const pages = pub.reduce((n, x) => n + accounts.projectsIn(x.s.id).filter(p => p.live_deployment_id).length, 0);
  if (pub.length && pages) {
    const until = Math.min(...pub.map(x => x.i!.until));
    const what = pages === 1 ? "1 unclaimed page" : `${pages} unclaimed pages`;
    return { kind: "pages", text: `You have ${what}, expiring ${day(until)}.`, short: `You have ${what}, expiring ${day(until)}.`, cta: pages === 1 ? "Keep it" : "Keep them" };
  }
  const until = infos.map(x => x.i?.until).filter((t): t is number => Boolean(t)).sort((a, b) => a - b)[0];
  return { kind: "space", text: "You're using an unclaimed space. {cta} with your email to keep everything. Unclaimed spaces pause after 30 days.",
    short: until ? `Your space is unclaimed, pausing ${day(until)}.` : "Your space is unclaimed.", cta: "Claim it" };
}
/** The notice as HTML: a sentence with an inline link (space), or a sentence and a button (pages). */
export function keepNoticeHtml(k: KeepNotice, button: (cta: string) => string): string {
  const [before, after] = k.text.split("{cta}");
  const lg = after !== undefined ? `${e(before)}<a class="il" href="/claim">${e(k.cta)}</a>${e(after)}` : e(k.text);
  return `<span class="lg">${lg}</span><span class="sm">${e(k.short)}</span>${after !== undefined ? `<span class="smb">${button(k.cta)}</span>` : button(k.cta)}`;
}

export const VIS_LABEL: Record<Visibility, string> = { private: "Only me", people: "People", team: "Team", company: "Company", public: "Anyone with link" };
const VIS_HINT: Record<Visibility, string> = {
  private: "Only you and space admins.", people: "People you add by email, or everyone at a domain.", team: "Members of one team.",
  company: "Everyone in this space, and anyone with your company email domain.", public: "Anyone who has the link.",
};

export function ago(iso: string | null | undefined): string {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export const CSS = `
@font-face{font-family:Geist;font-style:normal;font-weight:100 900;font-display:swap;src:url(/static/fonts/geist/geist-latin-wght-normal.woff2) format("woff2")}
@font-face{font-family:Inter;font-style:normal;font-weight:100 900;font-display:swap;src:url(/static/inter-latin-wght-normal.woff2) format("woff2")}
${themed("--bg:#f6f5f2;--ink:#111;--muted:#77756f;--line:#ebe9e4;--card:#fff;--soft:#f1efea;--accent:#111;--ok:#1f7a3f;--warn:#a1620b;--bad:#b3261e;--surface:#fff;--on-ink:#fff;--top:rgba(246,245,242,.85);--logo-dot:#4a87ec;--pill-text:#555;--ok-bg:#e9f5ec;--warn-bg:#fff3dc;--bad-bg:#fde7e5;--pill-on-card:rgba(255,255,255,.92);--dash:#d9d6cf;--text2:#444;--steps-bg:rgba(255,255,255,.7);--warn-fg:#5c3b05;--keep-bg:#eaf2fe;--keep-fg:#1d3f7a;--keep-btn:#1d3f7a;--h1:#ffe3cc;--h2:#d9e4ff;--h3:#f3e4ff;--shadow:rgba(0,0,0,.25)", "--bg:#0d0d0f;--ink:#ededf0;--muted:#8d8d95;--line:#27272c;--card:#161619;--soft:#1f1f23;--accent:#ededf0;--ok:#4ade80;--warn:#fbbf24;--bad:#f87171;--surface:#161619;--on-ink:#0d0d0f;--top:rgba(13,13,15,.85);--logo-dot:#5b94f0;--pill-text:#b9b9c0;--ok-bg:rgba(74,222,128,.12);--warn-bg:rgba(251,191,36,.12);--bad-bg:rgba(248,113,113,.12);--pill-on-card:rgba(22,22,25,.92);--dash:#36363c;--text2:#b9b9c0;--steps-bg:rgba(22,22,25,.7);--warn-fg:#fcd34d;--keep-bg:#12213a;--keep-fg:#bdd2f6;--keep-btn:#3d6fd6;--h1:#2a1d12;--h2:#121a33;--h3:#1f1430;--shadow:rgba(0,0,0,.6)")}
*{box-sizing:border-box}html{-webkit-font-smoothing:antialiased}body{margin:0;font:15px/1.5 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg)}
a{color:inherit}button,input,select,textarea{font:inherit;color:inherit}
.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:16px;height:64px;padding:0 28px;background:var(--top);backdrop-filter:blur(12px)}
.logo{font-family:Geist,Inter,system-ui,sans-serif;font-weight:700;letter-spacing:-.055em;font-size:19px;text-decoration:none;color:var(--ink)}.logo span{color:var(--logo-dot);margin-left:.04em}
.right{display:flex;align-items:center;gap:10px}.who{color:var(--muted);font-size:13px}
.btn{display:inline-flex;align-items:center;gap:8px;border:0;border-radius:99px;background:var(--ink);color:var(--on-ink);font-weight:600;padding:11px 20px;cursor:pointer;text-decoration:none;white-space:nowrap}
.btn.ghost{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}.btn.small{padding:7px 14px;font-size:13px}.btn.light{background:var(--surface);color:var(--ink)}
.btn:disabled{opacity:.4;cursor:default}
.wrap{max-width:1180px;margin:0 auto;padding:12px 28px 80px}
h1{font-size:34px;letter-spacing:-.035em;line-height:1.1;margin:8px 0 6px}h2{font-size:18px;letter-spacing:-.02em;margin:40px 0 14px}
.sub{color:var(--muted);margin:0 0 22px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:22px}
.card{position:relative;background:var(--card);border-radius:22px;overflow:hidden;box-shadow:0 1px 2px rgba(0,0,0,.04);transition:transform .15s ease,box-shadow .15s ease;text-decoration:none;display:block}
.card:hover{transform:translateY(-2px);box-shadow:0 18px 40px -22px var(--shadow)}
.thumb{aspect-ratio:16/10;background:var(--soft) center top/cover no-repeat;border-bottom:1px solid var(--line)}
.meta{padding:14px 16px 16px}.meta b{display:block;font-size:15px;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.meta span{color:var(--muted);font-size:13px}
.pill{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:99px;font-size:12px;font-weight:600;background:var(--soft);color:var(--pill-text)}
.pill.public{background:var(--ok-bg);color:var(--ok)}.pill.held{background:var(--warn-bg);color:var(--warn)}.pill.fail{background:var(--bad-bg);color:var(--bad)}.pill.live{background:var(--ok-bg);color:var(--ok)}
.card .pill{position:absolute;top:12px;left:12px;background:var(--pill-on-card)}
.new{display:grid;place-items:center;text-align:center;aspect-ratio:auto;min-height:100%;padding:28px;border:1.5px dashed var(--dash);background:transparent;box-shadow:none;color:var(--muted)}
.linkbar{display:flex;align-items:center;gap:10px;background:var(--surface);border-radius:99px;padding:6px 6px 6px 20px;box-shadow:0 1px 2px rgba(0,0,0,.05);max-width:760px}
.linkbar code{flex:1;font:500 14px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.stage{background:var(--surface);border-radius:26px;overflow:hidden;box-shadow:0 30px 80px -40px rgba(0,0,0,.35)}
.stage iframe{display:block;width:100%;height:72vh;border:0;background:var(--surface)fff}
.two{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:28px;align-items:start}@media(max-width:960px){.two{grid-template-columns:1fr}}
.panel{background:var(--surface);border-radius:22px;padding:20px;margin-bottom:16px}.panel h3{margin:0 0 12px;font-size:14px;letter-spacing:-.01em}
.seg{display:flex;flex-wrap:wrap;gap:6px}.seg button{border:0;border-radius:99px;padding:8px 13px;background:var(--soft);cursor:pointer;font-size:13px;font-weight:600;color:var(--pill-text)}
.seg button[aria-pressed=true]{background:var(--ink);color:var(--on-ink)}
.hint{color:var(--muted);font-size:13px;margin:8px 0 0}
.field{display:flex;gap:8px;margin-top:10px}.field input,.field select{flex:1;min-width:0;padding:10px 14px;border:1px solid var(--line);border-radius:12px;background:var(--surface);outline:none}
.field input:focus,.field select:focus{border-color:var(--ink)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.chip{display:inline-flex;align-items:center;gap:6px;background:var(--soft);border-radius:99px;padding:4px 6px 4px 12px;font-size:13px}
.chip button{border:0;background:var(--surface);border-radius:99px;width:22px;height:22px;cursor:pointer;line-height:1}
.versions{display:flex;flex-direction:column;gap:10px}.ver{display:flex;gap:12px;align-items:center}
.ver .t{width:92px;flex:none;aspect-ratio:16/10;border-radius:10px;background:var(--soft) center top/cover no-repeat;border:1px solid var(--line)}
.ver .d{flex:1;min-width:0;font-size:13px}.ver .d b{display:block;font-size:13px}.ver .d span{color:var(--muted)}
.toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:var(--ink);color:var(--on-ink);padding:12px 20px;border-radius:99px;font-weight:600;font-size:14px;box-shadow:0 18px 40px -18px rgba(0,0,0,.5)}
.warnbar{background:var(--warn-bg);color:var(--warn-fg);border-radius:16px;padding:12px 16px;margin:0 0 18px;font-size:14px}
.keepbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:var(--keep-bg);color:var(--keep-fg);border-radius:14px;padding:10px 10px 10px 16px;margin:0 0 18px;font-size:14px}.keepbar .btn{flex:none;background:var(--keep-btn);color:var(--on-ink)}.keepbar .sm,.keepbar .smb{display:none}.keepbar .il{color:inherit;font-weight:600;text-underline-offset:3px}.keepbar.space{justify-content:flex-start}@media(max-width:600px){.keepbar .lg{display:none}.keepbar .sm{display:inline}.keepbar .smb{display:inline-flex}}
.hero{min-height:calc(100vh - 64px);display:grid;place-items:center;padding:40px 24px;
background:radial-gradient(1100px 700px at 12% 8%,var(--h1) 0,transparent 60%),radial-gradient(900px 700px at 92% 92%,var(--h2) 0,transparent 55%),radial-gradient(700px 500px at 80% 10%,var(--h3) 0,transparent 60%),var(--bg)}
.hero .box{width:min(640px,100%);text-align:center}.hero h1{font-size:clamp(38px,6vw,64px);letter-spacing:-.045em}
.drop{margin-top:30px;background:var(--surface);border-radius:28px;padding:30px;box-shadow:0 30px 80px -40px rgba(0,0,0,.3);text-align:left}
.drop .zone{border:1.5px dashed var(--dash);border-radius:20px;padding:28px;text-align:center;color:var(--muted);cursor:pointer}
.drop .zone.over{border-color:var(--ink);background:var(--soft)}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:22px;text-align:left}@media(max-width:700px){.steps{grid-template-columns:1fr}}
.steps div{background:var(--steps-bg);border-radius:18px;padding:14px 16px;font-size:13px;color:var(--text2)}.steps b{display:block;color:var(--ink);font-size:14px;margin-bottom:2px}
.copyfield{display:flex;gap:8px;margin-top:8px}.copyfield code{flex:1;background:var(--soft);border-radius:12px;padding:10px 12px;font:500 13px ui-monospace,Menlo,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
table.plain{width:100%;border-collapse:collapse;font-size:14px}table.plain td{padding:10px 0;border-top:1px solid var(--line)}table.plain td:last-child{text-align:right}
.tilepick{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
.tilepick label{display:block;background:var(--surface);border-radius:16px;overflow:hidden;cursor:pointer;box-shadow:inset 0 0 0 2px transparent}
.tilepick input{position:absolute;opacity:0}.tilepick input:checked+div{box-shadow:inset 0 0 0 2px var(--ink)}
.tilepick .thumb{aspect-ratio:16/10}.tilepick .n{padding:8px 10px;font-size:13px;font-weight:600}
`;

const COPY_JS = `document.addEventListener("click",function(ev){var b=ev.target.closest("[data-copy]");if(!b)return;navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function(){var o=b.textContent;b.textContent="Copied";setTimeout(function(){b.textContent=o},1400)})});
document.addEventListener("click",function(ev){var b=ev.target.closest(".seg [data-vis]");if(!b)return;var f=b.closest("form");f.querySelector("[name=visibility]").value=b.getAttribute("data-vis");f.submit()});`;

export function shell(ctx: UiContext, opts: { title: string; user?: User; space?: Space & { role?: Role }; spaces?: Array<Space & { role: Role }>; body: string; toast?: string; bare?: boolean }): string {
  const { user, space, spaces } = opts;
  const switcher = spaces && spaces.length > 1 ? `<form method="get" action="/s"><select name="space" onchange="this.form.submit()" style="border:0;background:transparent;font-weight:600">${spaces.map(s => `<option value="${e(s.id)}"${s.id === space?.id ? " selected" : ""}>${e(s.name)}</option>`).join("")}</select></form>` : (space ? `<span class="who">${e(space.name)}</span>` : "");
  const right = user
    ? `${switcher}${user.email ? `<span class="who">${e(user.email)}</span>` : `<a class="btn small" href="/claim">Claim your space</a>`}<a class="btn small ghost" href="/s/settings">Settings</a>${user.email ? `<form method="post" action="/logout"><button class="btn small ghost">Sign out</button></form>` : ""}`
    : `<a class="btn small ghost" href="/login">Sign in</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(opts.title)} · Herkness</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23ffffff'/%3E%3Cpath fill='%230b0b0c' d='M6.0 24.537783853584475V7.462216146415525H9.655549907397443V15.557486465582778L8.034596379245226 14.40790541196137H17.75568485156655L16.134731323414332 15.557486465582778V7.462216146415525H19.79028123081178V24.537783853584475H16.134731323414332V16.346313152968385L17.75568485156655 17.481464736532995H8.034596379245226L9.655549907397443 16.346313152968385V24.537783853584475Z'/%3E%3Cpath fill='%234a87ec' d='M22.084693209356345 24.537783853584475V20.85334858384953H26.0V24.537783853584475Z'/%3E%3C/svg%3E">
<style>${CSS}</style>${THEME_BOOT}</head><body>
<div class="top"><a class="logo" href="/">Herkness<span>.</span></a><div class="right">${right}</div></div>
${opts.bare ? opts.body : `<div class="wrap">${ctx.mailWarning && user?.email ? `<div class="warnbar">Sign-in emails aren't sent yet (no mail provider configured): links go to the server log. Set RESEND_API_KEY and AL_MAIL_FROM before inviting anyone.</div>` : ""}${opts.body}</div>`}
${opts.toast ? `<div class="toast" role="status">${e(opts.toast)}</div><script>setTimeout(function(){var t=document.querySelector(".toast");t&&t.remove()},2600)</script>` : ""}
<script>${COPY_JS}</script></body></html>`;
}

const thumb = (dep: string | null | undefined) => dep ? `style="background-image:url('/thumb/${e(dep)}.png')"` : "";

function visPill(v: string | null) {
  const vis = (v ?? "public") as Visibility;
  return `<span class="pill ${vis === "public" ? "public" : ""}">${e(VIS_LABEL[vis])}</span>`;
}

// ---------------- Landing ----------------
export function landingPage(ctx: UiContext, user: User | undefined, connectorUrl: string): string {
  const body = `<section class="hero"><div class="box">
<h1>Build anywhere.<br>Host it here.</h1>
<p class="sub" style="font-size:17px">Anything you make in Claude, at a real link in seconds. Looks exactly the same. Yours to share, update and put on your own domain.</p>
<div class="drop">
  <form id="up" method="post" action="/publish">
    <div class="zone" id="zone">Drop an HTML file here, or <u>choose one</u><input type="file" id="file" accept=".html,.htm,text/html" hidden></div>
    <textarea name="html" id="html" hidden></textarea><input type="hidden" name="filename" id="fname">
  </form>
  <p class="hint" style="text-align:center">Or connect Claude once, then just say <b>“publish this to Herkness”</b>.</p>
  <div class="copyfield"><code>${e(connectorUrl)}</code><button class="btn small" type="button" data-copy="${e(connectorUrl)}">Copy</button></div>
  <p class="hint">Claude → Settings → Connectors → Add custom connector → paste this URL → Connect.</p>
</div>
<div class="steps"><div><b>One message</b>Say “publish this”. You get a link.</div><div><b>Looks identical</b>Every version is checked against the original before it goes live.</div><div><b>Yours to manage</b>Claim it, choose who sees it, stack many into one portal.</div></div>
</div></section>
<script>(function(){var z=document.getElementById("zone"),f=document.getElementById("file");z.onclick=function(){f.click()};
function go(file){if(!file)return;var r=new FileReader();r.onload=function(){document.getElementById("html").value=r.result;document.getElementById("fname").value=file.name;z.textContent="Publishing "+file.name+"…";document.getElementById("up").submit()};r.readAsText(file)}
f.onchange=function(){go(f.files[0])};z.ondragover=function(ev){ev.preventDefault();z.classList.add("over")};z.ondragleave=function(){z.classList.remove("over")};
z.ondrop=function(ev){ev.preventDefault();z.classList.remove("over");go(ev.dataTransfer.files[0])}})()</script>`;
  return shell(ctx, { title: "Build anywhere, host it here", user, body, bare: true });
}

// ---------------- Link moment ----------------
export function linkMomentPage(ctx: UiContext, user: User, p: ProjectRow, toast?: string): string {
  const link = ctx.linkFor("project", p);
  const dep = p.live_deployment_id;
  const body = `
<div style="display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-top:8px">
  <div><h1>${dep ? "It's live." : "Almost there."}</h1><p class="sub">${e(p.name)}</p></div>
  ${user.email ? `<a class="btn ghost" href="/s/a/${e(p.slug)}">Manage</a>` : `<a class="btn" href="/claim">Claim it to keep it</a>`}
</div>
${dep ? `<div class="linkbar"><code>${e(link)}</code><button class="btn small" data-copy="${e(link)}">Copy link</button><a class="btn small ghost" href="${e(link)}" target="_blank" rel="noopener">Open</a></div>` : `<div class="warnbar">This version didn't pass the check yet. <a href="/s/a/${e(p.slug)}">See why</a>.</div>`}
<div class="stage" style="margin-top:22px">${dep ? `<iframe title="${e(p.name)}" sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" src="${e(ctx.previewSrc(dep))}"></iframe>` : ""}</div>`;
  return shell(ctx, { title: p.name, user, body, toast });
}

// ---------------- Space ----------------
export function spacePage(ctx: UiContext, user: User, space: Space & { role: Role }, spaces: Array<Space & { role: Role }>, toast?: string): string {
  const projects = ctx.accounts.projectsIn(space.id);
  const portals = ctx.accounts.portalsIn(space.id);
  const canEdit = ["owner", "admin", "editor"].includes(space.role);
  const cards = projects.map(p => {
    const held = !p.live_deployment_id;
    return `<a class="card" href="/s/a/${e(p.slug)}"><div class="thumb" ${thumb(p.live_deployment_id ?? ctx.store.listDeployments(p.id)[0]?.id)}></div>${held ? `<span class="pill held">Not live</span>` : visPill(p.visibility)}
<div class="meta"><b>${e(p.name)}</b><span>Updated ${ago(p.last_imported_at)}</span></div></a>`;
  }).join("");
  const portalCards = portals.map(pt => {
    const first = JSON.parse(pt.layout_json).tiles[0]?.project;
    const fp = first ? ctx.store.getProject(first) : undefined;
    return `<a class="card" href="/s/p/${e(pt.slug)}"><div class="thumb" ${thumb(fp?.live_deployment_id)}></div>${visPill(pt.visibility)}
<div class="meta"><b>${e(pt.name)}</b><span>${JSON.parse(pt.layout_json).tiles.length} artifacts · portal</span></div></a>`;
  }).join("");
  const body = `
<h1>${e(space.name)}</h1><p class="sub">${projects.length ? `${projects.length} artifact${projects.length === 1 ? "" : "s"}${portals.length ? ` · ${portals.length} portal${portals.length === 1 ? "" : "s"}` : ""}` : "Nothing here yet."}</p>
${(() => { const k = keepNotice(ctx.accounts, user); return k ? `<div class="keepbar ${k.kind}">${keepNoticeHtml(k, c => `<a class="btn small" href="/claim">${e(c)}</a>`)}</div>` : ""; })()}
<div class="grid">${cards}
<a class="card new" href="/"><div><b style="color:var(--ink);font-size:16px">Publish something</b><br>Drop a file, or say “publish this to Herkness” in Claude.</div></a></div>
<h2>Portals</h2>
<div class="grid">${portalCards}${canEdit && projects.length ? `<a class="card new" href="/s/p/new"><div><b style="color:var(--ink);font-size:16px">New portal</b><br>Stack artifacts into one page with one link.</div></a>` : portals.length ? "" : `<p class="sub">Publish two or more artifacts, then stack them into a portal.</p>`}</div>`;
  return shell(ctx, { title: space.name, user, space, spaces, body, toast });
}

// ---------------- Shared pieces ----------------
function visibilityPanel(ctx: UiContext, kind: "project" | "portal", row: ProjectRow | Portal, action: string, canEdit: boolean): string {
  const vis = (row.visibility ?? "public") as Visibility;
  const teams = ctx.accounts.teams(row.space_id!);
  const grants = ctx.accounts.grants(kind, row.id);
  return `<div class="panel"><h3>Who can open it</h3>
<form method="post" action="${action}"><input type="hidden" name="do" value="visibility"><input type="hidden" name="visibility" value="${vis}">
<div class="seg">${(["private", "people", "team", "company", "public"] as Visibility[]).map(v => `<button type="button" data-vis="${v}" aria-pressed="${v === vis}"${canEdit ? "" : " disabled"}>${VIS_LABEL[v]}</button>`).join("")}</div>
${vis === "team" ? `<div class="field"><select name="team" onchange="this.form.submit()">${teams.length ? teams.map(t => `<option value="${e(t.id)}"${t.id === row.team_id ? " selected" : ""}>${e(t.name)}</option>`).join("") : `<option value="">No teams yet</option>`}</select></div>` : ""}
</form>
<p class="hint">${VIS_HINT[vis]}${vis === "team" && !teams.length ? ` <a href="/s/settings">Create a team</a>.` : ""}</p>
${vis === "people" || grants.length ? `<div class="chips">${grants.map(g => `<span class="chip">${e(g)}${canEdit ? `<form method="post" action="${action}" style="display:inline"><input type="hidden" name="do" value="revoke"><input type="hidden" name="pattern" value="${e(g)}"><button aria-label="Remove ${e(g)}">×</button></form>` : ""}</span>`).join("")}</div>
${canEdit ? `<form method="post" action="${action}" class="field"><input type="hidden" name="do" value="grant"><input name="pattern" placeholder="name@company.com or @company.com" required><button class="btn small">Add</button></form>` : ""}` : ""}
</div>`;
}

function domainPanel(ctx: UiContext, kind: "project" | "portal", row: ProjectRow | Portal, action: string, canEdit: boolean): string {
  const ds = ctx.accounts.domainsFor(kind, row.id);
  return `<div class="panel"><h3>Your domain</h3>
${ds.map(d => domainRow(ctx, d, action, canEdit)).join("")}
${canEdit ? `<form method="post" action="${action}" class="field"><input type="hidden" name="do" value="add_domain"><input name="hostname" placeholder="reports.yourcompany.com" required><button class="btn small">Add</button></form>` : ""}
${ds.length ? "" : `<p class="hint">Put this on your own address. You add one DNS record; we handle the certificate.</p>`}</div>`;
}

function domainRow(ctx: UiContext, d: CustomDomain, action: string, canEdit: boolean): string {
  const detail = d.detail_json ? JSON.parse(d.detail_json) : {};
  const records: Array<{ type: string; name: string; value: string }> = detail.records ?? [{ type: "CNAME", name: d.hostname, value: ctx.dnsTarget }];
  return `<div style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="font-size:14px">${e(d.hostname)}</b>
<span class="pill ${d.status === "active" ? "live" : d.status === "error" ? "fail" : "held"}">${d.status === "active" ? "Live" : d.status === "error" ? "Problem" : "Waiting for DNS"}</span></div>
${d.status === "active" ? `<p class="hint"><a href="https://${e(d.hostname)}" target="_blank" rel="noopener">https://${e(d.hostname)}</a></p>` : `<p class="hint">At your DNS provider, add:</p>${records.map(r => `<div class="copyfield"><code>${e(r.type)} · ${e(r.name)} → ${e(r.value)}</code><button class="btn small ghost" type="button" data-copy="${e(r.value)}">Copy</button></div>`).join("")}
${detail.message ? `<p class="hint">${e(detail.message)}</p>` : ""}`}
${canEdit ? `<form method="post" action="${action}" style="margin-top:6px"><input type="hidden" name="do" value="remove_domain"><input type="hidden" name="hostname" value="${e(d.hostname)}"><button class="btn small ghost">Remove</button></form>` : ""}</div>`;
}

// ---------------- Artifact ----------------
export function artifactPage(ctx: UiContext, user: User, space: Space & { role: Role }, spaces: Array<Space & { role: Role }>, p: ProjectRow, toast?: string): string {
  const canEdit = ["owner", "admin", "editor"].includes(space.role);
  const action = `/s/a/${p.slug}`;
  const link = ctx.linkFor("project", p);
  const deps = ctx.store.listDeployments(p.id);
  const live = deps.find(d => d.id === p.live_deployment_id);
  const latest = deps[0];
  const latestV = latest?.verify_json ? JSON.parse(latest.verify_json) : undefined;
  const sv = p.latest_source_version_id ? ctx.store.getSourceVersion(p.latest_source_version_id) : undefined;
  const analysis = sv?.analysis_json ? JSON.parse(sv.analysis_json) : undefined;
  const showDep = live ?? latest;

  const verRows = deps.slice(0, 12).map(d => {
    const v = d.verify_json ? JSON.parse(d.verify_json) : undefined;
    const isLive = d.id === p.live_deployment_id;
    const label = isLive ? "Live now" : d.status === "retired" ? "Earlier version" : v?.status === "fail" ? "Didn't pass" : v?.status === "changed" ? "Waiting for you" : "Ready";
    return `<div class="ver"><div class="t" ${thumb(d.id)}></div><div class="d"><b>${label}</b><span>${ago(d.created_at)}${v?.status && !isLive && d.status !== "retired" ? ` · ${e((v.problems?.[0] ?? v.changes?.[0] ?? "").slice(0, 90))}` : ""}</span></div>
${!isLive && canEdit ? `<form method="post" action="${action}"><input type="hidden" name="do" value="promote"><input type="hidden" name="deployment" value="${e(d.id)}"><button class="btn small ${d.status === "retired" ? "ghost" : ""}">${d.status === "retired" ? "Restore" : "Publish"}</button></form>` : ""}</div>`;
  }).join("");

  const body = `
<div style="display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap">
 <div><p class="sub" style="margin:0"><a href="/s" style="text-decoration:none">← ${e(space.name)}</a></p>
 ${canEdit ? `<form method="post" action="${action}"><input type="hidden" name="do" value="rename"><h1><input name="name" value="${e(p.name)}" aria-label="Name" style="border:0;background:transparent;font:inherit;letter-spacing:inherit;width:min(720px,80vw);padding:0" onchange="this.form.submit()"></h1></form>` : `<h1>${e(p.name)}</h1>`}
 <p class="sub">Updated ${ago(p.last_imported_at)}${p.upstream_url ? ` · <a href="${e(p.upstream_url)}" target="_blank" rel="noopener">original</a>` : ""}</p></div>
</div>
${live ? `<div class="linkbar"><code>${e(link)}</code><button class="btn small" data-copy="${e(link)}">Copy link</button><a class="btn small ghost" href="${e(link)}" target="_blank" rel="noopener">Open</a></div>${canEdit && p.space_path && link.includes(`/${p.space_path}/`) ? `<form method="post" action="${action}" class="hint" style="display:flex;align-items:center;gap:6px;margin-top:8px"><input type="hidden" name="do" value="path">Link name <input name="path" value="${e(p.space_path)}" aria-label="Link name" pattern="[A-Za-z0-9-]{2,48}" style="width:180px"><button class="btn small ghost">Save</button></form>` : ""}` : `<div class="warnbar">Not live yet.${latestV ? ` ${e(latestV.problems?.[0] ?? latestV.changes?.[0] ?? latestV.summary ?? "")}` : ""}</div>`}
<div class="two" style="margin-top:22px">
 <div><div class="stage">${showDep ? `<iframe title="${e(p.name)}" sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" src="${e(ctx.previewSrc(showDep.id))}"></iframe>` : ""}</div>
 ${latestV ? `<div class="panel" style="margin-top:16px"><h3>Check</h3><p style="margin:0;font-size:14px">${e(latestV.summary)}</p>${[...(latestV.problems ?? []), ...(latestV.changes ?? [])].map((x: string) => `<p class="hint">• ${e(x)}</p>`).join("")}<p class="hint">Compared with ${e(latestV.reference)}.${latestV.diff ? ` <a href="/thumb/${e(latest.id)}.png?diff=1" target="_blank">See differences</a>` : ""}</p></div>` : ""}
 ${analysis ? `<div class="panel"><h3>What's inside</h3><p style="margin:0 0 6px;font-size:14px">${e(analysis.summary)}</p>${analysis.findings.map((f: any) => `<p class="hint">• ${e(f.text)}</p>`).join("")}${analysis.context ? `<p class="hint">• Data: ${e(analysis.context)}</p>` : ""}</div>` : ""}
 </div>
 <aside>
  ${visibilityPanel(ctx, "project", p, action, canEdit)}
  <div class="panel"><h3>Versions</h3><div class="versions">${verRows || `<p class="hint">None yet.</p>`}</div></div>
  ${domainPanel(ctx, "project", p, action, canEdit)}
  ${canEdit ? `<details class="panel"><summary style="cursor:pointer;font-weight:600;font-size:14px">Advanced</summary>${layersForm(ctx, p, action)}
  <form method="post" action="${action}" onsubmit="return confirm('Delete ${e(p.name).replace(/'/g, "")} and its link?')" style="margin-top:14px"><input type="hidden" name="do" value="delete"><button class="btn small ghost" style="color:var(--bad)">Delete</button></form></details>` : ""}
 </aside>
</div>`;
  return shell(ctx, { title: p.name, user, space, spaces, body, toast });
}

function layersForm(ctx: UiContext, p: ProjectRow, action: string): string {
  const layers = p.layers_json ? JSON.parse(p.layers_json) : undefined;
  const fonts: string[] = layers?.fonts ?? [];
  const hide: string[] = layers?.hide ?? [];
  return `<form method="post" action="${action}" style="margin-top:12px"><input type="hidden" name="do" value="layers">
<p class="hint" style="margin-top:0">Added around the artifact when it's hosted. Its code is never changed.</p>
<label style="display:flex;gap:8px;font-size:14px;margin:8px 0"><input type="checkbox" name="fonts_auto" ${layers === undefined || fonts.length ? "checked" : ""}> Serve the fonts it asks for${fonts.length ? ` (${e(fonts.join(", "))})` : ""}</label>
<label style="font-size:14px">Hide in the hosted copy (CSS selectors)<textarea name="hide" rows="2" style="width:100%;margin-top:6px;border:1px solid var(--line);border-radius:12px;padding:8px" placeholder=".admin">${e(hide.join("\n"))}</textarea></label>
<button class="btn small" style="margin-top:8px">Save and rebuild</button></form>`;
}

// ---------------- Portal builder ----------------
export function portalPageUi(ctx: UiContext, user: User, space: Space & { role: Role }, spaces: Array<Space & { role: Role }>, portal: Portal | undefined, toast?: string): string {
  const canEdit = ["owner", "admin", "editor"].includes(space.role);
  const projects = ctx.accounts.projectsIn(space.id).filter(p => p.live_deployment_id);
  const layout = portal ? JSON.parse(portal.layout_json) : { style: "tabs", tiles: [] };
  const chosen: string[] = layout.tiles.map((t: any) => t.project);
  const ordered = [...chosen.map(id => projects.find(p => p.id === id)).filter(Boolean), ...projects.filter(p => !chosen.includes(p.id))] as ProjectRow[];
  const action = portal ? `/s/p/${portal.slug}` : "/s/p/new";
  const link = portal ? ctx.linkFor("portal", portal) : "";
  const body = `
<p class="sub" style="margin:0"><a href="/s" style="text-decoration:none">← ${e(space.name)}</a></p>
<h1>${portal ? e(portal.name) : "New portal"}</h1><p class="sub">Stack artifacts into one page with one link. Viewers only see the artifacts they can open.</p>
${portal ? `<div class="linkbar" style="margin-bottom:22px"><code>${e(link)}</code><button class="btn small" data-copy="${e(link)}">Copy link</button><a class="btn small ghost" href="${e(link)}" target="_blank" rel="noopener">Open</a></div>` : ""}
<div class="two"><div>
<form method="post" action="${action}"><input type="hidden" name="do" value="save">
 <div class="panel"><div class="field" style="margin-top:0"><input name="name" value="${e(portal?.name ?? "")}" placeholder="Portal name, e.g. Ample · Client reporting" required ${canEdit ? "" : "disabled"}></div>
 <div class="seg" style="margin-top:12px">${["tabs", "grid"].map(s => `<label style="cursor:pointer"><input type="radio" name="style" value="${s}" ${layout.style === s ? "checked" : ""} style="margin-right:6px">${s === "tabs" ? "Tabs" : "Grid"}</label>`).join("&nbsp;&nbsp;")}</div></div>
 <div class="tilepick">${ordered.map(p => `<label><input type="checkbox" name="tile" value="${e(p.id)}" ${chosen.includes(p.id) ? "checked" : ""}><div><div class="thumb" ${thumb(p.live_deployment_id)}></div><div class="n">${e(p.name)}</div></div></label>`).join("") || `<p class="hint">Publish some artifacts first.</p>`}</div>
 ${canEdit ? `<button class="btn" style="margin-top:18px">${portal ? "Save" : "Create portal"}</button>` : ""}
</form></div>
<aside>${portal ? visibilityPanel(ctx, "portal", portal, action, canEdit) + domainPanel(ctx, "portal", portal, action, canEdit) + (canEdit ? `<form method="post" action="${action}" onsubmit="return confirm('Delete this portal? The artifacts stay.')"><input type="hidden" name="do" value="delete"><button class="btn small ghost" style="color:var(--bad)">Delete portal</button></form>` : "") : `<div class="panel"><p class="hint" style="margin:0">Pick the artifacts, in the order you want the tabs. You can change who sees it after creating it.</p></div>`}</aside></div>`;
  return shell(ctx, { title: portal?.name ?? "New portal", user, space, spaces, body, toast });
}

// ---------------- Settings ----------------
export function settingsPage(ctx: UiContext, user: User, space: Space & { role: Role }, spaces: Array<Space & { role: Role }>, toast?: string, theme: ThemeChoice = "system"): string {
  const admin = space.role === "owner" || space.role === "admin";
  const members = ctx.accounts.members(space.id);
  const teams = ctx.accounts.teams(space.id);
  const body = `
<p class="sub" style="margin:0"><a href="/s" style="text-decoration:none">← ${e(space.name)}</a></p>
<h1>Settings</h1><p class="sub">${e(space.name)} · ${space.kind === "company" ? "Company space" : "Personal space"} · Free plan</p>
<div class="two"><div>
 <div class="panel"><h3>Space</h3><form method="post" action="/s/settings"><input type="hidden" name="do" value="space">
  <div class="field" style="margin-top:0"><input name="name" value="${e(space.name)}" ${admin ? "" : "disabled"} aria-label="Space name"></div>
  ${ctx.spacesDomain ? `<div class="field"><input name="subdomain" value="${e(space.subdomain ?? "")}" ${admin ? "" : "disabled"} aria-label="Address" style="text-align:right"><span style="align-self:center;color:var(--muted)">.${e(ctx.spacesDomain)}</span></div><p class="hint">Your links live here. Changing it changes every link in this space.</p>` : ""}
  <div class="field"><select name="kind" ${admin ? "" : "disabled"}><option value="personal"${space.kind === "personal" ? " selected" : ""}>Personal</option><option value="company"${space.kind === "company" ? " selected" : ""}>Company</option></select>
  <input name="email_domain" value="${e(space.email_domain ?? "")}" placeholder="company.com (for “Company” access)" ${admin ? "" : "disabled"}></div>
  ${admin ? `<button class="btn small" style="margin-top:10px">Save</button>` : ""}</form></div>
 <div class="panel"><h3>People</h3><table class="plain">${members.map(m => `<tr><td>${e(m.email ?? "Unclaimed account")}${m.user_id === user.id ? " (you)" : ""}</td><td>${admin && m.user_id !== user.id ? `<form method="post" action="/s/settings" style="display:inline-flex;gap:6px"><input type="hidden" name="do" value="role"><input type="hidden" name="user" value="${e(m.user_id)}"><select name="role" onchange="this.form.submit()">${(["owner", "admin", "editor", "viewer"] as Role[]).map(r => `<option${r === m.role ? " selected" : ""}>${r}</option>`).join("")}<option value="remove">remove</option></select></form>` : e(m.role)}</td></tr>`).join("")}</table>
 ${admin ? `<form method="post" action="/s/settings" class="field"><input type="hidden" name="do" value="invite"><input name="email" type="email" placeholder="colleague@company.com" required><select name="role" style="flex:0 0 120px"><option>viewer</option><option>editor</option><option>admin</option></select><button class="btn small">Add</button></form><p class="hint">They sign in with a link we email them. Viewers can open what's shared with the space; editors can publish and change settings.</p>` : ""}</div>
 <div class="panel"><h3>Teams</h3>${teams.map(t => `<details style="margin:6px 0"><summary style="cursor:pointer"><b>${e(t.name)}</b> <span class="hint">${t.members} member${t.members === 1 ? "" : "s"}</span></summary>
 ${admin ? `<form method="post" action="/s/settings" style="margin:8px 0 0"><input type="hidden" name="do" value="team_members"><input type="hidden" name="team" value="${e(t.id)}">${members.map(m => `<label style="display:flex;gap:8px;font-size:14px;margin:4px 0"><input type="checkbox" name="member" value="${e(m.user_id)}" ${ctx.accounts.teamMemberIds(t.id).includes(m.user_id) ? "checked" : ""}> ${e(m.email ?? "Unclaimed")}</label>`).join("")}<button class="btn small" style="margin-top:6px">Save</button></form>` : ""}</details>`).join("") || `<p class="hint" style="margin-top:0">No teams yet.</p>`}
 ${admin ? `<form method="post" action="/s/settings" class="field"><input type="hidden" name="do" value="team"><input name="name" placeholder="e.g. Marketing" required><button class="btn small">Create team</button></form>` : ""}</div>
</div><aside>
 <div class="panel"><h3>Connect Claude</h3><p class="hint" style="margin-top:0">Claude → Settings → Connectors → Add custom connector:</p><div class="copyfield"><code>${e(ctx.connectorUrl)}</code><button class="btn small" type="button" data-copy="${e(ctx.connectorUrl)}">Copy</button></div></div>
 <div class="panel"><h3>Domains</h3>${ctx.accounts.domainsInSpace(space.id).map(d => `<p style="margin:4px 0;font-size:14px">${e(d.hostname)} <span class="pill ${d.status === "active" ? "live" : "held"}">${d.status === "active" ? "Live" : "Waiting"}</span></p>`).join("") || `<p class="hint" style="margin:0">Add a domain from any artifact or portal.</p>`}</div>
 <div class="panel"><h3>Appearance</h3><form method="post" action="/s/settings"><input type="hidden" name="do" value="theme"><div class="seg">${(["system", "light", "dark"] as const).map(t => `<button name="theme" value="${t}" aria-pressed="${theme === t}">${t === "system" ? "Match device" : t === "light" ? "Light" : "Dark"}</button>`).join("")}</div></form><p class="hint">Match device follows your phone or computer's light or dark setting.</p></div>
 <div class="panel"><h3>Account</h3>${user.email
   ? `<p class="hint" style="margin-top:0">Signed in as ${e(user.email)}.</p><form method="post" action="/logout"><button class="btn small ghost">Sign out</button></form>`
   : `<p class="hint" style="margin-top:0">This space isn't claimed yet. Claim it with your email first, or you'll need its claim link to get back in after signing out.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn small" href="/claim">Claim it</a><form method="post" action="/logout"><button class="btn small ghost">Sign out</button></form></div>`}</div>
 ${spaces.length < 5 ? `<div class="panel"><h3>New space</h3><form method="post" action="/s/settings" class="field" style="margin-top:0"><input type="hidden" name="do" value="new_space"><input name="name" placeholder="Company name" required><button class="btn small">Create</button></form></div>` : ""}
</aside></div>`;
  return shell(ctx, { title: "Settings", user, space, spaces, body, toast });
}
