// The public homepage. Editorial and flat: a serif for statements, a grotesk for reading,
// mono for the things you copy. Hairline rules, square corners, one signal colour.

import { escapeHtml as e } from "./auth.ts";

const face = (family: string, id: string, file: string, style = "normal") =>
  `@font-face{font-family:"${family}";font-style:${style};font-weight:100 900;font-display:swap;src:url(/static/fonts/${id}/${file}) format("woff2")}`;

const CSS = `
${face("Newsreader", "newsreader", "newsreader-latin-wght-normal.woff2")}
${face("Newsreader", "newsreader", "newsreader-latin-wght-italic.woff2", "italic")}
${face("Geist", "geist", "geist-latin-wght-normal.woff2")}
${face("Geist Mono", "geist-mono", "geist-mono-latin-wght-normal.woff2")}
:root{--paper:#f3f0e8;--ink:#121212;--grey:#6d6a63;--rule:#121212;--soft:#e7e3d8;--signal:#ff4f1f;--white:#fbfaf6}
*{box-sizing:border-box}html{-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 Geist,system-ui,sans-serif}
a{color:inherit}.mono{font-family:"Geist Mono",ui-monospace,monospace}
.serif{font-family:Newsreader,Georgia,serif}
.page{max-width:1240px;margin:0 auto;padding:0 32px}
nav{display:flex;justify-content:space-between;align-items:center;height:72px;border-bottom:1px solid var(--rule)}
.word{font-weight:600;font-size:18px;letter-spacing:-.02em;text-decoration:none}.word b{color:var(--signal);font-weight:600}
nav .links{display:flex;gap:28px;font-size:14px}nav .links a{text-decoration:none}nav .links a:hover{text-decoration:underline;text-underline-offset:4px}
.eyebrow{font:500 12px/1 "Geist Mono",monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--grey)}
.hero{display:grid;grid-template-columns:7fr 5fr;gap:56px;padding:88px 0 72px;align-items:end;border-bottom:1px solid var(--rule)}
h1{font:400 clamp(56px,8.4vw,124px)/.92 Newsreader,Georgia,serif;letter-spacing:-.035em;margin:22px 0 0}
h1 em{font-style:italic;color:var(--signal)}
.lede{font-size:19px;line-height:1.5;margin:0 0 22px;max-width:30em}
.prompt{border:1px solid var(--rule);background:var(--white)}
.prompt .head{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--rule);padding:10px 14px}
.prompt pre{margin:0;padding:16px 14px 18px;white-space:pre-wrap;font:14px/1.6 "Geist Mono",monospace}
button.copy{font:500 13px "Geist Mono",monospace;background:var(--ink);color:var(--paper);border:0;padding:8px 14px;cursor:pointer}
button.copy:hover{background:var(--signal)}
.fine{font-size:13px;color:var(--grey);margin:14px 0 0;line-height:1.6}.fine code{font-family:"Geist Mono",monospace;color:var(--ink);background:var(--soft);padding:1px 6px}
.fine button{font:inherit;background:none;border:0;padding:0;color:var(--ink);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
/* the showcase */
.show{display:grid;grid-template-columns:1fr 120px 1.25fr;align-items:center;padding:64px 0;border-bottom:1px solid var(--rule)}
.frame{border:1px solid var(--rule);background:var(--white)}
.frame .bar{display:flex;align-items:center;gap:8px;height:36px;padding:0 12px;border-bottom:1px solid var(--rule);font:12px "Geist Mono",monospace;color:var(--grey)}
.frame .bar .dot{width:8px;height:8px;border:1px solid var(--rule);border-radius:50%}
.chat{padding:18px;display:flex;flex-direction:column;gap:12px;font-size:13px}
.msg{align-self:flex-end;max-width:85%;background:var(--soft);padding:10px 12px;font:12px/1.5 "Geist Mono",monospace}
.tool{display:flex;justify-content:space-between;border:1px solid var(--rule);padding:8px 10px;font:12px "Geist Mono",monospace}
.tool span:last-child{color:#1f7a3f}
.reply{font:12px/1.5 "Geist Mono",monospace}.reply b{color:var(--signal);font-weight:500}
.artifact{border:1px solid var(--rule);padding:12px;background:var(--paper)}
.wire{position:relative;height:1px;background:var(--rule);margin:0 10px}
.wire span{position:absolute;top:-4px;left:0;width:9px;height:9px;background:var(--signal);animation:run 2.6s cubic-bezier(.6,0,.4,1) infinite}
.wire em{position:absolute;top:-28px;left:0;right:0;text-align:center;font:11px "Geist Mono",monospace;font-style:normal;color:var(--grey)}
@keyframes run{0%{left:0}70%,100%{left:calc(100% - 9px)}}
@media (prefers-reduced-motion:reduce){.wire span{animation:none;left:calc(100% - 9px)}}
.url{display:flex;align-items:center;gap:6px;color:var(--ink)}.url svg{flex:none}
.signed{margin-left:auto;font-size:11px;color:var(--grey)}
.dash{padding:18px}.kpis{display:grid;grid-template-columns:repeat(3,1fr);border:1px solid var(--rule)}
.kpis div{padding:10px 12px;border-right:1px solid var(--rule)}.kpis div:last-child{border-right:0}
.kpis i{display:block;font:10px "Geist Mono",monospace;font-style:normal;color:var(--grey);text-transform:uppercase;letter-spacing:.06em}
.kpis b{font:500 20px Newsreader,serif}
.bars{display:flex;align-items:flex-end;gap:8px;height:110px;margin-top:14px;border-bottom:1px solid var(--rule);padding:0 4px}
.bars span{flex:1;background:var(--ink)}.bars span.hi{background:var(--signal)}
.mini .bars{height:56px;gap:5px}.mini .kpis b{font-size:14px}.mini .kpis div{padding:6px 8px}
/* the story */
.story{display:grid;grid-template-columns:repeat(4,1fr);border-bottom:1px solid var(--rule)}
.story article{padding:40px 28px 48px 0;border-right:1px solid var(--rule);margin-right:28px}
.story article:last-child{border-right:0;margin-right:0}
.story h2{font:400 30px/1.05 Newsreader,serif;letter-spacing:-.02em;margin:16px 0 14px}
.story p{margin:0;font-size:15px;color:#2b2a27}
.close{display:grid;grid-template-columns:1fr auto;gap:40px;align-items:end;padding:80px 0 56px}
.close h3{font:400 clamp(40px,5.6vw,80px)/.95 Newsreader,serif;letter-spacing:-.03em;margin:0}
.close h3 em{font-style:italic}
.cta{display:inline-block;font:500 14px "Geist Mono",monospace;background:var(--ink);color:var(--paper);padding:14px 20px;text-decoration:none}.cta:hover{background:var(--signal)}
footer{display:flex;justify-content:space-between;border-top:1px solid var(--rule);padding:22px 0 40px;font:12px "Geist Mono",monospace;color:var(--grey)}
@media (max-width:980px){.hero,.close{grid-template-columns:1fr}.show{grid-template-columns:1fr;gap:28px}.wire{height:48px;width:1px;margin:0 auto}.wire span{animation:none;top:auto;bottom:0;left:-4px}.wire em{display:none}.story{grid-template-columns:1fr 1fr}.story article:nth-child(2){border-right:0;margin-right:0}}
@media (max-width:620px){.page{padding:0 20px}.story{grid-template-columns:1fr}.story article{border-right:0;margin-right:0;border-bottom:1px solid var(--rule)}nav .links a.hide{display:none}}
`;

