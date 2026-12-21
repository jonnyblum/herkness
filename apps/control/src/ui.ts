// The product UI. Server-rendered, no client build. Calm, flat, visual: one thing on screen at a
// time, the link is always the hero, and every action is one or two clicks.

import { themed, THEME_BOOT, type ThemeChoice } from "./theme.ts";
import type { Store, ProjectRow, DeploymentRow } from "../../../packages/core/src/store.ts";
import type { Accounts, Portal, Space, User, Visibility, Role } from "../../../packages/core/src/accounts.ts";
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
export type KeepNotice = { kind: "pages" | "space"; text: string; short: string; cta: string; href: string };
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
    return { kind: "pages", text: `You have ${what}, expiring ${day(until)}.`, short: `${pages === 1 ? "1 page expires" : `${pages} pages expire`} ${day(until)}`, cta: "View", href: "/s" };
  }
  const until = infos.map(x => x.i?.until).filter((t): t is number => Boolean(t)).sort((a, b) => a - b)[0];
  return { kind: "space", text: "You're using an unclaimed space. {cta} with your email to keep everything. Unclaimed links stop working after 30 days.",
    short: until ? `Unclaimed space · expires ${day(until)}` : "Unclaimed space", cta: "Claim it", href: "/claim" };
}
/** The notice as HTML: a sentence with an inline link (space), or a sentence and a button (pages). */
export function keepNoticeHtml(k: KeepNotice, button: (cta: string) => string): string {
  const [before, after] = k.text.split("{cta}");
  const lg = after !== undefined ? `${e(before)}<a class="il" href="${k.href}">${e(k.cta)}</a>${e(after)}` : e(k.text);
  return `<span class="lg">${lg}</span><span class="sm">${e(k.short)}</span>${after !== undefined ? `<span class="smb">${button(k.cta)}</span>` : button(k.cta)}`;
}

