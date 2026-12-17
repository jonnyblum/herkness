// The public homepage. White and silver, generous space, one accent.
// The picture: four places people build (smaller, real-looking windows) flowing into one
// branded portal on the customer's own domain, inside a real-looking browser.

import { escapeHtml as e } from "./auth.ts";
import { keepNoticeHtml, type KeepNotice } from "./ui.ts";
import { existsSync, readFileSync } from "node:fs";

// Real brand icons where we have the official file (static/brands/README.md); a neutral mark otherwise.
const BRAND_DIR = new URL("../static/brands/", import.meta.url);
function brandIcon(id: string, fallback: string): string {
  const f = new URL(`${id}.svg`, BRAND_DIR);
  if (existsSync(f)) {
    const svg = readFileSync(f, "utf8").replace(/<title>[\s\S]*?<\/title>/, "").replace(/<svg /, '<svg class="bi" aria-hidden="true" ');
    if (/^<svg[\s>]/.test(svg.trim()) && !/<script|on\w+=/i.test(svg)) return svg;
  }
  const png = new URL(`${id}.png`, BRAND_DIR);
  if (existsSync(png)) return `<img class="bi" alt="" src="data:image/png;base64,${readFileSync(png).toString("base64")}">`;
  return `<b style="background:${fallback}"></b>`;
}

const face = (family: string, id: string, file: string) =>
  `@font-face{font-family:"${family}";font-style:normal;font-weight:100 900;font-display:swap;src:url(/static/fonts/${id}/${file}) format("woff2")}`;

