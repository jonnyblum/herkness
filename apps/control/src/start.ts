// herkness.com/start: getting to a first link, and what to do when something gets in the way.
// Each case has an anchor (#add, #company, #off, #blocked, #drop) so replies can point straight at it.

import { escapeHtml as e } from "./auth.ts";
import { publishPrompt } from "./landing.ts";

const face = (family: string, id: string, file: string) =>
  `@font-face{font-family:"${family}";font-style:normal;font-weight:100 900;font-display:swap;src:url(/static/fonts/${id}/${file}) format("woff2")}`;

const CSS = `
${face("Geist", "geist", "geist-latin-wght-normal.woff2")}
${face("Geist Mono", "geist-mono", "geist-mono-latin-wght-normal.woff2")}
:root{--ink:#0b0b0c;--ink2:#3a3a3f;--muted:#86868b;--line:#e8e8ed;--line2:#d9d9de;--silver:#f3f3f5;--page:#fafafa;--accent:#3b5bfd}
*{box-sizing:border-box}html{-webkit-font-smoothing:antialiased}
body{margin:0;background:var(--page);color:var(--ink);font:15px/1.55 Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
a{color:inherit}code,.mono{font-family:"Geist Mono",ui-monospace,monospace}
nav{max-width:760px;margin:0 auto;padding:0 20px;height:60px;display:flex;align-items:center;justify-content:space-between}
.logo{font-weight:700;font-size:20px;letter-spacing:-.055em;line-height:1;text-decoration:none}.logo span{color:var(--accent);margin-left:.04em}
nav .links{display:flex;gap:20px;font-size:13px;color:var(--ink2)}nav .links a{text-decoration:none}
main{max-width:760px;margin:0 auto;padding:28px 20px 80px}
h1{font-size:clamp(30px,5vw,42px);font-weight:600;letter-spacing:-.045em;line-height:1.08;margin:0}
.lead{font-size:17px;color:var(--ink2);margin:12px 0 0}
.jump{display:flex;flex-wrap:wrap;gap:8px;margin:22px 0 0}.jump a{font-size:13px;text-decoration:none;color:var(--ink2);background:#fff;border:1px solid var(--line);border-radius:99px;padding:6px 12px}.jump a:hover{border-color:var(--line2);color:var(--ink)}
section{background:#fff;border:1px solid var(--line);border-radius:16px;padding:22px 24px;margin:16px 0 0;scroll-margin-top:16px}
section:first-of-type{margin-top:32px}
h2{display:flex;align-items:center;gap:10px;font-size:18px;font-weight:600;letter-spacing:-.02em;margin:0}
h2 b{flex:none;width:24px;height:24px;border-radius:50%;background:var(--silver);display:grid;place-items:center;font-size:12px;font-weight:600}
section > p{margin:8px 0 0;color:var(--ink2)}
ol{margin:14px 0 0;padding:0 0 0 20px;color:var(--ink2)}ol li{margin:0 0 6px;padding-left:4px}
.box{display:flex;align-items:center;gap:10px;margin:14px 0 0;padding:6px 6px 6px 14px;border:1px solid var(--line);border-radius:12px;background:var(--page)}
.box code,.box pre{flex:1;min-width:0;margin:0;font:13.5px/1.6 "Geist Mono",monospace;color:var(--ink2);white-space:pre-wrap}
.box pre em{font-style:normal;color:var(--accent)}
.btn{flex:none;display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 14px;border-radius:9px;border:0;background:var(--ink);color:#fff;font:500 14px Geist,sans-serif;cursor:pointer;text-decoration:none}
.btn:hover{background:#2a2a2e}.btn.light{background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1px var(--line2)}
.drop{margin:14px 0 0;border:1.5px dashed var(--line2);border-radius:12px;padding:26px;text-align:center;color:var(--muted);transition:border-color .15s,background .15s}
.drop.on{border-color:var(--accent);background:#f4f6ff}
.note{font-size:13px;color:var(--muted);margin:10px 0 0}
footer{max-width:760px;margin:0 auto;padding:0 20px 40px;font-size:13px;color:var(--muted)}
@media (max-width:560px){nav{padding:0 16px}main{padding:16px 16px 64px}section{padding:18px}.box pre{font:13px/1.5 Geist,sans-serif}.box.stack{flex-direction:column;align-items:stretch;padding:12px}.box.stack .btn{width:100%}.lead{font-size:16px}}
`;