const LOCK = `<svg width="11" height="12" viewBox="0 0 11 12" fill="none"><rect x="1" y="5" width="9" height="6.5" stroke="#121212"/><path d="M3 5V3.5a2.5 2.5 0 015 0V5" stroke="#121212"/></svg>`;

function dashboard(mini = false): string {
  return `<div class="dash ${mini ? "mini" : ""}"><div class="kpis"><div><i>Spend</i><b>$8,126</b></div><div><i>Purchases</i><b>334</b></div><div><i>ROAS</i><b>1.77×</b></div></div>
<div class="bars">${[38, 52, 46, 61, 58, 74, 69, 88].map((h, i) => `<span style="height:${h}%"${i === 7 ? ' class="hi"' : ""}></span>`).join("")}</div></div>`;
}

export function landingHtml(connectorUrl: string): string {
  const prompt = `Publish this artifact with assignlink: use the assignlink publish tool to send its files, link and version, then reply with the live link.\nIf you don't have assignlink tools, tell me to add the connector ${connectorUrl} in Settings → Connectors.`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>assignlink: anyone can push to prod</title>
<meta name="description" content="Put what you build in Claude into production: hosted at your own URL, behind a real login, looking exactly the same.">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' fill='%23121212'/%3E%3Crect x='18' y='18' width='8' height='8' fill='%23ff4f1f'/%3E%3C/svg%3E">
<style>${CSS}</style></head><body><div class="page">

<nav><a class="word" href="/">assign<b>link</b></a><div class="links"><a class="hide" href="#how">How it works</a><a href="/__al/login?return_to=/s">Sign in</a></div></nav>

<section class="hero">
  <div>
    <div class="eyebrow">Build anywhere. Host in one place.</div>
    <h1>Anyone can push to <em>prod.</em></h1>
  </div>
  <div>
    <p class="lede">We're putting your artifacts in production. Paste this into the Claude chat where you built it:</p>
    <div class="prompt">
      <div class="head"><span class="eyebrow">Prompt</span><button class="copy" type="button" data-copy="${e(prompt)}">Copy prompt</button></div>
      <pre>${e(prompt)}</pre>
    </div>
    <p class="fine">First time? Add the connector once in Claude → Settings → Connectors: <code>${e(connectorUrl)}</code> <button type="button" data-copy="${e(connectorUrl)}">copy</button>
    <br>No Claude? <button type="button" id="pick">Drop an HTML file instead</button>.</p>
    <form id="up" method="post" action="/publish" hidden><input type="file" id="file" accept=".html,.htm,text/html"><textarea name="html" id="html"></textarea><input type="hidden" name="filename" id="fname"></form>
  </div>
</section>

<section class="show" id="how" aria-label="From a Claude chat to your own URL">
  <div class="frame">
    <div class="bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span style="margin-left:6px">claude.ai</span></div>
    <div class="chat">
      <div class="artifact">${dashboard(true)}</div>
      <div class="msg">Publish this artifact with assignlink…</div>
      <div class="tool"><span>assignlink · publish</span><span>✓ done</span></div>
      <div class="reply"><b>LIVE:</b> reports.yourcompany.com<br>It renders the same as the original.</div>
    </div>
  </div>
  <div class="wire"><em>one message</em><span></span></div>
  <div class="frame">
    <div class="bar"><span class="url">${LOCK} reports.yourcompany.com</span><span class="signed">Signed in · jane@yourcompany.com</span></div>
    ${dashboard()}
  </div>
</section>

<section class="story">
  <article><div class="eyebrow">01</div><h2>The problem</h2><p>Walk into any company today and you will find people who have never written code building their own artifacts, dashboards and trackers, shaped exactly to how they work. Building has moved into every department. An artifact in Claude, a tool in ChatGPT, a dashboard in Tableau, an app in Lovable. They work, but they can't go into production. There is no SSO, no audit trail, and nothing a security team would sign off on. So they get rebuilt from scratch, or sit in a chat window that goes stale.</p></article>
  <article><div class="eyebrow">02</div><h2>Send it to us</h2><p>We read what you built and figure out what it needs. Then we host it in seconds, at your own branded URL, behind a real login, in an environment your security team will sign off on. It looks and works exactly like the version you made.</p></article>
  <article><div class="eyebrow">03</div><h2>It stays live</h2><p>Most of what gets built has its data frozen inside it. We connect the real source instead, wherever your data actually lives, so the numbers update on their own. When you change the original, it updates here. Ready to go. In production.</p></article>
  <article><div class="eyebrow">04</div><h2>One place</h2><p>Everything lands in the same platform, with one login for your team. You can see what is running, who made it, and what data it touches. Build anywhere. Host in one place.</p></article>
</section>

<section class="close">
  <h3>We're putting your artifacts<br>in production. <em>Anyone can push to prod.</em></h3>
  <a class="cta" href="#top" data-copy="${e(prompt)}">Copy the prompt</a>
</section>

<footer><span>assignlink</span><span>Claude today · ChatGPT, Lovable, Tableau next</span></footer>
</div>
<script>
document.addEventListener("click",function(ev){var b=ev.target.closest("[data-copy]");if(!b)return;ev.preventDefault();navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function(){var o=b.textContent;b.textContent="Copied";setTimeout(function(){b.textContent=o},1500)})});
(function(){var f=document.getElementById("file");document.getElementById("pick").onclick=function(){f.click()};
f.onchange=function(){var file=f.files[0];if(!file)return;var r=new FileReader();r.onload=function(){document.getElementById("html").value=r.result;document.getElementById("fname").value=file.name;document.getElementById("up").submit()};r.readAsText(file)};
document.addEventListener("dragover",function(ev){ev.preventDefault()});document.addEventListener("drop",function(ev){ev.preventDefault();var file=ev.dataTransfer.files[0];if(file&&/\\.html?$/i.test(file.name)){var r=new FileReader();r.onload=function(){document.getElementById("html").value=r.result;document.getElementById("fname").value=file.name;document.getElementById("up").submit()};r.readAsText(file)}})})();
</script></body></html>`;
}