const CSS = `
${face("Geist", "geist", "geist-latin-wght-normal.woff2")}
${face("Geist Mono", "geist-mono", "geist-mono-latin-wght-normal.woff2")}
:root{--ink:#0b0b0c;--ink2:#3a3a3f;--muted:#86868b;--line:#e8e8ed;--line2:#d9d9de;--silver:#f3f3f5;--page:#fafafa;--silver2:#ececf0;--white:#fff;--accent:#3b5bfd;--accent-soft:#eef1ff}
*{box-sizing:border-box}html{-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
body{margin:0;background:var(--page);color:var(--ink);font:16px/1.55 Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
a{color:inherit;text-decoration:none}.mono{font-family:"Geist Mono",ui-monospace,monospace}
.wrap{max-width:1200px;margin:0 auto;padding:0 32px}

nav{position:sticky;top:0;z-index:10;background:rgba(250,250,250,.82);backdrop-filter:saturate(180%) blur(16px);border-bottom:1px solid transparent}
nav.scrolled{border-bottom-color:var(--line)}
nav .wrap{display:flex;align-items:center;justify-content:space-between;height:64px}
.logo{font-weight:700;font-size:20px;letter-spacing:-.055em;line-height:1;color:var(--ink)}
.logo span{color:#4a87ec;margin-left:.04em}
.navlinks{display:flex;align-items:center;gap:28px;font-size:14px;color:var(--ink2)}
.navlinks a:hover{color:var(--ink)}.navlinks a.btn.dark,.navlinks a.btn.dark:hover{color:#fff}
.btn{display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 16px;border-radius:10px;font:500 14px Geist,sans-serif;border:0;cursor:pointer;transition:background .15s,box-shadow .15s}
.btn.dark{background:var(--ink);color:#fff}.btn.dark:hover{background:#2a2a2e}
.btn.light{background:var(--white);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line2)}.btn.light:hover{box-shadow:inset 0 0 0 1px #b9b9c0}

.hero{padding:26px 0 56px;text-align:center}
.chip{display:inline-flex;align-items:center;gap:8px;height:30px;padding:0 12px;border-radius:99px;background:var(--silver);color:var(--ink2);font-size:13px}
.chip b{width:6px;height:6px;border-radius:50%;background:var(--accent)}
h1{font-weight:600;font-size:clamp(46px,7.4vw,92px);line-height:1.02;letter-spacing:-.05em;margin:24px auto 0}
.sub{font-size:19px;color:var(--ink2);margin:22px auto 0;max-width:34em}.sub .nw{white-space:nowrap}
.prompt{max-width:700px;margin:40px auto 0;text-align:left;background:var(--white);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.prompt .bar{display:flex;align-items:center;justify-content:space-between;padding:8px 8px 8px 18px;border-bottom:1px solid var(--line);background:#f8f8fa}
.prompt .bar span{font-size:13px;color:var(--muted)}
.prompt pre{margin:0;padding:18px;white-space:pre-wrap;font:13.5px/1.7 "Geist Mono",monospace;color:var(--ink2)}
.prompt pre em{font-style:normal;color:var(--accent)}
.fine{margin:18px auto 0;font-size:13px;color:var(--muted)}
.fl{white-space:nowrap;font-size:clamp(10px,2.95vw,13px)}
.addr-pill{display:inline-flex;align-items:center;gap:2px;margin:8px auto 0;height:30px;padding:0 4px 0 10px;border:1px solid var(--line);border-radius:8px;background:transparent;vertical-align:middle}
.addr-pill code{display:flex;align-items:center;padding:0;font:12.5px "Geist Mono",monospace;color:var(--ink2);background:none!important;border-radius:0!important}
.addr-pill button{display:grid;place-items:center;width:26px;height:24px;border:0;border-radius:6px;background:transparent;color:var(--muted);cursor:pointer;padding:0;text-decoration:none}
.addr-pill button:hover{color:var(--ink);background:rgba(0,0,0,.04)}.addr-pill button.ok{color:#16a34a}
.addr-pill svg{width:14px;height:14px;display:block}.fine code{font-family:"Geist Mono",monospace;font-size:12.5px;color:var(--ink2);background:var(--silver);padding:3px 8px;border-radius:6px}
.fine button{font:inherit;background:none;border:0;padding:0;color:var(--ink2);text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px;cursor:pointer}

/* ---------- the picture ---------- */
.col{position:relative;z-index:2;min-width:0}
.coltitle{display:flex;align-items:center;gap:8px;margin:0 0 18px;font:500 12px "Geist Mono",monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.coltitle::before{content:"";width:6px;height:6px;border-radius:2px;background:var(--line2)}
.coltitle:nth-child(2)::before{background:var(--accent)}
.coltitle{margin:0 0 -4px}
.stage{padding:48px 56px;border-radius:20px;background:var(--white);border:1px solid var(--line)}
.flow{position:relative;display:grid;grid-template-columns:280px minmax(0,1fr);gap:22px 88px;align-items:center}
.sources{display:flex;flex-direction:column;gap:14px;position:relative;z-index:2}
.sources .win:nth-child(1){margin-right:34px}.sources .win:nth-child(2){margin-left:22px}.sources .win:nth-child(3){margin-right:12px}.sources .win:nth-child(4){margin-left:40px}
.win{background:var(--white);border:1px solid var(--line);border-radius:10px;overflow:hidden;box-shadow:0 1px 2px rgba(16,24,40,.05),0 20px 40px -18px rgba(16,24,40,.32);animation:float 7s ease-in-out infinite}
.sources .win:nth-child(2){animation-delay:-1.8s}.sources .win:nth-child(3){animation-delay:-3.6s}.sources .win:nth-child(4){animation-delay:-5.2s}
@keyframes float{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
.win .tb{display:flex;align-items:center;gap:6px;height:26px;padding:0 9px;border-bottom:1px solid var(--line);background:#fbfbfc}
.win .tb i{width:7px;height:7px;border-radius:50%;background:var(--line2)}
.win .tb span{margin-left:4px;font-size:10.5px;font-weight:500;color:var(--ink2);display:flex;align-items:center;gap:5px}
.win .tb span b{width:8px;height:8px;border-radius:2px;display:block}
.win .tb .bi{width:12px;height:12px;display:block}
.win .body{padding:10px;height:96px;display:flex;flex-direction:column;gap:6px;font-size:9.5px;color:var(--ink2)}
.bubble{align-self:flex-end;background:var(--silver);border-radius:8px 8px 2px 8px;padding:5px 7px;max-width:85%}
.card{border:1px solid var(--line);border-radius:6px;padding:6px;flex:1;display:flex;flex-direction:column;gap:4px}
.mini-bars{display:flex;align-items:flex-end;gap:3px;flex:1}.mini-bars i{flex:1;border-radius:2px 2px 0 0;background:#d4d4da}.mini-bars i.a{background:var(--ink)}
.rowline{height:6px;border-radius:3px;background:var(--silver2)}.rowline.s{width:60%}.rowline.xs{width:35%}
.tbl{display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:3px 6px;font-size:8.5px}.tbl b{font-weight:500;color:var(--muted)}
.lov{display:grid;grid-template-columns:1fr 1fr;gap:5px;flex:1}.lov div{border-radius:5px;background:var(--silver)}.lov div:first-child{grid-column:span 2;background:linear-gradient(135deg,#eef1ff,#f6efff)}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}.tiles div{border:1px solid var(--line);border-radius:4px;padding:4px}.tiles div b{display:block;font-size:10px;color:var(--ink)}
.spark{height:28px;width:100%}

.wires{position:absolute;inset:0;z-index:1;pointer-events:none;overflow:visible}
.wires path{fill:none;stroke:#c9c9d0;stroke-width:1.25}
.wires circle{fill:var(--accent)}
.fan,.fan-tip{display:none}
.keep{display:flex;align-items:center;justify-content:center;gap:12px;padding:8px 16px;white-space:nowrap;background:#eaf2fe;color:#1d3f7a;font-size:13.5px;text-align:center}.keep span{overflow:hidden;text-overflow:ellipsis}.keep .sm,.keep .smb{display:none}.keep a.il{display:inline;height:auto;padding:0;background:none;color:inherit;font-weight:600;font-size:inherit;text-decoration:underline;text-underline-offset:3px;border-radius:0}.keep a{flex:none;display:inline-flex;align-items:center;height:28px;padding:0 12px;border-radius:7px;background:#1d3f7a;color:#fff;font-weight:500;font-size:13px}
#how{scroll-margin-top:84px}

.browser{position:relative;z-index:2;background:var(--white);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.chrome{background:#f1f1f4;border-bottom:1px solid var(--line)}
.tabs{display:flex;align-items:flex-end;gap:6px;height:38px;padding:0 12px}
.lights{display:flex;gap:7px;margin-right:12px;align-self:center}.lights i{width:11px;height:11px;border-radius:50%;display:block}
.lights i:nth-child(1){background:#ff5f57}.lights i:nth-child(2){background:#febc2e}.lights i:nth-child(3){background:#28c840}
.tab{display:flex;align-items:center;gap:8px;height:30px;padding:0 14px;border-radius:9px 9px 0 0;font-size:12px;color:var(--ink2)}
.tab.on{background:var(--white);box-shadow:0 -1px 0 var(--line) inset}
.tab .fav{width:12px;height:12px;border-radius:3px;background:#0f3d3a}
.addr{display:flex;align-items:center;gap:10px;height:42px;padding:0 12px;background:var(--white);border-top:1px solid var(--line)}
.addr .nav3{display:flex;gap:12px;color:#a1a1a8}
.url{flex:1;display:flex;align-items:center;gap:7px;height:28px;padding:0 12px;border-radius:8px;background:var(--silver);font-size:12.5px;color:var(--ink2)}
.url b{font-weight:500;color:var(--ink)}
.avatar{width:24px;height:24px;border-radius:50%;background:linear-gradient(135deg,#c7d0ff,#3b5bfd)}

.portal{display:block;min-height:420px}
.pbar{display:flex;align-items:center;gap:20px;height:46px;padding:0 16px 0 20px;background:var(--white);border-bottom:1px solid var(--line)}
.plogo{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px;letter-spacing:-.02em;color:var(--ink);flex:none}.plogo i{width:20px;height:20px;border-radius:6px;background:#0f3d3a;color:#fff;display:grid;place-items:center;font-style:normal;font-size:11px;font-weight:700}
.ptabs{display:flex;gap:16px;font-size:12px;min-width:0;overflow:hidden;align-self:stretch}.ptabs a{display:flex;align-items:center;color:var(--muted);white-space:nowrap;border-bottom:2px solid transparent;margin-bottom:-1px}.ptabs a.on{color:var(--ink);font-weight:500;border-bottom-color:#0f766e}
.pwho{margin-left:auto;display:flex;align-items:center;flex:none}.pwho i{width:24px;height:24px;border-radius:50%;background:var(--silver);color:var(--ink2);display:grid;place-items:center;font-style:normal;font-size:10px;font-weight:600}
.side{border-right:1px solid var(--line);padding:16px 12px;background:#fcfcfd}
.brand{display:flex;align-items:center;gap:8px;font-weight:600;font-size:14px;letter-spacing:-.02em;padding:2px 8px 14px}
.brand i{width:18px;height:18px;border-radius:5px;background:var(--ink);display:grid;place-items:center;color:#fff;font-style:normal;font-size:11px}
.side a{display:flex;align-items:center;gap:8px;padding:7px 8px;border-radius:7px;font-size:12px;color:var(--ink2)}
.side a span{width:6px;height:6px;border-radius:2px}
.side a i{width:6px;height:6px;border-radius:2px;background:var(--line2);display:block;flex:none}.side a.on i{background:var(--accent)}
.side a.on{background:var(--white);box-shadow:inset 0 0 0 1px var(--line);color:var(--ink);font-weight:500}
.side small{display:block;padding:14px 8px 6px;font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:#a1a1a8}
.main{padding:20px 22px;min-width:0}
.mhead{display:flex;justify-content:space-between;align-items:flex-end}
.mhead h4{margin:0;font-size:17px;font-weight:600;letter-spacing:-.02em}.mhead p{margin:2px 0 0;font-size:11.5px;color:var(--muted)}
.live{display:inline-flex;align-items:center;gap:6px;font-size:11px;color:var(--ink2);background:var(--silver);border-radius:99px;padding:4px 10px}
.live i{width:6px;height:6px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 3px rgba(34,197,94,.15)}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:16px}
.kpis div{border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.kpis small{display:block;font-size:10.5px;color:var(--muted)}.kpis b{font-size:17px;white-space:nowrap;font-weight:600;letter-spacing:-.02em}
.kpis em{font-style:normal;font-size:10.5px;color:#a1a1a8;margin-left:4px}
.chart .bars{display:block;width:100%;height:150px;margin-top:8px}.chart{margin-top:12px;border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.chart .lg{display:flex;gap:14px;font-size:10.5px;color:var(--muted)}.chart .lg span{display:flex;align-items:center;gap:5px}.chart .lg i{width:8px;height:8px;border-radius:2px;display:block}

/* ---------- pitch ---------- */
.pitch{text-align:center;padding:96px 0 0}
.pitch h2{font-weight:600;font-size:clamp(28px,3.4vw,42px);letter-spacing:-.045em;line-height:1.06;margin:0}
.pitch h2 span{color:#a1a1a8}.pitch h2 b{font-weight:inherit}.pitch h2 .nw{white-space:nowrap}.mb{display:none}
.pitch p{font-size:17px;color:var(--ink2);margin:18px auto 0;max-width:34em}
.feats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin:48px 0 0}
.feat{background:var(--white);border:1px solid var(--line);border-radius:14px;padding:18px 20px 20px}
.feat b{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:600;letter-spacing:-.01em}
.feat b::before{content:"";width:6px;height:6px;border-radius:2px;background:var(--accent)}
.feat p{margin:6px 0 0;font-size:14px;line-height:1.5;color:var(--ink2);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.end{text-align:center;padding:96px 0 104px}
.end h3{font-weight:600;font-size:clamp(30px,3.6vw,46px);letter-spacing:-.045em;line-height:1.05;margin:0}
.end h3 span{color:#a1a1a8}
.end .btns{display:flex;gap:10px;justify-content:center;margin-top:28px}
footer{border-top:1px solid var(--line)}footer .legal a{color:var(--muted)}footer .legal a:hover{color:var(--ink)}footer .wrap{display:flex;justify-content:space-between;align-items:center;height:72px;font-size:13px;color:var(--muted)}

@media (prefers-reduced-motion:reduce){.wires circle{display:none}.win{animation:none}}
@media (max-width:1060px){.flow{grid-template-columns:1fr;gap:28px}.coltitle{display:none}.wires{display:none}.sources{display:grid;grid-template-columns:repeat(4,1fr)}.sources .win{margin:0!important}.stage{padding:28px}.feats{grid-template-columns:1fr 1fr}}
@media (max-width:820px){.kpis em{display:none}.portal{grid-template-columns:1fr}.side{display:none}.kpis{grid-template-columns:repeat(3,minmax(0,1fr))}.kpis div:nth-child(3){display:none}.chart .bars{height:128px}.portal{min-height:0}}
@media (max-width:1180px){.feats{grid-template-columns:1fr 1fr}}
@media (max-width:760px){.prompt .nl{display:none}}
@media (max-width:820px){.flow{gap:0}.sources{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}.sources .win{border-radius:9px}.sources .win .body{display:none}.sources .win .tb{border:0;height:32px;justify-content:center;padding:0 6px;background:var(--white)}.sources .win .tb i{display:none}.sources .win .tb span{margin:0;font-size:11px}.fan{display:block;width:100%;height:44px;margin:4px 0 0}.fan path{fill:none;stroke:var(--line2);stroke-width:1.3;vector-effect:non-scaling-stroke}.fan-tip{display:block;width:12px;height:8px;margin:-2px auto 10px}.fan-tip path{fill:none;stroke:var(--line2);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}}
@media (max-width:560px){.ptabs a:nth-child(n+2){display:none}.upd{display:none}.pbar{gap:14px;padding:0 12px}}
@media (max-width:400px){.sources .win .tb span{font-size:10px;gap:4px}.sources{gap:6px}}
@media (max-width:560px){.wrap{padding:0 16px}footer .wrap{flex-direction:column;justify-content:center;gap:4px;height:auto;padding:22px 16px}nav .wrap{height:54px}.logo{font-size:19px}.navlinks{gap:16px;font-size:13px}.navlinks .btn{display:none}.navlinks a.btn.space{display:inline;height:auto;padding:0;background:none;color:var(--ink2);font:inherit;border-radius:0}.navlinks a.hide{display:none}.hero{padding:28px 0 36px}.chip{display:none}h1{font-size:40px;line-height:1.04;letter-spacing:-.04em;margin:0}.sub{font-size:clamp(14px,4.1vw,16px);line-height:1.5;margin:14px auto 0;max-width:none}.prompt{margin:26px 10px 0;border-radius:12px;box-shadow:none}.prompt .bar{padding:6px 6px 6px 12px}.prompt .bar span{font-size:12px}.prompt .bar .btn{height:28px;padding:0 12px;font-size:12.5px;border-radius:7px}.keep .lg{display:none}.keep .sm{display:inline}.keep .smb{display:inline-flex}.keep{font-size:clamp(11.5px,3.3vw,13px);gap:10px;justify-content:space-between;padding:7px 10px 7px 14px}.keep a{height:26px;padding:0 10px;font-size:12.5px}.prompt pre{padding:11px 12px;font:12.5px/1.5 Geist,-apple-system,sans-serif;color:var(--ink2)}.fine{font-size:12px;margin-top:14px}.fine .drop{display:none}.feats{grid-template-columns:1fr;gap:10px;margin-top:32px}.feat{padding:14px 16px 16px}.feat p{font-size:clamp(12.5px,3.6vw,14px)}.pitch{padding-top:64px}.pitch h2{font-size:clamp(19px,6.2vw,26px);line-height:1.15}.mb{display:inline}.pitch p{font-size:15px}.end{padding:64px 0 72px}.end h3{font-size:30px}.stage{padding:14px;border-radius:16px}.addr .nav3{display:none}}
`;