export const VIS_LABEL: Record<Visibility, string> = { private: "Only me", people: "People", team: "Team", company: "Company", public: "Anyone with link" };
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
${themed("--bg:#f7f8fa;--ink:#0b0b0c;--muted:#86868b;--line:#e6e7ec;--card:#fff;--soft:#f1f2f5;--accent:#111;--ok:#1f7a3f;--warn:#a1620b;--bad:#b3261e;--surface:#fff;--on-ink:#fff;--top:rgba(247,248,250,.72);--glass:rgba(255,255,255,.62);--glass-line:rgba(15,23,42,.07);--glass-hi:rgba(255,255,255,.9);--glow:rgba(91,148,240,.10);--logo-dot:#4a87ec;--pill-text:#555;--ok-bg:#e9f5ec;--warn-bg:#fff3dc;--bad-bg:#fde7e5;--pill-on-card:rgba(255,255,255,.92);--dash:#d5d7de;--text2:#444;--steps-bg:rgba(255,255,255,.7);--warn-fg:#5c3b05;--keep-bg:#eaf2fe;--keep-fg:#1d3f7a;--keep-btn:#1d3f7a;--tab-on:#e8e9ee;--tab-hover:#f1f2f5;--h1:#ffe3cc;--h2:#d9e4ff;--h3:#f3e4ff;--shadow:rgba(0,0,0,.25)", "--bg:#0d0d0f;--ink:#ededf0;--muted:#8d8d95;--line:#27272c;--card:#161619;--soft:#1f1f23;--accent:#ededf0;--ok:#4ade80;--warn:#fbbf24;--bad:#f87171;--surface:#161619;--on-ink:#0d0d0f;--top:rgba(13,13,15,.7);--glass:rgba(255,255,255,.045);--glass-line:rgba(255,255,255,.08);--glass-hi:rgba(255,255,255,.06);--glow:rgba(91,148,240,.12);--logo-dot:#5b94f0;--pill-text:#b9b9c0;--ok-bg:rgba(74,222,128,.12);--warn-bg:rgba(251,191,36,.12);--bad-bg:rgba(248,113,113,.12);--pill-on-card:rgba(22,22,25,.92);--dash:#36363c;--text2:#b9b9c0;--steps-bg:rgba(22,22,25,.7);--warn-fg:#fcd34d;--keep-bg:#12213a;--keep-fg:#bdd2f6;--keep-btn:#3d6fd6;--tab-on:#2a2a30;--tab-hover:#1f1f24;--h1:#2a1d12;--h2:#121a33;--h3:#1f1430;--shadow:rgba(0,0,0,.6)")}
*{box-sizing:border-box}html{-webkit-font-smoothing:antialiased}body{margin:0;font:15px/1.5 Geist,Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:radial-gradient(1200px 520px at 50% -180px,var(--glow),transparent 70%) no-repeat,var(--bg);min-height:100vh}
a{color:inherit}button,input,select,textarea{font:inherit;color:inherit}
.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:16px;height:64px;padding:0 max(28px,calc((100% - 1180px) / 2 + 28px));background:var(--top);backdrop-filter:saturate(180%) blur(18px);-webkit-backdrop-filter:saturate(180%) blur(18px);border-bottom:1px solid var(--glass-line)}
.logo{font-family:Geist,Inter,system-ui,sans-serif;font-weight:700;letter-spacing:-.055em;font-size:19px;text-decoration:none;color:var(--ink)}.logo span{color:var(--logo-dot);margin-left:.04em}
.right{display:flex;align-items:center;gap:10px}.who{color:var(--muted);font-size:13px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:8px;background:var(--ink);color:var(--on-ink);font-weight:500;padding:10px 16px;cursor:pointer;text-decoration:none;white-space:nowrap}
.btn.ghost{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}.btn.small{height:34px;padding:0 12px;font-size:13.5px}.btn.light{background:var(--surface);color:var(--ink)}
.btn:disabled{opacity:.4;cursor:default}
.wrap{max-width:1180px;margin:0 auto;padding:12px 28px 80px}
h1{font-size:36px;font-weight:600;letter-spacing:-.045em;line-height:1.1;margin:28px 0 6px}h2{font-size:18px;letter-spacing:-.02em;margin:40px 0 14px}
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
.linkbar{display:flex;align-items:center;gap:10px;background:var(--surface);border-radius:10px;padding:6px 6px 6px 20px;box-shadow:0 1px 2px rgba(0,0,0,.05);max-width:760px}
.linkbar code{flex:1;font:500 14px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.stage{background:var(--surface);border-radius:26px;overflow:hidden;box-shadow:0 30px 80px -40px rgba(0,0,0,.35)}
.stage iframe{display:block;width:100%;height:72vh;border:0;background:var(--surface)fff}
.two{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:28px;align-items:start}@media(max-width:960px){.two{grid-template-columns:1fr}}
.panel{background:var(--surface);border-radius:22px;padding:20px;margin-bottom:16px}.panel h3{margin:0 0 12px;font-size:14px;letter-spacing:-.01em}
.seg{display:flex;flex-wrap:wrap;gap:6px}.seg button{border:0;border-radius:7px;padding:7px 12px;background:var(--soft);cursor:pointer;font-size:13px;font-weight:600;color:var(--pill-text)}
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
.keepbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:var(--keep-bg);color:var(--keep-fg);border-radius:10px;padding:8px 8px 8px 16px;margin:0 0 18px;font-size:14px}.keepbar .btn{flex:none;background:var(--keep-btn);color:var(--on-ink)}.keepbar .sm,.keepbar .smb{display:none}.keepbar .il{color:inherit;font-weight:600;text-underline-offset:3px}.keepbar.space{justify-content:flex-start}@media(max-width:600px){.keepbar,.keepbar.space{flex-wrap:nowrap;justify-content:space-between;gap:10px;padding:6px 6px 6px 14px;font-size:13.5px}.keepbar .lg{display:none}.keepbar .sm{display:block;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.keepbar .smb{display:inline-flex;flex:none}}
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
.lib-label{font:500 12px "Geist Mono",ui-monospace,monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:48px 0 18px}
.lib{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:36px 28px}
.item{position:relative;min-width:0}
.item .cover{position:absolute;inset:0;z-index:1;border-radius:10px}
.pf{display:flex;flex-direction:column;padding:1px}.pf-h{flex:none;display:flex;align-items:center;gap:3px;height:26px;padding:0 8px;border-bottom:1px solid var(--line);overflow:hidden;border-radius:9px 9px 0 0;background:var(--surface)}
.pf-h b{font-size:10.5px;white-space:nowrap}.pf-h i{font-style:normal;font-size:9.5px;font-weight:600;padding:3px 8px;border-radius:4px;color:var(--muted);white-space:nowrap;max-width:40%;overflow:hidden;text-overflow:ellipsis}.pf-h i.on{background:var(--tab-on);color:var(--ink)}
.pf-b{flex:1;border-radius:0 0 9px 9px;background:var(--surface) center top/100% auto no-repeat}.pf-g{flex:1;display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:1fr;gap:5px;padding:6px;background:var(--bg);overflow:hidden;border-radius:0 0 9px 9px}
.pf-g div{min-height:0;border-radius:4px;background:var(--surface) center top/100% auto no-repeat;box-shadow:0 0 0 1px var(--line)}
.item .frame{aspect-ratio:16/10;border-radius:10px;overflow:hidden;background:var(--surface) center top/cover no-repeat;box-shadow:inset 0 0 0 1px var(--line);transition:box-shadow .15s ease}
.item:hover .frame{box-shadow:inset 0 0 0 1px var(--line3,#b9b9c0)}
.item .info{display:flex;align-items:center;gap:8px;margin-top:12px}.item .tx{flex:1;min-width:0}
.acts{position:relative;z-index:2;display:flex;align-items:center;gap:2px;opacity:0;transition:opacity .12s}.item:hover .acts,.item:focus-within .acts,.acts.on,.acts:has(details[open]){opacity:1}@media(hover:none){.acts{opacity:1}}
.more>summary{display:grid;place-items:center;width:28px;height:28px;border-radius:7px;color:var(--muted);cursor:pointer;list-style:none}.more>summary::-webkit-details-marker{display:none}.more>summary:hover,.more[open]>summary{background:var(--soft);color:var(--ink)}.more svg{width:16px;height:16px}
.pop{position:fixed;z-index:50;min-width:168px;padding:5px;border-radius:10px;background:var(--surface);box-shadow:0 0 0 1px var(--line),0 16px 40px -14px var(--shadow)}
.pop a,.pop button{display:flex;align-items:center;width:100%;height:32px;padding:0 10px;border:0;border-radius:6px;background:transparent;font:inherit;font-size:13.5px;color:var(--ink);text-decoration:none;cursor:pointer;text-align:left;white-space:nowrap}.pop a:hover,.pop button:hover{background:var(--soft)}.pop button.ok{color:var(--ok)}
.item .t{margin:0 1px;font-size:15px;font-weight:550;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.item .row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:2px 1px 0;color:var(--muted);font-size:13px}
.item .row span{display:inline-flex;align-items:center;gap:6px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.item .row svg{width:13px;height:13px;flex:none}
.item .held{color:var(--warn)}.item .held::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.cp{position:relative;z-index:2;flex:none;display:grid;place-items:center;width:28px;height:28px;margin:0;border:0;border-radius:7px;background:transparent;color:var(--muted);cursor:pointer;transition:background .15s,color .15s}
.cp:hover{background:var(--soft);color:var(--ink)}.cp.ok{color:var(--ok)}.cp svg{width:15px;height:15px}
.item.add .frame{display:grid;place-items:center;background:transparent;box-shadow:inset 0 0 0 1px var(--line)}
.item.add .plus{display:grid;place-items:center;width:40px;height:40px;border-radius:10px;background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);font-size:22px;font-weight:300;line-height:1;transition:transform .2s}
.item.add:hover .plus{transform:scale(1.06)}
.item.add .row{white-space:normal}
.empty{color:var(--muted);font-size:14px;margin:0}
.head{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;flex-wrap:wrap}.head h1{margin-bottom:6px}.head .sub{margin:0}
.search{display:flex;align-items:center;gap:10px;width:min(340px,100%);height:38px;padding:0 12px;border-radius:8px;background:var(--glass);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:inset 0 0 0 1px var(--glass-line);color:var(--muted);margin-bottom:2px}
.search:focus-within{box-shadow:inset 0 0 0 1px var(--ink)}.search svg{width:15px;height:15px;flex:none}
.search input::-webkit-search-cancel-button{-webkit-appearance:none;appearance:none}.search input{flex:1;min-width:0;border:0;outline:0;background:transparent;font-size:14px;color:var(--ink)}.search input::placeholder{color:var(--muted)}
.toolbar{margin-top:32px}.shelf-t{margin:0;font-size:20px;font-weight:600;letter-spacing:-.02em}
.shelf-h{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:40px 0 18px}.shelf-h .lib-label{margin:0}.lib-label .n{color:var(--ink);margin-left:6px}
.shelf-c{display:flex;align-items:center;gap:6px;transition:opacity .15s}@media(hover:hover){[data-shelf]:not(.full) .shelf-c{opacity:0}[data-shelf]:hover .shelf-c,[data-shelf]:focus-within .shelf-c{opacity:1}}
.arr{display:grid;place-items:center;width:30px;height:30px;border:0;border-radius:50%;background:transparent;color:var(--muted);cursor:pointer;box-shadow:inset 0 0 0 1px var(--glass-line)}.arr:hover{color:var(--ink);background:var(--soft)}.arr:disabled{opacity:.35;cursor:default;background:transparent}.arr svg{width:14px;height:14px}
.all{font-size:13.5px;font-weight:500;color:var(--ink);text-decoration:none;margin-left:8px}.all:hover{text-decoration:underline}
.rail{display:grid;grid-auto-flow:column;grid-auto-columns:calc((100% - 84px) / 3.5);gap:28px;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;padding:6px 2px 10px;margin:-6px -2px -10px}
.rail::-webkit-scrollbar{display:none}.rail>.item{scroll-snap-align:start}
.settings{max-width:720px;margin:0 auto}
.sh{font-size:16px;font-weight:600;letter-spacing:-.01em;margin:44px 0 0;padding:0 0 12px;border-bottom:1px solid var(--line)}
.sform{padding:18px 0 4px 14px}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.fld{display:flex;flex-direction:column;gap:6px;min-width:0}.fld>span{font-size:13px;font-weight:500;color:var(--text2)}
.grid2.withsave{grid-template-columns:1fr 1fr auto;align-items:end}.sact{display:flex;visibility:hidden}.sform:focus-within .sact,.sform.dirty .sact{visibility:visible}@media(max-width:640px){.sact{display:none}.sform:focus-within .sact,.sform.dirty .sact{display:flex}}.sact small,.note{color:var(--muted);font-size:12.5px;line-height:1.5}.note{display:block;margin:8px 0 0}
.in{height:36px;width:100%;min-width:0;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);font-size:14px;outline:none}
.in:focus{border-color:var(--ink)}.in:disabled{opacity:.6}select.in{width:auto;padding-right:28px}
.in.flat{border-color:transparent;background:transparent;height:32px;color:var(--muted);font-size:13.5px;text-align:right;cursor:pointer}.in.flat:hover{background:var(--soft)}
.addr-in{display:flex;align-items:stretch;height:36px;border:1px solid var(--line);border-radius:8px;background:var(--surface);overflow:hidden}.addr-in:focus-within{border-color:var(--ink)}
.addr-in .in{border:0;border-radius:0;height:34px}.addr-in em{font-style:normal;color:var(--muted);display:flex;align-items:center;padding:0 10px;background:var(--soft);border-left:1px solid var(--line);white-space:nowrap;font-size:13.5px}
.srow{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:16px 0 4px 14px}
.srow .l{min-width:0}.srow .l b{display:block;font-size:14px;font-weight:500}.srow .l p{margin:2px 0 0;color:var(--muted);font-size:13px}.srow .r{flex:none;font-size:14px}
.dl{display:flex;flex-direction:column;align-items:flex-end;gap:4px}.dl i{font-style:normal;font-size:12px;color:var(--muted);margin-left:6px}.dl i.ok{color:var(--ok)}
.mlist{list-style:none;margin:0;padding:0 0 0 14px}.mlist li{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:46px;border-bottom:1px solid var(--line)}.mlist li:last-child{border-bottom:0}.mlist li.col{display:block}
.mlist .nm{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}.mlist details summary{display:flex;justify-content:space-between;align-items:center;min-height:48px;cursor:pointer;list-style:none}.mlist details summary::-webkit-details-marker{display:none}
.role{color:var(--muted);font-size:13.5px}.you{font-style:normal;color:var(--muted);font-size:12.5px;margin-left:6px}
.addrow form{display:flex;align-items:center;gap:8px;width:100%}.hopen{flex:1;height:34px;margin-left:-10px;padding:0 10px;border:0;border-radius:8px;background:transparent;color:var(--muted);font:inherit;font-size:14px;text-align:left;cursor:pointer}.hopen:hover{background:var(--soft)}
.hostin{flex:1;min-width:0;display:flex;align-items:center;height:34px;margin-left:-10px;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface);cursor:text;font-size:14px}.hostin input{border:0;background:transparent;color:var(--ink);font:inherit;font-size:14px;padding:0;outline:none;min-width:0;letter-spacing:inherit}
.hostin .sb{flex:none;border-bottom:1.5px dashed var(--line3,#c4c5cc);border-radius:0;height:20px}.hostin .sb:focus{border-bottom-color:var(--ink)}.hostin .hdot{color:var(--ink)}.hostin .dm{flex:1}.hostin .dm::placeholder{color:var(--muted)}
.hostin[hidden],.hopen[hidden],.addrow.hadd .btn[hidden]{display:none!important}.addrow.hadd .btn{display:inline-flex}.addrow{flex-wrap:wrap}.addhint{width:100%;margin:0 0 10px;font-size:13px;color:var(--muted)}
.addin{flex:1;min-width:0;height:34px;margin-left:-10px;padding:0 10px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--ink);font-size:14px;outline:none;cursor:pointer}
.addin::placeholder{color:var(--muted)}.addin:hover{background:var(--soft)}.addin:focus{cursor:text;background:var(--surface);border-color:var(--line)}
.addrow select,.addrow .btn{display:none}.addin:not(:placeholder-shown)~select,.addin:not(:placeholder-shown)~.btn{display:inline-flex}
.inv{display:flex;gap:8px;margin-top:14px}.inv .in[type=email],.inv .in[name=name]{flex:1}.inv select.in{flex:none}
.checks{display:flex;flex-direction:column;gap:8px;padding:4px 0 14px}.checks label{display:flex;gap:8px;align-items:center;font-size:13.5px}
.muted{color:var(--muted);margin:0}
@media(max-width:640px){.grid2,.grid2.withsave{grid-template-columns:1fr}.sact{flex-direction:column;align-items:flex-start}.srow{flex-wrap:wrap}}
.wrap>.keepbar:first-child{margin-top:24px}.keepbar+.toolbar{margin-top:20px}
.acct{position:relative}.acct>summary{display:flex;align-items:center;gap:8px;list-style:none;cursor:pointer;height:36px;padding:0 8px 0 4px;border-radius:8px;font-size:14px;color:var(--ink);white-space:nowrap;max-width:240px}
.acct>summary::-webkit-details-marker{display:none}.acct>summary:hover,.acct[open]>summary{background:var(--soft)}.acct>summary b{font-weight:500;overflow:hidden;text-overflow:ellipsis}.acct.compact>summary>b{display:none}
.top .lft{display:flex;align-items:center;gap:10px;min-width:0}.top .sl{color:var(--line3,#c4c5cc);font-size:18px;font-weight:300}.top .crumb{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:500;color:var(--text2);text-decoration:none;padding:6px 8px;margin-left:-8px;border-radius:7px}.top .crumb:hover{background:var(--soft);color:var(--ink)}.acct>summary svg{width:14px;height:14px;flex:none;color:var(--muted)}
.av{display:grid;place-items:center;flex:none;width:26px;height:26px;border-radius:7px;background:var(--ink);color:var(--on-ink);font-size:12px;font-weight:600}.av.sm{width:20px;height:20px;border-radius:5px;font-size:10.5px;background:var(--soft);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}
.acct .menu{position:absolute;right:0;top:44px;width:272px;padding:6px;border-radius:12px;background:var(--surface);box-shadow:0 0 0 1px var(--line),0 18px 48px -16px var(--shadow);z-index:20}
.menu .mh{padding:8px 10px 6px;font-size:13px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.menu a,.menu button,.menu .ns>summary{display:flex;align-items:center;gap:10px;width:100%;height:36px;padding:0 10px;border:0;border-radius:7px;background:transparent;font:inherit;font-size:14px;color:var(--ink);text-decoration:none;cursor:pointer;text-align:left;list-style:none;white-space:nowrap}
.menu .ns>summary::-webkit-details-marker{display:none}
.menu a:hover,.menu button:hover,.menu .ns>summary:hover{background:var(--soft)}.menu svg{width:16px;height:16px;flex:none;margin:0 2px;color:var(--text2)}
.menu .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}.menu a>svg:last-child:not(:first-child){color:var(--ink)}
.menu .hi,.menu .hi svg{color:var(--link,#2f56e8)}
.menu hr{border:0;border-top:1px solid var(--line);margin:6px 4px}
.menu .ns form{display:flex;gap:6px;padding:4px 4px 6px}.menu .ns input{flex:1;min-width:0;height:32px;padding:0 10px;border:1px solid var(--line);border-radius:7px;background:var(--surface);color:var(--ink);font-size:13.5px;outline:none}.menu .ns input:focus{border-color:var(--ink)}.menu .ns .btn{height:32px}
.sub-h{margin:24px 0 10px;font-size:13px;font-weight:600;color:var(--text2)}
.empty-link{color:var(--muted);font-size:14px;text-decoration:none}.empty-link:hover{color:var(--ink);text-decoration:underline}
.item .more.pub{display:block}.item .more.pub>summary{display:block;width:auto;height:auto;border-radius:0;background:none;color:inherit;list-style:none;cursor:pointer}.item .more.pub>summary:hover{background:none}.item .more.pub .frame,.item .more.pub .info{width:100%}
.pubpop{width:min(340px,calc(100vw - 24px));padding:14px}.pubpop p{margin:0 0 8px;font-size:13px;color:var(--muted)}
.pubpop .pp{font:500 13px/1.55 "Geist Mono",ui-monospace,monospace;color:var(--ink);background:var(--soft);border-radius:8px;padding:10px 12px}
.pubpop .pa{display:flex;align-items:center;justify-content:space-between;margin-top:10px}.pubpop .pa a{width:auto;height:auto;padding:0;font-size:13px;color:var(--muted)}.pubpop .pa a:hover{background:none;color:var(--ink)}.pubpop .pa .btn{width:auto;height:32px;padding:0 14px;color:var(--on-ink);background:var(--ink);justify-content:center}.pubpop .pa .btn:hover{background:var(--ink-hover,#2a2a2e)}
.ahead{margin-top:28px}.aname{margin:0 0 4px}.aname textarea{display:block;border:0;background:transparent;font:inherit;letter-spacing:inherit;line-height:1.12;color:inherit;width:100%;padding:0;outline:none;border-radius:6px;resize:none;overflow:hidden;field-sizing:content}.aname textarea:hover{background:var(--soft)}.aname textarea:focus{background:var(--surface);box-shadow:0 0 0 1px var(--line)}
.abar{display:flex;align-items:center;gap:6px;width:100%}
.links li{min-height:44px}.links .lt{flex:1;min-width:0;border:0;background:transparent;padding:0;text-align:left;cursor:pointer;font-size:14.5px;line-height:1.6;font-weight:500;letter-spacing:.01em;color:var(--ink);overflow-wrap:anywhere}.links .lt .pre{color:var(--muted)}.links .lt.wait,.links .lt.wait .pre{color:var(--muted)}.links .lt:hover{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
.links .ic{flex:none;width:30px;height:30px;display:grid;place-items:center;border:0;border-radius:7px;background:transparent;color:var(--text2);cursor:pointer;padding:0}.links .ic:hover{background:var(--soft);color:var(--ink)}.links .ic.ok{color:var(--ok)}.links .ic svg{width:16px;height:16px}.links .notlive{margin:0}
.pend{display:flex;align-items:center;gap:8px;width:100%;border:0;background:transparent;padding:2px 0;margin-top:2px;cursor:pointer;text-align:left;font:500 13.5px/1.6 "Geist Mono",ui-monospace,monospace;color:var(--muted)}.pend span{flex:1;min-width:0;overflow-wrap:anywhere}.pend .dpill{font-family:Geist,system-ui,sans-serif}.pend:hover span{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
.abar .url{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:baseline;font-size:14.5px;line-height:1.6;font-weight:500;letter-spacing:.01em;overflow-wrap:anywhere}.abar .pre{color:var(--muted)}
.abar input{letter-spacing:inherit;box-sizing:content-box;border:0;border-bottom:1.5px dashed transparent;border-radius:0;outline:none;background:transparent;font:inherit;color:var(--ink);padding:0;margin:0;min-width:2ch}
.abar input:hover{border-bottom-color:var(--line3,#b9b9c0)}.abar input:focus{border-bottom:1.5px solid var(--ink)}
.abar .ic{flex:none;width:30px;height:30px;display:grid;place-items:center;border:0;border-radius:7px;background:transparent;color:var(--text2);cursor:pointer;padding:0}.abar .ic:hover{background:var(--soft);color:var(--ink)}.abar .ic.ok{color:var(--ok)}.abar .ic svg{width:16px;height:16px}
.abar .save{display:none;flex:none;border:0;background:transparent;font:500 13px inherit;font-family:inherit;color:var(--ink);text-decoration:underline;text-underline-offset:3px;cursor:pointer;padding:0 4px}.abar.dirty .save{display:block}
.notlive{margin:18px 0 0;color:var(--warn);font-size:14px}
.apage{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:44px;align-items:start;margin-top:24px}
.apage .stage{border-radius:12px;box-shadow:inset 0 0 0 1px var(--line),0 1px 2px rgba(0,0,0,.03);overflow:hidden;background:var(--surface)}.apage .stage iframe{height:74vh}
.apage .stage.zoom{height:74vh;position:relative}.apage .stage.zoom iframe{position:absolute;top:0;left:0;width:calc(100% / var(--z,1));height:calc(74vh / var(--z,1));transform:scale(var(--z,1));transform-origin:0 0}
.aside{min-width:0}.ah{display:flex;align-items:center;justify-content:space-between;font-size:14px;font-weight:600;margin:28px 0 10px;padding-bottom:10px;border-bottom:1px solid var(--line)}.aside>.ah:first-child{margin-top:0}
.seeall{font-size:13px;font-weight:500;color:var(--muted);text-decoration:none}.seeall:hover{color:var(--ink)}
.acc{display:flex;flex-direction:column;gap:4px}.acc select.in{width:100%}
.acc select.flat{height:30px;width:auto;max-width:100%;align-self:flex-start;border:0;border-bottom:1.5px dashed transparent;border-radius:0;padding:0 22px 0 0;background:transparent url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%238a8a93' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4.5 6.5L8 10l3.5-3.5'/%3E%3C/svg%3E") right 2px center/14px no-repeat;appearance:none;-webkit-appearance:none;text-align:left;font-size:14px;font-weight:500;color:var(--ink);cursor:pointer}
.acc select.flat:hover{border-bottom-color:var(--line3,#b9b9c0)}.acc select.flat:focus{border-bottom:1.5px solid var(--ink)}.acc select.flat:disabled{cursor:default;background-image:none;padding-right:0}
.acch h2{margin:0;font:inherit}.acch .acc{flex-direction:row}.acch select.flat{height:24px;font-weight:500;color:var(--text2);background-position:right 0 center}.acch.solo{border-bottom:0;padding-bottom:0}
.acch+.acc select.flat{margin:2px 0}
.mlist.flush{padding-left:0}.mlist .x{border:0;background:transparent;color:var(--muted);font-size:18px;line-height:1;width:28px;height:28px;border-radius:7px;cursor:pointer;display:grid;place-items:center;text-decoration:none}.mlist .x:hover{background:var(--soft);color:var(--ink)}
.drow{display:flex;align-items:center;gap:10px;min-height:44px;width:100%;border:0;background:transparent;padding:0;font:inherit;color:inherit;text-align:left;cursor:pointer}.drow .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.drow:hover .nm{text-decoration:underline;text-underline-offset:3px}
.dpill{flex:none;font-style:normal;font-size:11.5px;font-weight:500;padding:2px 8px;border-radius:5px;background:var(--soft);color:var(--text2);vertical-align:middle}.dpill.ok{background:var(--ok-bg);color:var(--ok)}.dpill.bad{background:var(--bad-bg);color:var(--bad)}
.modal{width:min(560px,calc(100vw - 24px));max-height:calc(100vh - 48px);border:0;border-radius:12px;padding:20px 22px;background:var(--surface);color:var(--ink);box-shadow:0 30px 80px -20px var(--shadow)}
.modal::backdrop{background:rgba(0,0,0,.25)}.modal .dh{display:flex;align-items:center;justify-content:space-between;gap:12px}.modal .mh{font-size:16px;font-weight:600;overflow-wrap:anywhere;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.modal .x{border:0;background:transparent;font-size:22px;color:var(--muted);width:32px;height:32px;display:grid;place-items:center;border-radius:8px;cursor:pointer;flex:none}.modal .x:hover{background:var(--soft);color:var(--ink)}
.modal .mt{margin:14px 0 12px;font-size:14px;color:var(--text2)}.modal .note{margin:8px 0 0;font-size:13px;color:var(--muted)}.modal .note.bad{color:var(--bad)}
.recs{border:1px solid var(--line);border-radius:8px;overflow:hidden;font-size:13px}
.recs .rh,.recs .rr{display:grid;grid-template-columns:64px minmax(56px,.6fr) 1.4fr;gap:12px;padding:9px 12px;align-items:start}
.recs .rh{background:var(--soft);color:var(--muted);font:500 11.5px "Geist Mono",ui-monospace,monospace}.recs .rr+.rr{border-top:1px solid var(--line)}
.recs code{font:500 12.5px/1.5 "Geist Mono",ui-monospace,monospace;color:var(--ink);overflow-wrap:anywhere;min-width:0}
.recs .cv{display:flex;align-items:flex-start;gap:4px;min-width:0}.recs .cv code{flex:1}.recs .cp{flex:none;width:24px;height:24px;margin-top:-2px;border:0;border-radius:6px;background:transparent;color:var(--muted);display:grid;place-items:center;cursor:pointer;padding:0}.recs .cp:hover{background:var(--soft);color:var(--ink)}.recs .cp svg{width:14px;height:14px}.recs .cp.ok{color:var(--ok)}
@media(max-width:560px){.recs .rh{display:none}.recs .rr{grid-template-columns:1fr;gap:6px;padding:12px}.recs .cv::before{content:attr(data-l);flex:none;width:48px;color:var(--muted);font-size:12px;line-height:19px}}
.modal .mf{display:flex;justify-content:space-between;align-items:center;margin-top:18px}.flatin{height:32px;width:calc(100% + 12px);min-width:0;margin-left:-6px;border:0;border-radius:6px;background:transparent;padding:0 6px;font-size:14.5px;color:var(--ink);outline:none}.flatin:hover:not(:disabled){background:var(--soft)}.flatin:focus,.flatin:focus:hover{background:var(--surface);box-shadow:0 0 0 1px var(--line)}
.sdomw{padding:14px 0 0 14px}.sdomw .lab{display:block;font-size:13px;font-weight:500;color:var(--text2);margin-bottom:2px}.sdom .abar .url{font-size:14.5px;font-weight:400}.sdom .abar input:disabled{color:var(--ink)}.sdom .r{display:flex;align-items:center;gap:10px}.sdom .nm{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.modal .mlink{font-size:13.5px;color:var(--muted)}.modal .mlink:hover{color:var(--ink)}
.vers{list-style:none;margin:0;padding:0}.ver{display:flex;align-items:center;gap:12px;padding:8px 0}
.ver .vt{flex:none;width:40px;height:40px;border-radius:7px;background:var(--soft) center top/cover no-repeat;box-shadow:inset 0 0 0 1px var(--line)}
.ver .vd{flex:1;min-width:0}.ver .vd b{display:flex;align-items:center;gap:6px;font-size:13.5px;font-weight:500}.cur{font-style:normal;font-size:11px;font-weight:500;color:var(--ok);background:var(--ok-bg);padding:1px 7px;border-radius:5px}
.ver.old form{opacity:0;transition:opacity .12s}.ver.old:hover form,.ver.old:focus-within form{opacity:1}@media(hover:none){.ver.old form{opacity:1}}.ver .vd span{display:block;font-size:12.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.adv{margin-top:28px;border-top:1px solid var(--line);padding-top:12px}.adv>summary{cursor:pointer;font-size:14px;font-weight:600;list-style:none;display:flex;justify-content:space-between}.adv>summary::-webkit-details-marker{display:none}.adv>summary::after{content:"+";color:var(--muted);font-weight:400}.adv[open]>summary::after{content:"–"}
.advb{margin-top:16px;font-size:13px;color:var(--muted)}.advb b{display:block;color:var(--ink);font-size:13.5px;font-weight:500;margin-bottom:4px}.advb p{margin:3px 0}.advb .hint{margin:0}.danger{color:var(--bad)!important}
.drawer{position:fixed;inset:0 0 0 auto;margin:0;height:100vh;max-height:none;width:min(380px,100vw);border:0;padding:20px 22px;background:var(--surface);color:var(--ink);box-shadow:-20px 0 60px -20px var(--shadow);overflow:auto}
.drawer::backdrop{background:rgba(0,0,0,.25)}.drawer .dh{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
.drawer .x{border:0;background:transparent;font-size:22px;color:var(--muted);width:32px;height:32px;display:grid;place-items:center;border-radius:8px;cursor:pointer}.drawer .x:hover{background:var(--soft);color:var(--ink)}
.seeall{border:0;background:transparent;padding:0;cursor:pointer;font-family:inherit}
@media(max-width:900px){.apage{grid-template-columns:1fr;gap:28px}.apage .stage iframe{height:60vh}.apage .stage.zoom{height:60vh}.apage .stage.zoom iframe{width:100%;height:60vh;transform:none}}

.apage .stage.pm{position:relative;background:var(--surface);overflow:visible}.pm-body{border-radius:0 0 12px 12px;overflow:hidden}.pm-head{display:flex;align-items:center;gap:18px;min-height:52px;padding:0 16px;border-bottom:1px solid var(--line);overflow:hidden}
.pm-name{flex:none;font-size:14px;white-space:nowrap}.pm-tabs{flex:1;min-width:0;display:flex;align-items:center;gap:4px;overflow-x:auto;scrollbar-width:none;padding:2px 0}.pm-tabs::-webkit-scrollbar{display:none}.pm-tabs.sl{-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 14px);mask-image:linear-gradient(90deg,transparent 0,#000 14px)}.pm.empty .pm-head{display:none}.pm.empty .pm-body{border-radius:12px}
.pm-tabs .pm-add{flex:none;position:sticky;right:0;background:var(--surface);box-shadow:-10px 0 10px -2px var(--surface)}.pm-tab{flex:none}
.pmcol{min-width:0}.pm-bar{display:inline-flex;gap:2px;padding:3px;margin-bottom:12px;border-radius:9px;background:var(--soft)}
.pm-bar button{display:inline-flex;align-items:center;gap:7px;height:32px;padding:0 14px;border:0;border-radius:7px;background:transparent;font:inherit;font-size:13.5px;font-weight:500;color:var(--muted);cursor:pointer}
.pm-bar button svg{width:15px;height:15px}.pm-bar button:hover{color:var(--ink)}.pm-bar button[aria-checked=true]{background:var(--surface);color:var(--ink);box-shadow:0 1px 2px rgba(0,0,0,.08),0 0 0 1px var(--line)}.pm-bar button:disabled{cursor:default}
.pm-tab{display:inline-flex;align-items:center;gap:2px;height:30px;padding:0 12px;border-radius:7px;font-size:13px;font-weight:600;color:var(--muted);cursor:pointer;white-space:nowrap;user-select:none;touch-action:none}
.pm-tab:hover{background:var(--tab-hover);color:var(--ink)}.pm-tab.on{background:var(--tab-on);color:var(--ink)}
.pm-tab.ed{padding:0 4px;gap:4px}.pm-grip{flex:none;width:14px;height:18px;display:grid;place-items:center;color:var(--muted);opacity:0;cursor:grab}.pm-grip svg{width:10px;height:14px}.pm-tab:hover .pm-grip{opacity:.8}@media(hover:none){.pm-grip{opacity:.6}}
.pm-tab.ed .pm-x{margin-right:0}
.pm-x{border:0;background:transparent;color:inherit;opacity:0;width:18px;height:18px;margin-right:-6px;border-radius:99px;font-size:14px;line-height:1;cursor:pointer;display:grid;place-items:center;padding:0}
.pm-tab:hover .pm-x,.pm-tile:hover .pm-x{opacity:.7}.pm-x:hover{opacity:1!important;background:rgba(127,127,127,.18)}@media(hover:none){.pm-x{opacity:.7}}
.pm-add{border:0;background:transparent;width:30px;height:30px;border-radius:99px;font-size:18px;color:var(--muted);cursor:pointer}.pm-add:hover{background:var(--soft);color:var(--ink)}
.pm-frame{height:70vh;position:relative;overflow:hidden}.apage .pm-frame iframe{position:absolute;top:0;left:0;border:0;width:calc(100% / var(--z,1));height:calc(70vh / var(--z,1));transform:scale(var(--z,1));transform-origin:0 0;background:#fff}
.pm.g .pm-head{display:none}.pm.g .pm-body{border-radius:12px}.pm-head{padding:0 10px!important}.pm-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:12px;background:var(--bg)}
.pm-tile{position:relative;background:var(--surface);border-radius:10px;overflow:hidden;box-shadow:0 0 0 1px var(--line);cursor:grab;user-select:none;touch-action:none}
.pm-th{display:flex;align-items:center;justify-content:space-between;gap:8px;height:34px;padding:0 10px 0 12px;font-size:12.5px;font-weight:600;border-bottom:1px solid var(--line)}.pm-th span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pm-tile .pm-x{position:absolute;top:6px;right:6px;margin:0;width:24px;height:24px;background:var(--surface);color:var(--ink);box-shadow:0 0 0 1px var(--line)}
.pm-img{aspect-ratio:16/10;background:var(--soft) center top/100% auto no-repeat}
.pm-tools{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}.pm-tools .pm-bar{margin-bottom:0}.pm-hr{flex:none}.pm-addh{height:30px;padding:0 12px;border:0;border-radius:99px;background:transparent;font:inherit;font-size:13px;font-weight:600;color:var(--muted);cursor:pointer;white-space:nowrap}.pm-addh:hover{background:var(--soft);color:var(--ink)}.pm.g .pm-body{background:var(--bg)}
.pm.sorting,.pm.sorting *{cursor:grabbing!important}.pm .dragging{opacity:.45}
.pm-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;min-height:340px;color:var(--muted);font-size:14px}.pm-empty p{margin:0}
.pm-pick{position:absolute;z-index:5;width:min(320px,calc(100% - 16px));background:var(--surface);border-radius:10px;box-shadow:0 0 0 1px var(--line),0 16px 40px -12px var(--shadow);padding:6px}
.pm-pick input{width:100%;height:34px;border:0;border-bottom:1px solid var(--line);background:transparent;padding:0 8px;font-size:14px;color:var(--ink);outline:none;margin-bottom:4px}
.pm-pick ul{list-style:none;margin:0;padding:0;max-height:280px;overflow:auto}.pm-pick li button{display:flex;align-items:center;gap:10px;width:100%;border:0;background:transparent;padding:6px 8px;border-radius:7px;font-size:13.5px;color:var(--ink);text-align:left;cursor:pointer}
.pm-pick li button:hover,.pm-pick li button:focus{background:var(--soft);outline:none}.pm-pick i{flex:none;width:36px;height:26px;border-radius:4px;background:var(--soft) center top/cover no-repeat;box-shadow:inset 0 0 0 1px var(--line)}.pm-pick span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pm-pick .none{padding:10px 8px;color:var(--muted);font-size:13px}
.pcreate{margin-top:24px}.pcreate .btn{width:100%;justify-content:center}.pcreate .btn:disabled{opacity:.4;cursor:default}
@media(max-width:900px){.pm-frame{height:60vh}.apage .pm-frame iframe{width:100%;height:60vh;transform:none}.pm-grid{grid-template-columns:1fr}}
.nores{display:none;color:var(--muted);font-size:14px;margin:48px 0 0}
.back{display:inline-flex;margin-top:24px;color:var(--muted);font-size:14px;text-decoration:none}.back:hover{color:var(--ink)}
@media(max-width:640px){.acct>summary{max-width:170px}.acct .menu{position:fixed;left:12px;right:12px;top:60px;width:auto}.rail{grid-auto-columns:80%;gap:16px}.arr{display:none}.search{width:100%}.head{gap:16px}.top{padding:0 16px;height:56px}.top .who{display:none}.right{gap:6px}.right .btn.small{padding:7px 12px}.wrap{padding:4px 16px 64px}h1{font-size:30px;margin-top:20px}.lib-label{margin:36px 0 14px}.lib{gap:28px}.item.add .plus{width:38px;height:38px;font-size:20px}}
.tilepick .thumb{aspect-ratio:16/10}.tilepick .n{padding:8px 10px;font-size:13px;font-weight:600}
`;

const COPY_ICON = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 9.5l3-3"/><path d="M7.2 4.8l1.1-1.1a2.5 2.5 0 013.5 3.5l-1.1 1.1"/><path d="M8.8 11.2l-1.1 1.1a2.5 2.5 0 01-3.5-3.5l1.1-1.1"/></svg>`;
const DUP_ICON = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5a1 1 0 00-1-1h-6a1 1 0 00-1 1v6a1 1 0 001 1h.5"/></svg>`;
// Sizes the input just before this script to its text, in whatever font it has.
const SIZE_INPUT = `(function(i){var m=document.createElement("span");m.style.cssText="position:absolute;visibility:hidden;white-space:pre";i.parentNode.appendChild(m);function f(){var c=getComputedStyle(i);m.style.font=c.font;m.style.letterSpacing=c.letterSpacing;m.textContent=i.value||"xx";i.style.width=Math.ceil(m.getBoundingClientRect().width)+"px"}f();i.addEventListener("input",f);document.fonts&&document.fonts.ready.then(f)})(document.currentScript.previousElementSibling)`;
const COPY_JS = `document.addEventListener("click",function(ev){document.querySelectorAll("details.acct[open]").forEach(function(d){if(!d.contains(ev.target))d.removeAttribute("open")})});
document.addEventListener("click",function(ev){var b=ev.target.closest("[data-copy-link]");if(!b)return;ev.preventDefault();navigator.clipboard.writeText(b.getAttribute("data-copy-link")).then(function(){var o=b.innerHTML;b.classList.add("ok");if(b.hasAttribute("data-label")){b.textContent="Copied";setTimeout(function(){b.innerHTML=o;b.classList.remove("ok");var d=b.closest("details");d&&d.removeAttribute("open")},900);return}b.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>';setTimeout(function(){b.innerHTML=o;b.classList.remove("ok")},1500)})});
document.addEventListener("click",function(ev){var b=ev.target.closest("[data-copy]");if(!b)return;navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function(){var o=b.textContent;b.textContent="Copied";setTimeout(function(){b.textContent=o},1400)})});
document.addEventListener("click",function(ev){var b=ev.target.closest(".seg [data-vis]");if(!b)return;var f=b.closest("form");f.querySelector("[name=visibility]").value=b.getAttribute("data-vis");f.submit()});`;

export function shell(ctx: UiContext, opts: { title: string; user?: User; space?: Space & { role?: Role }; spaces?: Array<Space & { role: Role }>; body: string; toast?: string; bare?: boolean; crumb?: boolean }): string {
  const { user, space, spaces } = opts;
  const ic = (d: string) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const CHECK = ic('<path d="M3.5 8.5l3 3 6-7"/>');
  const GEAR = ic('<path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"/><circle cx="10" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/>');
  const PLUS = ic('<path d="M8 3.5v9M3.5 8h9"/>');
  const OUT = ic('<path d="M9.5 3H4.5A1.5 1.5 0 003 4.5v7A1.5 1.5 0 004.5 13h5"/><path d="M11 5.5L13.5 8 11 10.5M13.5 8H7"/>');
  const KEY = ic('<circle cx="5.5" cy="10.5" r="2.5"/><path d="M7.3 8.7L13 3M11 5l1.5 1.5"/>');
  // One menu for the account: who you are, your spaces, settings, and signing out.
  const menu = user && space ? `<details class="acct${opts.crumb ? " compact" : ""}"><summary><span class="av">${e((space.name.trim()[0] ?? "S").toUpperCase())}</span><b>${e(space.name)}</b>${ic('<path d="M4.5 6.5L8 10l3.5-3.5"/>')}</summary><div class="menu">
<div class="mh">${user.email ? e(user.email) : "Unclaimed space"}</div>
${(spaces ?? [space as Space & { role: Role }]).map(s => `<a href="/s?space=${e(s.id)}"><span class="av sm">${e((s.name.trim()[0] ?? "S").toUpperCase())}</span><span class="nm">${e(s.name)}</span>${s.id === space.id ? CHECK : ""}</a>`).join("")}
${(spaces?.length ?? 1) < 5 ? `<details class="ns"><summary>${PLUS}<span class="nm">New space</span></summary><form method="post" action="/s/settings"><input type="hidden" name="do" value="new_space"><input name="name" placeholder="Space name" required aria-label="Space name"><button class="btn small">Create</button></form></details>` : ""}
<hr><a href="/s/settings">${GEAR}<span class="nm">Settings</span></a>
${user.email ? "" : `<a class="hi" href="/claim">${KEY}<span class="nm">Claim your space</span></a>`}
<hr><form method="post" action="/logout"><button type="submit">${OUT}<span class="nm">Sign out</span></button></form></div></details>` : "";
  const right = user ? menu || `<a class="btn small ghost" href="/s/settings">Settings</a>` : `<a class="btn small ghost" href="/login">Sign in</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(opts.title)} · Herkness</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23ffffff'/%3E%3Cpath fill='%230b0b0c' d='M6.0 24.537783853584475V7.462216146415525H9.655549907397443V15.557486465582778L8.034596379245226 14.40790541196137H17.75568485156655L16.134731323414332 15.557486465582778V7.462216146415525H19.79028123081178V24.537783853584475H16.134731323414332V16.346313152968385L17.75568485156655 17.481464736532995H8.034596379245226L9.655549907397443 16.346313152968385V24.537783853584475Z'/%3E%3Cpath fill='%234a87ec' d='M22.084693209356345 24.537783853584475V20.85334858384953H26.0V24.537783853584475Z'/%3E%3C/svg%3E">
<style>${CSS}</style>${THEME_BOOT}</head><body>
<div class="top"><div class="lft"><a class="logo" href="${user ? "/s" : "/"}">Herkness<span>.</span></a>${opts.crumb && space ? `<span class="sl" aria-hidden="true">/</span><a class="crumb" href="/s?space=${e(space.id)}">${e(space.name)}</a>` : ""}</div><div class="right">${right}</div></div>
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
  <p class="hint">Claude → Settings → Plugins → Add → Add custom connector → paste this URL.</p>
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
const SEARCH_ICON = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>`;
const ARROW = (d: "l" | "r") => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${d === "l" ? "M10 3.5L5.5 8l4.5 4.5" : "M6 3.5L10.5 8 6 12.5"}"/></svg>`;
// Live search across the page's items, and the shelf arrows.
const LIB_JS = `(function(){var q=document.getElementById("q");if(q)q.addEventListener("input",function(){var v=q.value.trim().toLowerCase(),any=false;
document.querySelectorAll("[data-shelf]").forEach(function(sh){var n=0;sh.querySelectorAll(".item").forEach(function(it){var t=it.getAttribute("data-q");var show=v?(t!==null&&t.indexOf(v)>-1):true;it.style.display=show?"":"none";if(show&&t!==null)n++});sh.style.display=v&&!n?"none":"";if(n)any=true});
var nr=document.getElementById("nores");if(nr)nr.style.display=v&&!any?"block":"none";upd()});
function upd(){document.querySelectorAll("[data-shelf]").forEach(function(sh){var r=sh.querySelector(".rail");if(!r)return;var a=sh.querySelectorAll(".arr");if(!a.length)return;var over=r.scrollWidth>r.clientWidth+4;a[0].style.display=a[1].style.display=over?"":"none";var al=sh.querySelector(".all");if(al)al.hidden=!over;a[0].disabled=r.scrollLeft<4;a[1].disabled=r.scrollLeft+r.clientWidth>=r.scrollWidth-4})}
document.querySelectorAll("[data-shelf] .rail").forEach(function(r){r.addEventListener("scroll",upd,{passive:true})});
document.addEventListener("click",function(ev){var b=ev.target.closest(".arr");if(!b)return;var r=b.closest("[data-shelf]").querySelector(".rail");r.scrollBy({left:(+b.getAttribute("data-dir"))*r.clientWidth*.8,behavior:"smooth"})});
addEventListener("resize",upd);upd();
document.addEventListener("toggle",function(ev){var d=ev.target;if(!d.matches||!d.matches("details.more")||!d.open)return;document.querySelectorAll("details.more[open]").forEach(function(o){if(o!==d)o.removeAttribute("open")});var p=d.querySelector(".pop");if(d.classList.contains("pub")){var f=d.querySelector(".frame").getBoundingClientRect();p.style.top=(f.bottom+8)+"px";var pw=Math.min(340,innerWidth-24);p.style.left=Math.max(12,Math.min(f.left,innerWidth-pw-12))+"px"}else{var r=d.querySelector("summary").getBoundingClientRect(),h=p.offsetHeight;p.style.top=(r.bottom+6+h>innerHeight-8&&r.top-6-h>8?r.top-6-h:r.bottom+6)+"px";p.style.left=Math.max(8,r.right-p.offsetWidth)+"px"}},true);
document.addEventListener("click",function(ev){document.querySelectorAll("details.more[open]").forEach(function(d){if(!d.contains(ev.target))d.removeAttribute("open")})});
function closeAll(){document.querySelectorAll("details.more[open]").forEach(function(d){d.removeAttribute("open")})}addEventListener("scroll",closeAll,{passive:true});document.querySelectorAll(".rail").forEach(function(r){r.addEventListener("scroll",closeAll,{passive:true})})})();`;

export function spacePage(ctx: UiContext, user: User, space: Space & { role: Role }, spaces: Array<Space & { role: Role }>, toast?: string, view?: string): string {
  const projects = ctx.accounts.projectsIn(space.id);
  const portals = ctx.accounts.portalsIn(space.id);
  const canEdit = ["owner", "admin", "editor"].includes(space.role);
  const LOCK = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3.5" y="7" width="9" height="6.5" rx="1.6"/><path d="M5.5 7V5.2a2.5 2.5 0 015 0V7"/></svg>`;
  // Who can open it, only when it isn't public: public is the default and needs no label.
  const who = (v: string | null) => { const vis = (v ?? "public") as Visibility; return vis === "public" ? "" : `${LOCK}${e(VIS_LABEL[vis])} · `; };
  const copy = (link: string, name: string) => `<button class="cp" type="button" data-copy-link="${e(link)}" aria-label="Copy link to ${e(name)}" title="Copy link">${COPY_ICON}</button>`;
  const DOTS = `<svg viewBox="0 0 16 16" fill="currentColor"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>`;
  // Hover reveals copy-link and ⋯ (View, Copy link, Settings); always shown on touch screens.
  const item = (href: string, name: string, dep: string | null | undefined, status: string, link: string | undefined, q: string, frame?: string) =>
    `<div class="item" data-q="${e(q.toLowerCase())}"><a class="cover" href="${href}" aria-label="${e(name)}"></a>${frame ?? `<div class="frame" ${thumb(dep)}></div>`}
<div class="info"><div class="tx"><div class="t">${e(name)}</div><div class="row"><span>${status}</span></div></div><div class="acts">${link ? copy(link, name) : ""}<details class="more"><summary aria-label="More for ${e(name)}" title="More">${DOTS}</summary><div class="pop">${link ? `<a href="${e(link)}" target="_blank" rel="noopener">View</a><button type="button" data-copy-link="${e(link)}" data-label="Copy link">Copy link</button>` : ""}<a href="${href}">Settings</a></div></details></div></div></div>`;
  const add = (href: string, title: string, text: string) =>
    `<div class="item add"><a class="cover" href="${href}" aria-label="${e(title)}"></a><div class="frame"><span class="plus">+</span></div><div class="info"><div class="tx"><div class="t">${e(title)}</div><div class="row"><span>${e(text)}</span></div></div></div></div>`;
  const cards = projects.map(p => {
    const live = Boolean(p.live_deployment_id);
    const link = ctx.linkFor("project", p);
    const status = live ? `${who(p.visibility)}Updated ${ago(p.last_imported_at)}` : `<b class="held" style="font-weight:500;display:inline-flex;align-items:center;gap:6px">Not live</b> · Updated ${ago(p.last_imported_at)}`;
    return item(`/s/a/${e(p.slug)}`, p.name, p.live_deployment_id ?? ctx.store.listDeployments(p.id)[0]?.id, status, live ? link : undefined, `${p.name} ${p.slug} ${link}`);
  }).join("");
  const portalCards = portals.map(pt => {
    const tiles = JSON.parse(pt.layout_json).tiles as Array<{ project: string }>;
    const fp = tiles[0] ? ctx.store.getProject(tiles[0].project) : undefined;
    const link = ctx.linkFor("portal", pt);
    // The card looks like the portal itself: its tabs over the first artifact, or its grid of tiles.
    const ps = tiles.map(t => ctx.store.getProject(t.project)).filter((x): x is ProjectRow => Boolean(x?.live_deployment_id));
    const grid = JSON.parse(pt.layout_json).style === "grid";
    const frame = `<div class="frame pf">${grid
      ? `<div class="pf-h"><b>${e(pt.name)}</b></div><div class="pf-g">${ps.slice(0, 4).map(x => `<div ${thumb(x.live_deployment_id)}></div>`).join("")}</div>`
      : `<div class="pf-h">${ps.slice(0, 4).map((x, i) => `<i${i ? "" : ` class="on"`}>${e(x.name)}</i>`).join("")}</div><div class="pf-b" ${thumb(ps[0]?.live_deployment_id)}></div>`}</div>`;
    return item(`/s/p/${e(pt.slug)}`, pt.name, fp?.live_deployment_id, `${who(pt.visibility)}${tiles.length} artifact${tiles.length === 1 ? "" : "s"}`, link, `${pt.name} ${pt.slug} ${link}`, frame);
  }).join("");
  const mcp = ctx.connectorUrl.replace(/^https?:\/\//, "");
  const prompt = `Use ${mcp} to publish this artifact and reply with the live link. If not set up yet, read ${mcp.replace(/\/mcp$/, "")}/start.md and walk me through it.`;
  // Publishing happens in the chat where it was built: the tile hands over the prompt, no new page.
  const addArtifact = `<div class="item add"><details class="more pub"><summary aria-label="Publish something"><div class="frame"><span class="plus">+</span></div><div class="info"><div class="tx"><div class="t">Publish something</div><div class="row"><span>Ask your AI to publish it</span></div></div></div></summary><div class="pop pubpop"><p>Paste this into the chat where you built it.</p><div class="pp">${e(prompt)}</div><div class="pa"><a href="/start">Setup guide</a><button type="button" class="btn small" data-copy-link="${e(prompt)}" data-label="Copy">Copy</button></div></div></details></div>`;
  const addPortal = canEdit && projects.length && portals.length ? add("/s/p/new", "New portal", "Stack artifacts into one page with one link.") : "";
  const noPortals = canEdit && projects.length ? `<a class="empty-link" href="/s/p/new">Stack artifacts into one page with one link.</a>` : "Stack artifacts into one page with one link.";
  const search = (ph: string) => `<label class="search">${SEARCH_ICON}<input id="q" type="search" placeholder="${ph}" autocomplete="off" aria-label="${ph}"></label>`;
  const label = (t: string) => `<h2 class="shelf-t">${t}</h2>`;
  const shelf = (t: string, n: number, items: string, all: string, empty: string) => `<section data-shelf>
<div class="shelf-h">${label(t)}${n ? `<div class="shelf-c"><button class="arr" type="button" data-dir="-1" aria-label="Scroll left">${ARROW("l")}</button><button class="arr" type="button" data-dir="1" aria-label="Scroll right">${ARROW("r")}</button><a class="all" href="${all}" hidden>View all</a></div>` : ""}</div>
${items ? `<div class="rail">${items}</div>` : `<p class="empty">${empty}</p>`}</section>`;

  // View all: one type, as a full grid, in place of both rows.
  if (view === "artifacts" || view === "portals") {
    const isA = view === "artifacts";
    const body = `<div class="toolbar">${search(isA ? "Search artifacts" : "Search portals")}</div>
<section data-shelf class="full"><div class="shelf-h">${label(isA ? "Artifacts" : "Portals")}<div class="shelf-c"><a class="all" href="/s">Show less</a></div></div><div class="lib">${isA ? cards + addArtifact : portalCards + addPortal}</div></section><p class="nores" id="nores">Nothing matches that.</p><script>${LIB_JS}</script>`;
    return shell(ctx, { title: isA ? "Artifacts" : "Portals", user, space, spaces, body, toast });
  }

  // On My space itself, the unclaimed-pages banner's button claims them (its "View" would point here).
  const k = keepNotice(ctx.accounts, user);
  const kk = k && k.kind === "pages" ? { ...k, cta: "Claim", href: "/claim" } : k;
  const body = `${kk ? `<div class="keepbar ${kk.kind}">${keepNoticeHtml(kk, c => `<a class="btn small" href="${kk.href}">${e(c)}</a>`)}</div>` : ""}
<div class="toolbar">${search("Search by name or link")}</div>
${shelf("Artifacts", projects.length, cards + addArtifact, "/s?view=artifacts", "")}
${shelf("Portals", portals.length, portalCards + addPortal, "/s?view=portals", noPortals)}
<p class="nores" id="nores">Nothing matches that.</p><script>${LIB_JS}</script>`;
  return shell(ctx, { title: space.name, user, space, spaces, body, toast });
}

// ---------------- Shared pieces ----------------
// ---------------- Artifact ----------------
// "A team" isn't offered yet; it stays listed only for something already set that way.
const visChoices = (current: Visibility): Visibility[] => (["private", "people", "team", "company", "public"] as Visibility[]).filter(v => v !== "team" || current === "team");
const VIS_OPTION: Record<Visibility, string> = { private: "Only me", people: "Specific people", team: "A team", company: "Everyone in the company", public: "Anyone with the link" };

/** Who can open it: one dropdown, and when it's specific people, their list with an add row. */
function accessSection(ctx: UiContext, kind: "project" | "portal", row: ProjectRow | Portal, action: string, canEdit: boolean): string {
  const vis = (row.visibility ?? "public") as Visibility;
  const teams = ctx.accounts.teams(row.space_id!);
  const grants = ctx.accounts.grants(kind, row.id);
  const dis = canEdit ? "" : " disabled";
  // The choice sits on the header row. Only choices that need more (who, which team) open a section below.
  const more = vis === "people" || vis === "team" || vis === "company";
  const below = vis === "team"
    ? (teams.length ? `<form method="post" action="${action}" class="acc"><input type="hidden" name="do" value="visibility"><input type="hidden" name="visibility" value="team"><select class="in flat" name="team" onchange="this.form.submit()" aria-label="Team"${dis}>${teams.map(t => `<option value="${e(t.id)}"${t.id === row.team_id ? " selected" : ""}>${e(t.name)}</option>`).join("")}</select></form>` : `<p class="note">No teams yet. <a href="/s/settings#teams">Create one</a></p>`)
    : vis === "company" ? `<p class="note">Everyone in this space, and anyone with your company email.</p>`
    : vis === "people" ? `<ul class="mlist flush">${grants.map(g => `<li><span class="nm">${e(g)}</span>${canEdit ? `<form method="post" action="${action}"><input type="hidden" name="do" value="revoke"><input type="hidden" name="pattern" value="${e(g)}"><button class="x" aria-label="Remove ${e(g)}" title="Remove">×</button></form>` : ""}</li>`).join("")}
${canEdit ? `<li class="addrow"><form method="post" action="${action}"><input type="hidden" name="do" value="grant"><input class="addin" name="pattern" placeholder="+ Add person" required aria-label="Email or @domain" onfocus="this.placeholder='name@company.com or @company.com'" onblur="if(!this.value)this.placeholder='+ Add person'"><button class="btn small">Add</button></form></li>` : ""}</ul>` : "";
  return `<div class="ah acch${more ? "" : " solo"}"><h2>Who can open it</h2><form method="post" action="${action}" class="acc"><input type="hidden" name="do" value="visibility">
<select class="in flat" name="visibility" onchange="this.form.submit()" aria-label="Who can open it"${dis}>${visChoices(vis).map(v => `<option value="${v}"${v === vis ? " selected" : ""}>${VIS_OPTION[v]}</option>`).join("")}</select></form></div>
${below}
<script>document.querySelectorAll("select.flat").forEach(function(s){var m=document.createElement("span");m.style.cssText="position:absolute;visibility:hidden;white-space:pre;font:"+getComputedStyle(s).font;document.body.appendChild(m);function f(){m.textContent=s.options[s.selectedIndex].text;s.style.width=(m.offsetWidth+24)+"px"}f();s.addEventListener("change",f)})</script>`;
}

// The host a DNS provider asks for: "@" at the root, otherwise the part before the root domain.
const TWO_LEVEL = /\.(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/;
export function dnsHost(name: string): { host: string; apex: string } {
  const parts = name.replace(/\.$/, "").split(".");
  const n = TWO_LEVEL.test(name) ? 3 : 2;
  const apex = parts.slice(-n).join(".");
  return { host: parts.length <= n ? "@" : parts.slice(0, -n).join("."), apex };
}

/** The space's own domain first, then any older domain made for just this artifact or portal. */
function domainList(ctx: UiContext, kind: "project" | "portal", row: ProjectRow | Portal) {
  const own = row.space_id ? ctx.accounts.spaceDomain(row.space_id) : undefined;
  return [...(own ? [own] : []), ...ctx.accounts.domainsFor(kind, row.id)];
}
/** What the address is on a domain: the space's domain keeps each artifact's path. */
const onDomain = (d: { hostname: string; target_kind: string }, row: ProjectRow | Portal) =>
  d.target_kind === "space" && (row as any).space_path ? `${d.hostname}/${(row as any).space_path}` : d.hostname;

/** Custom domains with their setup pop-ups. With `herk` (the herkness.com row), it's the artifact page's Links list:
 *  the page passes the rows for its own addresses; older domains made for just this artifact follow. */
function domainSection(ctx: UiContext, kind: "project" | "portal", row: ProjectRow | Portal, action: string, canEdit: boolean, herk?: string): string {
  const ds = domainList(ctx, kind, row);
  const st = (s: string) => s === "active" ? `<i class="dpill ok">Live</i>` : s === "error" ? `<i class="dpill bad">Not connected</i>` : `<i class="dpill">Setting up</i>`;
  const cp = (v: string) => `<button class="cp" type="button" data-copy-link="${e(v)}" title="Copy" aria-label="Copy">${DUP_ICON}</button>`;
  const dialogs = ds.map((d, i) => {
    const detail = d.detail_json ? JSON.parse(d.detail_json) : {};
    const recs: Array<{ type: string; name: string; value: string }> = detail.records ?? [{ type: "CNAME", name: d.hostname, value: ctx.dnsTarget }];
    const { apex } = dnsHost(d.hostname);
    const rootCname = recs.some(r => r.type === "CNAME" && dnsHost(r.name).host === "@");
    // A domain we couldn't register: there's nothing for the person to add yet, so no records, just what's next.
    // The provider's own wording (often about our plan) stays in the server log, and as a tooltip for admins.
    const body = d.status === "error"
      ? `<p class="mt">We couldn’t connect ${e(d.hostname)} on our side yet, so there’s nothing to add for now.</p><p class="note"${canEdit && detail.message ? ` title="${e(detail.message)}"` : ""}>Check now tries again. If it keeps happening, reach out and we’ll sort it.</p>`
      : d.status === "active"
      ? `<p class="mt">Live at <a href="https://${e(onDomain(d, row))}" target="_blank" rel="noopener">${e(onDomain(d, row))}</a></p>${d.target_kind === "space" ? `<p class="note">Every artifact and portal in this space uses it.</p>` : ""}`
      : `<p class="mt">Add ${recs.length > 1 ? "these records" : "this record"} where you manage ${e(apex)}.</p>
<div class="recs"><div class="rh"><span>Type</span><span>Host</span><span>Value</span></div>${recs.map(r => { const h = dnsHost(r.name).host; return `<div class="rr"><span class="cv" data-l="Type"><code>${e(r.type)}</code></span><span class="cv" data-l="Host"><code>${e(h)}</code>${cp(h)}</span><span class="cv" data-l="Value"><code>${e(r.value)}</code>${cp(r.value)}</span></div>`; }).join("")}</div>
${d.target_kind === "space" ? `<p class="note">Every artifact and portal in this space will use it, like ${e(onDomain(d, row))}</p>` : ""}
${rootCname ? `<p class="note">Some providers call this record ALIAS or ANAME when the host is @.</p>` : ""}

<p class="note">It's usually live within minutes, sometimes a few hours.</p>`;
    return `<dialog class="modal" id="dom-${i}" data-host="${e(d.hostname)}" onclick="if(event.target===this)this.close()"><div class="dh"><b class="mh">${e(d.hostname)} ${st(d.status)}</b><form method="dialog"><button class="x" aria-label="Close">×</button></form></div>
${body}
${canEdit ? `<div class="mf">${d.status === "active" ? "<span></span>" : `<form method="post" action="${action}"><input type="hidden" name="do" value="check_domain"><input type="hidden" name="hostname" value="${e(d.hostname)}"><button class="btn small">Check now</button></form>`}${d.target_kind === "space" ? `<a class="mlink" href="/s/settings#domain">Manage in Settings</a>` : `<form method="post" action="${action}"><input type="hidden" name="do" value="remove_domain"><input type="hidden" name="hostname" value="${e(d.hostname)}"><button class="btn small ghost danger">Remove</button></form>`}</div>` : ""}</dialog>`;
  }).join("");
  const open = (i: number) => `document.getElementById('dom-${i}').showModal()`;
  const linkRow = (d: typeof ds[number], i: number) => `<li class="lrow"><button type="button" class="lt${d.status === "active" ? "" : " wait"}" onclick="${open(i)}" title="${d.status === "active" ? "Domain settings" : "See setup"}">${e(onDomain(d, row))}</button>${d.status === "active" ? `<button type="button" class="ic" data-copy-link="https://${e(onDomain(d, row))}" aria-label="Copy link" title="Copy link">${COPY_ICON}</button>` : st(d.status)}</li>`;
  const add = canEdit && !ds.some(d => d.target_kind === "space") ? `<li class="addrow hadd"><form method="post" action="${action}" onsubmit="return hJoin(this)" onfocusout="hClose(this)"><input type="hidden" name="do" value="add_domain"><input type="hidden" name="hostname">
<button type="button" class="hopen" onclick="hOpen(this.form)">+ Add domain</button>
<div class="hostin" hidden onmousedown="if(event.target===this){event.preventDefault();this.querySelector('.dm').focus()}"><input class="sb" value="reports" aria-label="Subdomain" spellcheck="false" autocomplete="off" oninput="hFit(this)"><span class="hdot">.</span><input class="dm" placeholder="yourcompany.com" aria-label="Domain" spellcheck="false" autocomplete="off" oninput="hSplit(this,false)" onpaste="setTimeout(()=>hSplit(this,true))" onblur="hSplit(this,true)"></div>
<button class="btn small" hidden>Add</button></form><p class="addhint" hidden>You can change \u201creports\u201d too.</p></li>
<script>
function hFit(i){var h=i.form&&i.form.nextElementSibling;if(h&&h.classList.contains('addhint'))h.textContent='You can change \u201c'+(i.value||'reports')+'\u201d too.';var c=hFit.c||(hFit.c=document.createElement('canvas').getContext('2d'));var st=getComputedStyle(i);c.font=st.fontWeight+' '+st.fontSize+' '+st.fontFamily;i.style.width=Math.ceil(c.measureText(i.value||'x').width+(parseFloat(st.letterSpacing)||0)*i.value.length)+'px'}
function hOpen(f){f.querySelector('.hopen').hidden=true;f.querySelector('.hostin').hidden=false;f.nextElementSibling.hidden=false;hFit(f.querySelector('.sb'));f.querySelector('.dm').focus()}
function hClose(f){setTimeout(function(){if(f.contains(document.activeElement)||f.querySelector('.dm').value)return;f.querySelector('.hopen').hidden=false;f.querySelector('.hostin').hidden=true;f.nextElementSibling.hidden=true},0)}
function hParts(v){v=v.trim().toLowerCase().replace('https://','').replace('http://','').split('/')[0].replace(/[.]$/,'');var p=v.split('.'),n=p.length>2&&['co','com','org','net','gov','ac','edu'].indexOf(p[p.length-2])>=0&&p[p.length-1].length==2?3:2;return p.length>n?{sub:p.slice(0,-n).join('.'),root:p.slice(-n).join('.')}:{sub:'',root:v}}
function hSplit(d,move){var f=d.form,sb=f.querySelector('.sb');if(move){var x=hParts(d.value);if(x.sub&&x.sub!=='www'){sb.value=x.sub;d.value=x.root;hFit(sb)}else if(x.sub==='www')d.value=x.root}f.querySelector('.btn').hidden=!d.value.trim()}
function hJoin(f){var d=f.querySelector('.dm'),sb=f.querySelector('.sb');hSplit(d,true);var sub=sb.value.trim().toLowerCase().replace(/^[.]+|[.]+$/g,'');f.hostname.value=(sub?sub+'.':'')+d.value.trim().toLowerCase();return !!d.value.trim()}
</script>` : "";
  const list = herk !== undefined
    ? `<h2 class="ah">Links</h2><ul class="mlist flush links">${herk}${ds.map((d, i) => d.target_kind !== "space" ? linkRow(d, i) : "").join("")}${add}</ul>`
    : `<h2 class="ah">Custom domain</h2><ul class="mlist flush">${ds.map((d, i) => `<li><button type="button" class="drow" onclick="${open(i)}"><span class="nm">${e(d.hostname)}</span>${st(d.status)}</button></li>`).join("")}
${add}</ul>`;
  return `${list}${dialogs}
<script>(function(){var h=new URLSearchParams(location.search).get("domain");if(!h)return;var d=document.querySelector('dialog.modal[data-host="'+h.replace(/"/g,"")+'"]');d&&d.showModal()})()</script>`;
}

/** The rows of a Links list: the space's own domain once it's live (the main, editable one), then the herkness.com
 *  address, which always works; a domain still being set up comes after. Editing the name changes it on every row. */
function addressRows(ctx: UiContext, row: ProjectRow | Portal, space: Space, action: string, canEdit: boolean, link: string, notLive?: string): string {
  // Links: the space's own domain once it's live (the main one), and the herkness.com address, which always works.
  // Both carry the same name after the slash; editing it on the main row changes it on every row.
  const sd = row.space_id ? ctx.accounts.spaceDomain(row.space_id) : undefined;
  const herkHost = ctx.spacesDomain && space.subdomain ? `${space.subdomain}.${ctx.spacesDomain}` : undefined;
  const path = (row as any).space_path as string | null | undefined;
  const copyBtn = (url: string) => `<button type="button" class="ic" data-copy-link="${e(url)}" aria-label="Copy link" title="Copy link">${COPY_ICON}</button>`;
  const shown = (host: string) => `<span class="pre">${e(host)}/</span><span class="pth">${e(path ?? "")}</span>`;
  const mainRow = (host: string) => canEdit && path ? `<li class="lrow"><form method="post" action="${action}" class="abar" oninput="this.classList.add('dirty')"><input type="hidden" name="do" value="path">
<div class="url"><span class="pre">${e(host)}/</span><input name="path" value="${e(path)}" pattern="[A-Za-z0-9-]{2,48}" aria-label="Link name" spellcheck="false"><script>(function(i){var m=document.createElement("span");m.style.cssText="position:absolute;visibility:hidden;white-space:pre";i.parentNode.appendChild(m);function f(){m.style.font=getComputedStyle(i).font;m.style.letterSpacing=getComputedStyle(i).letterSpacing;m.textContent=i.value||"xx";i.style.width=(m.offsetWidth+2)+"px";document.querySelectorAll(".links .pth").forEach(function(x){x.textContent=i.value})}f();i.addEventListener("input",f);document.fonts&&document.fonts.ready.then(f)})(document.currentScript.previousElementSibling)</script></div>
<button class="save">Save</button>${copyBtn(`https://${host}/${path}/`)}</form></li>`
    : `<li class="lrow"><span class="lt">${shown(host)}</span>${copyBtn(`https://${host}/${path}/`)}</li>`;
  return notLive !== undefined ? `<li class="lrow"><p class="notlive">${notLive}</p></li>`
    : !herkHost || !path ? `<li class="lrow"><span class="lt">${e(link.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</span>${copyBtn(link)}</li>`
    : sd?.status === "active" ? mainRow(sd.hostname) + `<li class="lrow"><span class="lt">${shown(herkHost)}</span>${copyBtn(`https://${herkHost}/${path}/`)}</li>`
    : mainRow(herkHost) + (sd ? `<li class="lrow"><button type="button" class="lt wait" onclick="document.getElementById('dom-0').showModal()" title="See setup">${shown(sd.hostname)}</button>${sd.status === "error" ? `<i class="dpill bad">Not connected</i>` : `<i class="dpill">Setting up</i>`}</li>` : "");
}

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

  // Versions, newest first: one row each with a small square preview.
  // Numbered oldest = 1. Shown: anything waiting to be published first, then the current one, then earlier ones.
  const num = new Map([...deps].reverse().map((d, i) => [d.id, i + 1] as const));
  const rank = (d: typeof deps[number]) => d.id === p.live_deployment_id ? 1 : d.status === "retired" ? 2 : 0;
  const ordered = [...deps].sort((a, b) => rank(a) - rank(b) || (b.created_at < a.created_at ? -1 : b.created_at > a.created_at ? 1 : 0));
  const verRow = (d: typeof deps[number]) => {
    const v = d.verify_json ? JSON.parse(d.verify_json) : undefined;
    const isLive = d.id === p.live_deployment_id, earlier = d.status === "retired";
    const state = isLive || earlier ? "" : v?.status === "fail" ? "Didn't pass" : v?.status === "changed" ? "Waiting for you" : "Ready to publish";
    const why = state ? (v?.problems?.[0] ?? v?.changes?.[0] ?? "") : "";
    return `<li class="ver${earlier ? " old" : ""}"><div class="vt" ${thumb(d.id)}></div><div class="vd"><b>Version ${num.get(d.id)}${isLive ? ` <i class="cur">Current</i>` : ""}</b><span title="${e(why)}">${ago(d.created_at)}${state ? ` · ${state}` : ""}${why ? ` · ${e(why)}` : ""}</span></div>
${!isLive && canEdit ? `<form method="post" action="${action}"><input type="hidden" name="do" value="promote"><input type="hidden" name="deployment" value="${e(d.id)}"><button class="btn small ${earlier ? "ghost" : ""}">${earlier ? "Restore" : "Publish"}</button></form>` : ""}</li>`;
  };

  // The address bar: the link name is edited in place; Save appears once you change it.
  const herk = addressRows(ctx, p, space, action, canEdit, link, live ? undefined : `Not live yet.${latestV ? ` ${e(latestV.problems?.[0] ?? latestV.changes?.[0] ?? latestV.summary ?? "")}` : ""}`);

  const body = `<div class="ahead">
${canEdit ? `<form method="post" action="${action}"><input type="hidden" name="do" value="rename"><h1 class="aname"><textarea name="name" rows="1" aria-label="Name" spellcheck="false" onchange="this.form.submit()" onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur()}" oninput="this.style.height='auto';this.style.height=this.scrollHeight+'px'">${e(p.name)}</textarea></h1></form>` : `<h1 class="aname">${e(p.name)}</h1>`}
<p class="sub">Updated ${ago(p.last_imported_at)}${p.upstream_url ? ` · <a href="${e(p.upstream_url)}" target="_blank" rel="noopener">Original</a>` : ""}</p></div>
<div class="apage">
 <div class="stage zoom" id="stage">${showDep ? `<iframe title="${e(p.name)}" sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" src="${e(ctx.previewSrc(showDep.id))}"></iframe>` : ""}</div>
 <script>(function(){var s=document.getElementById("stage");function f(){s.style.setProperty("--z",String(Math.min(1,s.clientWidth/1280)))}f();addEventListener("resize",f)})()</script>
 <aside class="aside">
  ${domainSection(ctx, "project", p, action, ["owner", "admin"].includes(space.role), herk)}
  ${accessSection(ctx, "project", p, action, canEdit)}
  <h2 class="ah">Versions${deps.length > 3 ? `<button type="button" class="seeall" onclick="document.getElementById('versions').showModal()">See all</button>` : ""}</h2>
  <ul class="vers">${ordered.slice(0, 3).map(verRow).join("") || `<li class="note">None yet.</li>`}</ul>
  <details class="adv"><summary>Advanced</summary>
   ${latestV ? `<div class="advb"><b>Check</b><p>${e(latestV.summary)}</p>${[...(latestV.problems ?? []), ...(latestV.changes ?? [])].map((x: string) => `<p>• ${e(x)}</p>`).join("")}${latestV.diff ? `<p><a href="/thumb/${e(latest.id)}.png?diff=1" target="_blank">See differences</a></p>` : ""}</div>` : ""}
   ${analysis ? `<div class="advb"><b>What's inside</b><p>${e(analysis.summary)}</p>${analysis.findings.map((f: any) => `<p>• ${e(f.text)}</p>`).join("")}${analysis.context ? `<p>• Data: ${e(analysis.context)}</p>` : ""}</div>` : ""}
   ${canEdit ? `<div class="advb">${layersForm(ctx, p, action)}</div>
   <form method="post" action="${action}" onsubmit="return confirm('Delete ${e(p.name).replace(/'/g, "")} and its link?')" class="advb"><input type="hidden" name="do" value="delete"><button class="btn small ghost danger">Delete</button></form>` : ""}
  </details>
 </aside>
</div>
${deps.length > 3 ? `<dialog class="drawer" id="versions" onclick="if(event.target===this)this.close()"><div class="dh"><h2 class="ah" style="margin:0;border:0;padding:0">All versions</h2><form method="dialog"><button class="x" aria-label="Close">×</button></form></div><ul class="vers">${ordered.map(verRow).join("")}</ul></dialog>` : ""}
<script>document.querySelectorAll(".aname textarea").forEach(function(t){t.style.height=t.scrollHeight+"px"})</script>`;
  return shell(ctx, { title: p.name, user, space, spaces, body, toast, crumb: true });
}

function layersForm(ctx: UiContext, p: ProjectRow, action: string): string {
  const layers = p.layers_json ? JSON.parse(p.layers_json) : undefined;
  const fonts: string[] = layers?.fonts ?? [];
  const hide: string[] = layers?.hide ?? [];
  return `<form method="post" action="${action}" style="margin-top:12px"><input type="hidden" name="do" value="layers">
<p class="hint" style="margin-top:0">Added around the artifact when it's hosted. Its code is never changed.</p>
<label style="display:flex;gap:8px;font-size:14px;margin:8px 0"><input type="checkbox" name="fonts_auto" ${layers === undefined || fonts.length ? "checked" : ""}> Serve the fonts it asks for${fonts.length ? ` (${e(fonts.join(", "))})` : ""}</label>
<label style="font-size:14px">Hide in the hosted copy (CSS selectors)<textarea name="hide" rows="2" style="width:100%;margin-top:6px;border:1px solid var(--line);border-radius:8px;padding:8px;background:var(--surface);color:var(--ink);font:13px 'Geist Mono',monospace" placeholder=".admin">${e(hide.join("\n"))}</textarea></label>
<button class="btn small" style="margin-top:8px">Save and rebuild</button></form>`;
}

// ---------------- Portal builder ----------------
export function portalPageUi(ctx: UiContext, user: User, space: Space & { role: Role }, spaces: Array<Space & { role: Role }>, portal: Portal | undefined, toast?: string): string {
  const canEdit = ["owner", "admin", "editor"].includes(space.role);
  const projects = ctx.accounts.projectsIn(space.id).filter(p => p.live_deployment_id);
  const layout = portal ? JSON.parse(portal.layout_json) : { style: "tabs", tiles: [] };
  const chosen: string[] = (layout.tiles as Array<{ project: string }>).map(t => t.project).filter(id => projects.some(p => p.id === id));
  const action = portal ? `/s/p/${portal.slug}` : "/s/p/new";
  const link = portal ? ctx.linkFor("portal", portal) : "";
  // What the editor needs for every artifact it can add: name, thumbnail and a preview it may show.
  const data = projects.map(p => ({ id: p.id, name: p.name, thumb: `/thumb/${p.live_deployment_id}.png`, src: ctx.previewSrc(p.live_deployment_id!) }));
  const state = { style: layout.style === "grid" ? "grid" : "tabs", tiles: chosen, edit: canEdit, save: portal ? action : "" };
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
  const title = portal
    ? (canEdit ? `<form method="post" action="${action}"><input type="hidden" name="do" value="rename"><h1 class="aname"><textarea name="name" rows="1" aria-label="Name" spellcheck="false" onchange="this.form.submit()" onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur()}" oninput="this.style.height='auto';this.style.height=this.scrollHeight+'px'">${e(portal.name)}</textarea></h1></form>` : `<h1 class="aname">${e(portal.name)}</h1>`)
    : `<h1 class="aname"><textarea id="pname" rows="1" aria-label="Name" spellcheck="false" placeholder="Untitled portal" onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur()}" oninput="this.style.height='auto';this.style.height=this.scrollHeight+'px'"></textarea></h1>`;
  // Tabs or grid is part of building the portal, so it sits on the preview itself.
  const layoutSec = `<div class="pm-bar" role="radiogroup" aria-label="Layout">${[["tabs", "Tabs", `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1.5" y="2.5" width="13" height="11" rx="2"/><path d="M1.5 6h13M5.5 2.5V6"/></svg>`], ["grid", "Grid", `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1.2"/><rect x="9" y="1.5" width="5.5" height="5.5" rx="1.2"/><rect x="1.5" y="9" width="5.5" height="5.5" rx="1.2"/><rect x="9" y="9" width="5.5" height="5.5" rx="1.2"/></svg>`]].map(([v, l, ic]) => `<button type="button" role="radio" data-style="${v}" aria-checked="${state.style === v}"${canEdit ? "" : " disabled"}>${ic}${l}</button>`).join("")}</div>`;
  const aside = portal
    ? `${domainSection(ctx, "portal", portal, action, ["owner", "admin"].includes(space.role), addressRows(ctx, portal, space, action, canEdit, link))}
  ${accessSection(ctx, "portal", portal, action, canEdit)}
  ${canEdit ? `<details class="adv"><summary>Advanced</summary><div class="advb"><form method="post" action="${action}" onsubmit="return confirm('Delete this portal? The artifacts stay.')"><input type="hidden" name="do" value="delete"><button class="btn small ghost danger">Delete portal</button></form></div></details>` : ""}`
    : `<form method="post" action="/s/p/new" id="pcreate" class="pcreate"><input type="hidden" name="do" value="save"><button class="btn" disabled>Create portal</button></form>`;
  const body = `<div class="ahead">
${title}
<p class="sub">${portal ? `Updated ${ago(portal.updated_at)}` : "Add artifacts, then drag to set their order."}</p></div>
<div class="apage">
 <div class="pmcol"><div class="pm-tools">${layoutSec}<span class="pm-hr" id="pm-hr"></span></div><div class="stage pm${state.style === "grid" ? " g" : ""}" id="pm"><div class="pm-head"><nav class="pm-tabs" id="pm-tabs"></nav></div><div class="pm-body" id="pm-body"></div>
  <div class="pm-pick" id="pm-pick" hidden><input type="text" placeholder="Search your artifacts" aria-label="Search your artifacts" autocomplete="off"><ul></ul></div></div></div>
 <aside class="aside">
  ${aside}
 </aside>
</div>
<script>document.querySelectorAll(".aname textarea").forEach(function(t){t.style.height=t.scrollHeight+"px"})</script>
<script>(function(){
var A=${json(data)},S=${json(state)},byId={};A.forEach(function(a){byId[a.id]=a});S.tiles=S.tiles.filter(function(id){return byId[id]});
var pm=document.getElementById("pm"),tabs=document.getElementById("pm-tabs"),hr=document.getElementById("pm-hr"),body=document.getElementById("pm-body"),pick=document.getElementById("pm-pick"),q=pick.querySelector("input"),list=pick.querySelector("ul");
var active=S.tiles[0]||null,justDragged=false,timer;
function el(t,c,h){var x=document.createElement(t);if(c)x.className=c;if(h!=null)x.textContent=h;return x}
function x(id){var b=el("button","pm-x","×");b.type="button";b.title="Remove";b.setAttribute("aria-label","Remove "+byId[id].name);b.dataset.x="1";b.onclick=function(ev){ev.stopPropagation();S.tiles=S.tiles.filter(function(t){return t!==id});if(active===id)active=S.tiles[0]||null;changed()};return b}
function addBtn(cls,label){var b=el("button",cls,label);b.type="button";b.onclick=function(ev){ev.stopPropagation();openPick(b)};return b}
function render(){
 pm.classList.toggle("g",S.style==="grid");pm.classList.toggle("empty",!S.tiles.length);tabs.innerHTML="";hr.innerHTML="";body.innerHTML="";
 var left=A.filter(function(a){return S.tiles.indexOf(a.id)<0});
 if(S.style==="tabs"){
  S.tiles.forEach(function(id){var t=el("div","pm-tab"+(id===active?" on":"")+(S.edit?" ed":""));t.dataset.id=id;if(S.edit){var g=el("span","pm-grip");g.innerHTML='<svg viewBox="0 0 10 14" fill="currentColor"><circle cx="3" cy="3" r="1.2"/><circle cx="7" cy="3" r="1.2"/><circle cx="3" cy="7" r="1.2"/><circle cx="7" cy="7" r="1.2"/><circle cx="3" cy="11" r="1.2"/><circle cx="7" cy="11" r="1.2"/></svg>';t.appendChild(g)}t.appendChild(el("span",null,byId[id].name));if(S.edit)t.appendChild(x(id));t.onclick=function(){if(justDragged)return;active=id;render()};tabs.appendChild(t)});
  if(S.edit&&left.length&&S.tiles.length)tabs.appendChild(addBtn("pm-add","+"));
  tabs.onscroll=function(){tabs.classList.toggle("sl",tabs.scrollLeft>2)};
  var on=tabs.querySelector(".pm-tab.on");if(on){var tr=tabs.getBoundingClientRect(),or=on.getBoundingClientRect(),ad=tabs.querySelector(".pm-add"),pad=ad?ad.offsetWidth+8:0;if(or.right>tr.right-pad)tabs.scrollLeft+=or.right-tr.right+pad;else if(or.left<tr.left)tabs.scrollLeft-=tr.left-or.left+8}tabs.classList.toggle("sl",tabs.scrollLeft>2);
  if(active&&byId[active]){var f=el("iframe");f.title=byId[active].name;f.setAttribute("sandbox","allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads");f.src=byId[active].src;var z=el("div","pm-frame");z.appendChild(f);body.appendChild(z);zoom()}
 }else{
  var g=el("div","pm-grid");S.tiles.forEach(function(id){var t=el("div","pm-tile");t.dataset.id=id;t.title=byId[id].name;if(S.edit)t.appendChild(x(id));var i=el("div","pm-img");i.style.backgroundImage="url('"+byId[id].thumb+"')";t.appendChild(i);g.appendChild(t)});
  body.appendChild(g);if(S.edit&&left.length&&S.tiles.length)hr.appendChild(addBtn("btn small ghost","+ Add artifact"));
 }
 if(!S.tiles.length){var m=el("div","pm-empty");m.appendChild(el("p",null,A.length?"Add the artifacts this portal shows.":"Publish an artifact first, then add it here."));if(S.edit&&A.length)m.appendChild(addBtn("btn small","+ Add artifact"));body.appendChild(m)}
 var c=document.querySelector("#pcreate button");if(c)c.disabled=!S.tiles.length;
}
function zoom(){var f=body.querySelector(".pm-frame");if(f)f.style.setProperty("--z",String(Math.min(1,f.clientWidth/1280)))}
addEventListener("resize",zoom);
function openPick(anchor){var r=anchor.getBoundingClientRect(),p=pm.getBoundingClientRect();pick.hidden=false;pick.style.left=Math.max(8,Math.min(r.left-p.left,p.width-pick.offsetWidth-8))+"px";pick.style.top=(r.bottom-p.top+6)+"px";q.value="";fill();q.focus()}
function fill(){list.innerHTML="";var s=q.value.trim().toLowerCase(),n=0;A.forEach(function(a){if(S.tiles.indexOf(a.id)>=0||(s&&a.name.toLowerCase().indexOf(s)<0))return;n++;var li=el("li");var b=el("button");b.type="button";var th=el("i");th.style.backgroundImage="url('"+a.thumb+"')";b.appendChild(th);b.appendChild(el("span",null,a.name));b.onclick=function(){S.tiles.push(a.id);active=a.id;pick.hidden=true;changed()};li.appendChild(b);list.appendChild(li)});if(!n)list.appendChild(el("li","none","No matches"))}
q.addEventListener("input",fill);q.addEventListener("keydown",function(ev){if(ev.key==="Escape")pick.hidden=true;if(ev.key==="Enter"){var b=list.querySelector("button");if(b)b.click()}});
document.addEventListener("click",function(ev){if(!pick.hidden&&!pick.contains(ev.target))pick.hidden=true});
// Drag to reorder: hold and move a tab or tile; it swaps into place as you pass others.
var drag=null;
pm.addEventListener("pointerdown",function(ev){if(!S.edit||ev.button)return;var it=ev.target.closest(".pm-tab,.pm-tile");if(!it||ev.target.closest("[data-x]"))return;drag={it:it,x:ev.clientX,y:ev.clientY,on:false}});
addEventListener("pointermove",function(ev){if(!drag)return;if(!drag.on){if(Math.abs(ev.clientX-drag.x)+Math.abs(ev.clientY-drag.y)<6)return;drag.on=true;drag.it.classList.add("dragging");pm.classList.add("sorting")}
 ev.preventDefault();var o=document.elementFromPoint(ev.clientX,ev.clientY);o=o&&o.closest(".pm-tab,.pm-tile");if(!o||o===drag.it||o.parentNode!==drag.it.parentNode)return;
 var k=[].indexOf.call(o.parentNode.children,o),d=[].indexOf.call(o.parentNode.children,drag.it);o.parentNode.insertBefore(drag.it,d>k?o:o.nextSibling)});
addEventListener("pointerup",function(){if(!drag)return;var on=drag.on;drag.it.classList.remove("dragging");pm.classList.remove("sorting");drag=null;if(!on)return;
 justDragged=true;setTimeout(function(){justDragged=false},50);S.tiles=[].map.call(pm.querySelectorAll(".pm-tab,.pm-tile"),function(n){return n.dataset.id});changed()});
document.querySelectorAll(".pm-bar button").forEach(function(b){b.addEventListener("click",function(){if(!S.edit||S.style===b.dataset.style)return;S.style=b.dataset.style;document.querySelectorAll(".pm-bar button").forEach(function(o){o.setAttribute("aria-checked",o===b)});changed()})});
function fields(f){f.append("style",S.style);S.tiles.forEach(function(id){f.append("tile",id)});return f}
function changed(){render();if(!S.save)return;clearTimeout(timer);timer=setTimeout(function(){fetch(S.save,{method:"POST",body:fields(new URLSearchParams([["do","save"]])),headers:{"content-type":"application/x-www-form-urlencoded"},credentials:"same-origin",redirect:"manual"})},250)}
var cf=document.getElementById("pcreate");if(cf)cf.addEventListener("submit",function(){var n=document.getElementById("pname");[["name",n?n.value:""],["style",S.style]].concat(S.tiles.map(function(id){return["tile",id]})).forEach(function(p){var i=document.createElement("input");i.type="hidden";i.name=p[0];i.value=p[1];cf.appendChild(i)})});
render();
})()</script>`;
  return shell(ctx, { title: portal?.name ?? "New portal", user, space, spaces, body, toast, crumb: true });
}

// ---------------- Settings ----------------
export function settingsPage(ctx: UiContext, user: User, space: Space & { role: Role }, spaces: Array<Space & { role: Role }>, toast?: string, theme: ThemeChoice = "system"): string {
  const admin = space.role === "owner" || space.role === "admin";
  const members = ctx.accounts.members(space.id);
  const teams = ctx.accounts.teams(space.id);
  const domains = ctx.accounts.domainsInSpace(space.id);
  const dis = admin ? "" : " disabled";
  const row = (title: string, desc: string, right: string) => `<div class="srow"><div class="l"><b>${title}</b>${desc ? `<p>${desc}</p>` : ""}</div><div class="r">${right}</div></div>`;
  const roleSelect = (m: { user_id: string; role: Role }) => `<form method="post" action="/s/settings"><input type="hidden" name="do" value="role"><input type="hidden" name="user" value="${e(m.user_id)}"><select class="in flat" name="role" onchange="this.form.submit()" aria-label="Role">${(["owner", "admin", "editor", "viewer"] as Role[]).map(r => `<option value="${r}"${r === m.role ? " selected" : ""}>${r[0].toUpperCase() + r.slice(1)}</option>`).join("")}<option value="remove">Remove</option></select></form>`;
  const spaceSec = `<h2 class="sh">Space</h2>
<form method="post" action="/s/settings" class="sform"><input type="hidden" name="do" value="space">
<div class="grid2"><label class="fld"><span>Name</span><input class="flatin" name="name" value="${e(space.name)}" aria-label="Space name" required spellcheck="false" onchange="this.form.submit()" onkeydown="if(event.key==='Escape'){this.value=this.defaultValue;this.blur()}"${dis}></label></div></form>
<div class="sdomw" id="domain"><span class="lab">Domains</span><ul class="mlist flush sdom">${ctx.spacesDomain ? `<li><form method="post" action="/s/settings" class="abar" oninput="this.classList.add('dirty')"><input type="hidden" name="do" value="space"><div class="url"><input name="subdomain" value="${e(space.subdomain ?? "")}" aria-label="Space address" spellcheck="false" pattern="[a-z0-9-]{2,40}"${dis}><script>${SIZE_INPUT}</script><span class="pre">.${e(ctx.spacesDomain)}</span></div>${admin ? `<button class="save">Save</button>` : ""}</form></li>` : ""}${domains.map(d => `<li><span class="nm">${e(d.hostname)}</span><span class="r">${d.status === "active" ? `<i class="dpill ok">Live</i>` : d.status === "error" ? `<i class="dpill bad">Not connected</i>` : `<i class="dpill">Setting up</i>`}${admin ? `<form method="post" action="/s/settings" onsubmit="return confirm('Remove ${e(d.hostname)}? Links go back to ${e(space.subdomain ?? "your space")}.${e(ctx.spacesDomain ?? "")} and keep working.')"><input type="hidden" name="do" value="remove_domain"><input type="hidden" name="hostname" value="${e(d.hostname)}"><button class="btn small ghost">Remove</button></form>` : ""}</span></li>`).join("")}</ul>${domains.length ? "" : `<p class="note">Add your own domain from any artifact's Links.</p>`}</div>`;
  // The last row of a list adds to it: it reads "+ Add …" until you type, then its controls appear.
  const addRow = (action: string, name: string, type: string, label: string, ph: string, extra: string, btn: string) =>
    `<li class="addrow"><form method="post" action="/s/settings"><input type="hidden" name="do" value="${action}"><input class="addin" name="${name}" type="${type}" placeholder="${label}" required aria-label="${ph}" onfocus="this.placeholder='${ph}'" onblur="if(!this.value)this.placeholder='${label}'">${extra}<button class="btn small">${btn}</button></form></li>`;
  const peopleSec = `<h2 class="sh">People</h2>
<ul class="mlist">${members.map(m => `<li><span class="nm">${e(m.email ?? "Unclaimed account")}${m.user_id === user.id ? ` <em class="you">You</em>` : ""}</span>${admin && m.user_id !== user.id ? roleSelect(m) : `<span class="role">${e(m.role[0].toUpperCase() + m.role.slice(1))}</span>`}</li>`).join("")}
${admin ? addRow("invite", "email", "email", "+ Add person", "Email address", `<select class="in flat" name="role" aria-label="Role"><option value="viewer">Viewer</option><option value="editor">Editor</option><option value="admin">Admin</option></select>`, "Invite") : ""}</ul>`;
  const teamsSec = `<h2 class="sh">Teams</h2>
<ul class="mlist">${teams.map(t => `<li class="col"><details><summary><span class="nm">${e(t.name)}</span><span class="role">${t.members} member${t.members === 1 ? "" : "s"}</span></summary>
${admin ? `<form method="post" action="/s/settings" class="checks"><input type="hidden" name="do" value="team_members"><input type="hidden" name="team" value="${e(t.id)}">${members.map(m => `<label><input type="checkbox" name="member" value="${e(m.user_id)}" ${ctx.accounts.teamMemberIds(t.id).includes(m.user_id) ? "checked" : ""}> ${e(m.email ?? "Unclaimed")}</label>`).join("")}<div><button class="btn small">Save</button></div></form>` : ""}</details></li>`).join("")}
${admin ? addRow("team", "name", "text", "+ Add team", "Team name", "", "Create") : ""}</ul>`;
  const appearanceSec = `<h2 class="sh">Appearance</h2>
${row("Theme", "", `<form method="post" action="/s/settings"><input type="hidden" name="do" value="theme"><select class="in" name="theme" onchange="this.form.submit()" aria-label="Theme">${(["system", "light", "dark"] as const).map(t => `<option value="${t}"${theme === t ? " selected" : ""}>${t === "system" ? "Match device" : t === "light" ? "Light" : "Dark"}</option>`).join("")}</select></form>`)}`;
  const body = `<div class="settings"><h1>Settings</h1>
${spaceSec}${peopleSec}${teamsSec}${appearanceSec}</div>`;
  return shell(ctx, { title: "Settings", user, space, spaces, body, toast, crumb: true });
}