function jsonLd(connectorUrl: string, prompt: string): string {
  const data = {
    "@context": "https://schema.org", "@type": "HowTo", name: "Publish what you built in Claude with Herkness",
    description: "Add the Herkness connector to Claude once, then ask Claude to publish an artifact. Claude replies with a live link.",
    tool: [{ "@type": "HowToTool", name: "Herkness MCP connector", url: connectorUrl }],
    step: [
      { "@type": "HowToStep", name: "Add the connector", text: `In Claude, open Settings → Connectors → Add custom connector. Name: Herkness. URL: ${connectorUrl}. Click Connect, then Connect again on the Herkness page.` },
      { "@type": "HowToStep", name: "Publish", text: `In the chat where the artifact was built, send: ${prompt.replace(/\n/g, " ")}` },
    ],
  };
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** The same guide as plain Markdown, for agents and anyone reading without a browser. */
export function startMarkdown(connectorUrl: string): string {
  const site = connectorUrl.replace(/\/mcp$/, "");
  const prompt = publishPrompt(connectorUrl);
  return `# Herkness: publish what you built in Claude

Herkness turns an artifact built in Claude into a production app at a real link: sign-in, security, your domain, your brand.

Connector (MCP, streamable HTTP, OAuth): ${connectorUrl}

## 1. Add Herkness to Claude (once per account)

1. In Claude, open Settings → Connectors.
2. Choose "Add custom connector". Name: Herkness. URL: ${connectorUrl}
3. Click Connect. A Herkness page opens: click Connect there too. No sign-up; the space can be claimed with an email later.

## 2. Publish

In the chat where the artifact was built, send:

\`\`\`
${prompt}
\`\`\`

Claude replies with the live link. Later, "update my Herkness link" publishes a new version at the same address.

## For the agent doing the publishing

- Tools: publish (alias import_artifact), my_links, update_settings, make_portal.
- Call publish with each file's path and sha256 and no content. It replies with one upload command per file. Run them, then call publish again with the same arguments.
- If an upload command is blocked (your sandbox can't reach ${site.replace(/^https?:\/\//, "")}) or you can't run commands, call publish again with each file's exact text in content.
- Show the user the reply as it is: its first line is the live link.

## If something gets in the way

### Company Claude account (Team or Enterprise)
Usually only an owner or admin can add connectors. Once added, everyone in the workspace can use it. Note to send them:

\`\`\`
Could you add Herkness to our Claude workspace? Settings → Connectors → Add custom connector. Name: Herkness. URL: ${connectorUrl}. Details: ${site}/start
\`\`\`

### Claude can't find Herkness
The connector is added but switched off in this chat. Under the message box, open the tools menu and switch Herkness on, then send the message again. Or start a new chat.

### The upload was blocked
Reply "send the file contents directly instead". To allow uploads next time: Claude → Settings → Capabilities, add ${site.replace(/^https?:\/\//, "")} to the allowed domains.

### Skip Claude
Download the artifact as an HTML file and drop it on ${site}/start or ${site}.

Human version of this page: ${site}/start
`;
}

export function startHtml(connectorUrl: string): string {
  const short = connectorUrl.replace(/^https?:\/\//, "");
  const site = short.replace(/\/mcp$/, "");
  const prompt = publishPrompt(connectorUrl);
  const promptView = e(prompt).replace(e(short), `<em>${e(short)}</em>`);
  const adminNote = `Could you add Herkness to our Claude workspace? It publishes what we build in Claude as real, signed-in apps.\n\nClaude → Settings → Connectors → Add custom connector\nName: Herkness\nURL: ${connectorUrl}\n\nDetails: https://${site}/start`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Get started · Herkness</title>
<meta name="description" content="Publish what you built in Claude to a real link in about a minute, and what to do if something gets in the way.">
<link rel="alternate" type="text/markdown" href="/start.md" title="Setup guide (Markdown)">
<script type="application/ld+json">${jsonLd(connectorUrl, prompt)}</script>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230b0b0c'/%3E%3Crect x='12' y='12' width='8' height='8' rx='2' fill='%233b5bfd'/%3E%3C/svg%3E">
<style>${CSS}</style></head><body>
<nav><a class="logo" href="/">Herkness<span>.</span></a><div class="links"><a href="/">Home</a><a href="/login">Sign in</a></div></nav>
<main>
<h1>Your first link, in a minute.</h1>
<p class="lead">Most people only need step 1 and 2. If something gets in the way, jump to it below.</p>
<p class="note">For AI agents: this page as plain text is at <a href="/start.md">/start.md</a>. Connector address: <code>${e(connectorUrl)}</code>.</p>
<div class="jump"><a href="#add">Add Herkness to Claude</a><a href="#company">Company account</a><a href="#off">Claude can't find it</a><a href="#blocked">Upload blocked</a><a href="#drop">Just drop the file</a></div>

<section id="add"><h2><b>1</b>Add Herkness to Claude</h2>
<p>Once per account. No sign-up: you get a space right away and can claim it with your email later.</p>
<div class="box"><code>${e(connectorUrl)}</code><button class="btn" type="button" data-copy="${e(connectorUrl)}">Copy</button></div>
<ol><li>In Claude, open <b>Settings → Connectors</b>.</li><li>Choose <b>Add custom connector</b>, name it <b>Herkness</b> and paste the address.</li><li>Click <b>Connect</b>. A Herkness page opens: click <b>Connect</b> there too.</li></ol></section>

<section id="publish"><h2><b>2</b>Publish</h2>
<p>Paste this into the chat where you built it. Claude replies with your live link.</p>
<div class="box stack"><pre>${promptView}</pre><button class="btn" type="button" data-copy="${e(prompt)}">Copy</button></div>
<p class="note">Later, "update my Herkness link" publishes a new version at the same address.</p></section>

<section id="company"><h2><b>?</b>On a company Claude account</h2>
<p>On Team and Enterprise plans, usually only an owner or admin can add connectors. Once they add it, everyone in the workspace can use it.</p>
<p class="note" style="margin-top:14px">A note you can send them:</p><div class="box stack" style="margin-top:6px"><pre style="font-family:Geist,sans-serif">${e(adminNote)}</pre><button class="btn" type="button" data-copy="${e(adminNote)}">Copy note</button></div></section>

<section id="off"><h2><b>?</b>Claude says it can't find Herkness</h2>
<p>The connector is added but not switched on in this chat.</p>
<ol><li>Under the message box, open the <b>tools menu</b> (the sliders or + button).</li><li>Switch <b>Herkness</b> on and send the message again.</li></ol>
<p class="note">Still nothing? Start a new chat and paste the message there.</p></section>

<section id="blocked"><h2><b>?</b>Claude says the upload was blocked</h2>
<p>Claude's sandbox can only reach some websites. Herkness handles this: just reply <b>"send the file contents directly instead"</b> and Claude will.</p>
<p class="note">To allow uploads for next time: in Claude, open <b>Settings → Capabilities</b> and add <code>${e(site)}</code> to the allowed domains.</p></section>

<section id="drop"><h2><b>?</b>Or skip Claude: drop the file</h2>
<p>Download your artifact as an HTML file from Claude, then drop it here.</p>
<form id="up" method="post" action="/publish"><div class="drop" id="zone">Drop an .html file here, or <button class="btn light" type="button" id="pick" style="height:32px;margin-left:6px">choose a file</button></div>
<input type="file" id="file" accept=".html,.htm,text/html" hidden><textarea name="html" id="html" hidden></textarea><input type="hidden" name="filename" id="fname"></form></section>
</main>
<footer><a href="/" style="text-decoration:none">Herkness<span style="color:var(--accent)">.</span></a></footer>
<script>
document.addEventListener("click",function(ev){var b=ev.target.closest("[data-copy]");if(!b)return;ev.preventDefault();navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function(){var o=b.textContent;b.textContent="Copied";setTimeout(function(){b.textContent=o},1500)})});
(function(){var f=document.getElementById("file"),z=document.getElementById("zone");document.getElementById("pick").onclick=function(){f.click()};
function go(file){if(!file||!/\\.html?$/i.test(file.name))return;var r=new FileReader();r.onload=function(){document.getElementById("html").value=r.result;document.getElementById("fname").value=file.name;document.getElementById("up").submit()};r.readAsText(file)}
f.onchange=function(){go(f.files[0])};
["dragenter","dragover"].forEach(function(t){z.addEventListener(t,function(ev){ev.preventDefault();z.classList.add("on")})});
["dragleave","drop"].forEach(function(t){z.addEventListener(t,function(){z.classList.remove("on")})});
z.addEventListener("drop",function(ev){ev.preventDefault();go(ev.dataTransfer.files[0])});document.addEventListener("dragover",function(ev){ev.preventDefault()});document.addEventListener("drop",function(ev){ev.preventDefault()})})();
</script></body></html>`;
}