const LOCK = `<svg width="10" height="11" viewBox="0 0 10 11" fill="none"><rect x=".75" y="4.75" width="8.5" height="5.5" rx="1.5" stroke="#86868b" stroke-width="1.2"/><path d="M2.75 4.75V3.5a2.25 2.25 0 014.5 0v1.25" stroke="#86868b" stroke-width="1.2"/></svg>`;
const ARROWS = `<span class="nav3"><svg width="14" height="14" viewBox="0 0 14 14"><path d="M8.5 3L4.5 7l4 4" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg><svg width="14" height="14" viewBox="0 0 14 14"><path d="M5.5 3l4 4-4 4" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg><svg width="14" height="14" viewBox="0 0 14 14"><path d="M11 7a4 4 0 11-1.2-2.85M11 2.5V5H8.5" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg></span>`;

function sourceWindows(): string {
  const bars = (hs: number[], hi: number) => `<div class="mini-bars">${hs.map((h, i) => `<i style="height:${h}%"${i === hi ? ' class="a"' : ""}></i>`).join("")}</div>`;
  return `
<div class="win" data-src="0"><div class="tb"><i></i><i></i><i></i><span>${brandIcon("claude", "#d97757")}Claude</span></div>
  <div class="body"><div class="bubble">Build a revenue dashboard</div><div class="card"><div class="rowline xs"></div>${bars([40, 55, 48, 70, 62, 84], 5)}</div></div></div>
<div class="win" data-src="1"><div class="tb"><i></i><i></i><i></i><span>${brandIcon("chatgpt", "#10a37f")}ChatGPT</span></div>
  <div class="body"><div class="bubble">Track our pipeline</div><div class="card"><div class="tbl"><b>Deal</b><b>Stage</b><b>Value</b><span>Northwind</span><span>Proposal</span><span>$42k</span><span>Globex</span><span>Won</span><span>$18k</span><span>Initech</span><span>Demo</span><span>$27k</span></div></div></div></div>
<div class="win" data-src="2"><div class="tb"><i></i><i></i><i></i><span>${brandIcon("lovable", "linear-gradient(135deg,#ff6a3d,#e94cc2)")}Lovable</span></div>
  <div class="body"><div class="lov"><div></div><div></div><div></div></div><div class="rowline s"></div><div class="rowline xs"></div></div></div>
<div class="win" data-src="3"><div class="tb"><i></i><i></i><i></i><span>${brandIcon("tableau", "#1f77b4")}Tableau</span></div>
  <div class="body"><div class="tiles"><div><small>NPS</small><b>62</b></div><div><small>Churn</small><b>2.1%</b></div><div><small>MAU</small><b>48k</b></div></div>
  <svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none"><path d="M0 22 L14 18 L28 20 L42 12 L56 14 L70 8 L84 10 L100 4" fill="none" stroke="#0b0b0c" stroke-width="1.5"/><path d="M0 22 L14 18 L28 20 L42 12 L56 14 L70 8 L84 10 L100 4 L100 28 L0 28Z" fill="#0b0b0c" opacity=".06"/></svg></div></div>`;
}

function portalBrowser(): string {
  const bars = [32, 41, 38, 52, 47, 58, 55, 66, 61, 74, 70, 82];
  const w = 100 / bars.length;
  return `<div class="browser" id="browser">
  <div class="chrome">
    <div class="tabs"><span class="lights"><i></i><i></i><i></i></span><div class="tab on"><span class="fav"></span>Acme · Reports</div><div class="tab" style="opacity:.55">+</div></div>
    <div class="addr">${ARROWS}<div class="url">${LOCK}<b>reports.acme.com</b><span style="color:#a1a1a8">/q4-review</span></div><span class="avatar" title="Signed in"></span></div>
  </div>
  <div class="portal">
    <div class="pbar"><span class="plogo"><i>A</i>Acme</span><span class="ptabs"><a class="on">Q4 revenue review</a><a>Pipeline tracker</a><a>Onboarding</a><a>Customer health</a></span><span class="pwho"><i>MK</i></span></div>
    <div class="main">
      <div class="mhead"><div><h4>Q4 revenue review</h4><p>By Maria Kim · built in Claude<span class="upd"> · updated 4 min ago</span></p></div><span class="live"><i></i>Live</span></div>
      <div class="kpis"><div><small>MRR</small><b>$284k</b><em>+8.2%</em></div><div><small>New</small><b>$31k</b><em>+12%</em></div><div><small>Expansion</small><b>$18k</b><em>+5%</em></div><div><small>Churn</small><b>1.9%</b></div></div>
      <div class="chart"><div class="lg"><span><i style="background:var(--ink)"></i>This year</span><span><i style="background:#d4d4da"></i>Last year</span></div>
        <svg class="bars" viewBox="0 0 100 34" preserveAspectRatio="none">${bars.map((h, i) => `<rect x="${(i * w + w * .18).toFixed(2)}" y="${(34 - h * .32).toFixed(2)}" width="${(w * .3).toFixed(2)}" height="${(h * .32).toFixed(2)}" rx=".5" fill="#d4d4da"/><rect x="${(i * w + w * .52).toFixed(2)}" y="${(34 - (h + 8) * .32).toFixed(2)}" width="${(w * .3).toFixed(2)}" height="${((h + 8) * .32).toFixed(2)}" rx=".5" fill="${i === bars.length - 1 ? "#0f766e" : "#0b0b0c"}"/>`).join("")}</svg></div>
    </div>
  </div></div>`;
}

/** The one message people paste into the chat where they built something. */
export function publishPrompt(connectorUrl: string): string {
  const short = connectorUrl.replace(/^https?:\/\//, "");
  return `Use ${short} to publish this artifact and reply with the live link.\nNot set up yet? Read ${short.replace(/\/mcp$/, "")}/start and walk me through it.`;
}

export function landingHtml(connectorUrl: string, opts: { signedIn?: boolean; notice?: KeepNotice } = {}): string {
  const short = connectorUrl.replace(/^https?:\/\//, "");
  const prompt = publishPrompt(connectorUrl);
  const promptView = e(prompt).replace(e(short), `<em>${e(short)}</em>`).replace("\n", ' <br class="nl">');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Herkness · Anyone can push to prod</title>
<meta name="description" content="Put what you build in Claude, ChatGPT, Lovable or Tableau into production: at your own domain, behind a real login, looking exactly the same.">
<link rel="alternate" type="text/markdown" href="/start.md" title="Setup guide (Markdown)">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23ffffff'/%3E%3Ccircle cx='16' cy='16' r='7' fill='%234a87ec'/%3E%3C/svg%3E">
<style>${CSS}</style></head><body>

${opts.notice ? `<div class="keep">${keepNoticeHtml(opts.notice, c => `<a href="/claim">${e(c)}</a>`)}</div>` : ""}<nav id="nav"><div class="wrap"><a class="logo" href="/" aria-label="Herkness">Herkness<span>.</span></a>
<div class="navlinks"><a class="hide" href="#how">How it works</a>${opts.signedIn ? `<a class="btn dark space" href="/s">My space</a>` : `<a href="/login">Sign in</a><button class="btn dark" type="button" data-copy="${e(prompt)}">Copy the prompt</button>`}</div></div></nav>

<header class="hero"><div class="wrap">
  <span class="chip"><b></b>Build anywhere. Host in one place.</span>
  <h1>Anyone can<br>push to prod.</h1>
  <p class="sub">Turn what you built into a <span class="nw">production-grade app in one click.</span><br>Sign-in, security, your domain, your brand.</p>
  <div class="prompt"><div class="bar"><span>Paste into the chat where you built it</span><button class="btn dark" type="button" data-copy="${e(prompt)}">Copy</button></div><pre>${promptView}</pre></div>
  <form id="up" method="post" action="/publish" hidden><input type="file" id="file" accept=".html,.htm,text/html"><textarea name="html" id="html"></textarea><input type="hidden" name="filename" id="fname"></form>
</div></header>

<section class="wrap" id="how"><div class="stage"><div class="flow" id="flow">
  <div class="coltitle">Your artifacts</div><div class="coltitle">In production</div>
  <div class="col"><div class="sources" id="sources">${sourceWindows()}</div></div>
  <svg class="fan" viewBox="0 0 400 56" preserveAspectRatio="none" aria-hidden="true"><path d="M50 0 C50 30 200 26 200 52M150 0 C150 26 200 30 200 52M250 0 C250 26 200 30 200 52M350 0 C350 30 200 26 200 52"/></svg><svg class="fan-tip" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1l5 5 5-5"/></svg>
  <div class="col">${portalBrowser()}</div>
  <svg class="wires" id="wires" aria-hidden="true"></svg>
</div></div></section>

<section class="wrap"><div class="pitch">
  <h2><b class="nw">Your artifact, as a production app.</b> <br class="mb"><span class="nw">In one click.</span></h2>
  <p>You built something that works. Herkness gives it everything it needs to be secure, compliance-ready, and shipped to your team or clients.</p>
</div>
<div class="feats">
  <div class="feat"><b>Privacy</b><p>Choose who sees it: just you, your team, the company, specific clients, or anyone with the link.</p></div>
  <div class="feat"><b>Your domain</b><p>Stack apps into one portal with your name on it. Option to make it reports.yourcompany.com.</p></div>
  <div class="feat"><b>Security</b><p>Every app runs sealed off from the others, in an environment IT can sign off on.</p></div>
  <div class="feat"><b>Single sign-on</b><p>Your team has access via SSO. Viewers get in with a public link, password, or by email.</p></div>
</div></div></section>

<section class="end"><div class="wrap"><h3>Build anywhere.<br><span>Host in one place.</span></h3>
<div class="btns"><button class="btn dark" type="button" data-copy="${e(prompt)}">Copy the prompt</button><a class="btn light" href="/login">Sign in</a></div></div></section>

<footer><div class="wrap"><span class="logo" style="font-size:15px">Herkness<span>.</span></span><span class="legal"><a href="/terms">Terms of Service</a> · <a href="/privacy">Privacy Policy</a></span></div></footer>

<script>
document.addEventListener("click",function(ev){var b=ev.target.closest("[data-copy]");if(!b||b.dataset.busy)return;ev.preventDefault();navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function(){var o=b.innerHTML,w=b.getBoundingClientRect().width;b.dataset.busy="1";b.style.justifyContent="center";var ck='<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none"><path d="M3.5 8.5l3 3 6-7"/></svg>';b.innerHTML="Copied "+ck;b.style.gap="6px";if(b.getBoundingClientRect().width>w+.5)b.innerHTML=ck;b.style.width=w+"px";setTimeout(function(){b.innerHTML=o;b.style.width="";b.style.gap="";b.style.justifyContent="";delete b.dataset.busy},1500)})});
addEventListener("scroll",function(){document.getElementById("nav").classList.toggle("scrolled",scrollY>8)},{passive:true});
document.addEventListener("click",function(ev){var b=ev.target.closest("[data-copy-icon]");if(!b)return;var o=b.innerHTML;navigator.clipboard.writeText(b.getAttribute("data-copy-icon")).then(function(){b.classList.add("ok");b.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>';setTimeout(function(){b.classList.remove("ok");b.innerHTML=o},1500)})});
(function(){var f=document.getElementById("file"),pk=document.getElementById("pick");if(pk)pk.onclick=function(){f.click()};
function go(file){if(!file)return;var r=new FileReader();r.onload=function(){document.getElementById("html").value=r.result;document.getElementById("fname").value=file.name;document.getElementById("up").submit()};r.readAsText(file)}
f.onchange=function(){go(f.files[0])};document.addEventListener("dragover",function(ev){ev.preventDefault()});document.addEventListener("drop",function(ev){ev.preventDefault();var x=ev.dataTransfer.files[0];if(x&&/\\.html?$/i.test(x.name))go(x)})})();
// Wires: a soft curve from each source window into the portal, with a dot travelling along it.
(function(){var svg=document.getElementById("wires"),flow=document.getElementById("flow"),br=document.getElementById("browser");var NS="http://www.w3.org/2000/svg";
function draw(){svg.innerHTML="";if(getComputedStyle(svg).display==="none")return;var f=flow.getBoundingClientRect(),b=br.getBoundingClientRect();
document.querySelectorAll(".win").forEach(function(w,i){var r=w.getBoundingClientRect();var x1=r.right-f.left,y1=r.top+r.height/2-f.top;var x2=b.left-f.left,y2=b.top-f.top+b.height*(.3+i*.14);
var mx=(x1+x2)/2;var d="M"+x1+" "+y1+" C"+mx+" "+y1+" "+mx+" "+y2+" "+x2+" "+y2;var p=document.createElementNS(NS,"path");p.setAttribute("d",d);svg.appendChild(p);
var c=document.createElementNS(NS,"circle");c.setAttribute("r","3");var a=document.createElementNS(NS,"animateMotion");a.setAttribute("dur","2.8s");a.setAttribute("repeatCount","indefinite");a.setAttribute("begin",(-i*.7)+"s");a.setAttribute("path",d);a.setAttribute("keyPoints","0;1;1");a.setAttribute("keyTimes","0;.7;1");a.setAttribute("calcMode","linear");c.appendChild(a);svg.appendChild(c)})}
addEventListener("resize",draw);if(document.fonts)document.fonts.ready.then(draw);draw()})();
</script></body></html>`;
}
