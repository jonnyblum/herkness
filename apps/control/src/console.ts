// Owner console: projects, versions, deployments, access, domains, audit.
// Server-rendered HTML, no client build. Every state change is a POST checked for same-origin.

import type { Store, ProjectRow, DeploymentRow } from "../../../packages/core/src/store.ts";
import { escapeHtml as e } from "./auth.ts";
import { projectLayers } from "./deploy.ts";

const fmt = (iso: string | null | undefined) => iso ? `<time datetime="${e(iso)}" title="${e(iso)}">${e(new Date(iso).toUTCString().replace(" GMT", " UTC"))}</time>` : "—";

function ago(iso: string | null | undefined): string {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} minutes ago`;
  if (s < 129600) return `${Math.round(s / 3600)} hours ago`;
  return `${Math.round(s / 86400)} days ago`;
}

function shell(title: string, owner: string, body: string, banner = ""): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)} · assignlink</title>
<style>
body{font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1d1d1f;background:#fafaf9;margin:0}
header{display:flex;justify-content:space-between;align-items:center;padding:12px 24px;border-bottom:1px solid #e6e4e0;background:#fff}
header a{color:inherit;text-decoration:none;font-weight:700}main{max-width:980px;margin:0 auto;padding:24px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:28px 0 8px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e6e4e0;border-radius:10px;overflow:hidden}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #f0eeea;vertical-align:top}th{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#6b6b6b}
.pill{display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;font-weight:600;background:#eee}
.live{background:#dff3e4;color:#17602d}.staged{background:#eef1fb;color:#2d4a9b}.verified{background:#e5f2fb;color:#155b86}.failed{background:#fbe6e3;color:#9b2d1f}.retired{background:#f1f0ee;color:#777}
.stamp{font-size:15px;padding:10px 14px;background:#fff;border:1px solid #e6e4e0;border-radius:10px;display:inline-block;margin:8px 0}
.stamp b{font-size:17px}.muted{color:#6b6b6b}.warn{background:#fff6e0;border:1px solid #f0d58a;padding:10px 14px;border-radius:10px;margin:0 0 16px}
form.inline{display:inline}button{font:inherit;font-weight:600;padding:5px 11px;border-radius:8px;border:1px solid #1d1d1f;background:#1d1d1f;color:#fff;cursor:pointer}
button.ghost{background:#fff;color:#1d1d1f}input[type=text],textarea{font:inherit;padding:6px 9px;border:1px solid #cfccc6;border-radius:8px}
code{font-size:12px;background:#f3f2ef;padding:1px 5px;border-radius:5px}.card{background:#fff;border:1px solid #e6e4e0;border-radius:10px;padding:14px 16px}
ul.find{margin:6px 0 0;padding-left:18px}
</style>
<header><a href="/console">assignlink</a><span class="muted">${e(owner)} · <form class="inline" method="post" action="/__al/logout"><button class="ghost" type="submit">Sign out</button></form></span></header>
<main>${banner}${body}</main></html>`;
}

export function projectsPage(store: Store, owner: string, banner: string, linkFor: (p: ProjectRow) => string | undefined = () => undefined): string {
  const rows = store.listProjects();
  const body = `<h1>Projects</h1>
<table><tr><th>Project</th><th>Last imported</th><th>Live</th><th>Domains</th></tr>
${rows.map(p => `<tr><td><a href="/console/p/${e(p.slug)}">${e(p.name)}</a><div class="muted">${e(p.source_kind)}${p.upstream_url ? ` · <a href="${e(p.upstream_url)}">source</a>` : ""}</div></td>
<td><b>${ago(p.last_imported_at)}</b><div class="muted">${fmt(p.last_imported_at)}</div></td>
<td>${p.live_deployment_id ? `<span class="pill live">live</span>${linkFor(p) ? `<div><a href="${e(linkFor(p))}">public link</a></div>` : ""}` : `<span class="pill">not published</span>`}</td>
<td>${store.listDomains(p.id).map(d => `<a href="https://${e(d)}">${e(d)}</a>`).join("<br>") || "—"}</td></tr>`).join("")}
${rows.length ? "" : `<tr><td colspan=4 class="muted">No projects yet. In Claude, ask: “use my assignlink MCP to publish this artifact”.</td></tr>`}
</table>`;
  return shell("Projects", owner, body, banner);
}

function depRow(d: DeploymentRow, p: ProjectRow): string {
  const v = d.verify_json ? JSON.parse(d.verify_json) : undefined;
  const canPromote = d.status !== "live";
  return `<tr><td><code>${e(d.id)}</code><div class="muted">${fmt(d.created_at)}</div></td>
<td><span class="pill ${e(d.status)}">${e(d.status)}</span>${v ? ` <span class="pill ${v.status === "pass" ? "verified" : v.status === "fail" ? "failed" : "staged"}">check: ${e(v.status)}</span><div class="muted">${e(v.summary)}</div>${[...(v.problems ?? []), ...(v.changes ?? [])].map((x: string) => `<div class="muted">• ${e(x)}</div>`).join("")}<div class="muted">compared with ${e(v.reference)}</div>` : `<div class="muted">not checked</div>`}</td>
<td><a href="/preview/${e(d.id)}/">preview</a>${v?.screenshot ? `<br><a href="/console/capture/${e(d.id)}/screenshot.png">capture</a>` : ""}${v?.diff ? `<br><a href="/console/capture/${e(d.id)}/diff.png">diff</a>` : ""}</td>
<td>${canPromote ? `<form class="inline" method="post" action="/console/p/${e(p.slug)}"><input type="hidden" name="do" value="promote"><input type="hidden" name="deployment" value="${e(d.id)}"><button type="submit"${d.status === "failed" ? ' class="ghost" title="Verification failed: publishing anyway is your call"' : ""}>${p.live_deployment_id && d.created_at < (p as any)._liveCreated ? "Roll back to this" : "Publish"}</button></form>` : ""}</td></tr>`;
}

export function projectPage(store: Store, owner: string, p: ProjectRow, banner: string, linkFor: (p: ProjectRow) => string | undefined = () => undefined): string {
  const versions = store.listVersions(p.id) as Array<Record<string, any>>;
  const deps = store.listDeployments(p.id);
  const live = deps.find(d => d.id === p.live_deployment_id);
  (p as any)._liveCreated = live?.created_at ?? "";
  const latestSv = p.latest_source_version_id ? store.getSourceVersion(p.latest_source_version_id) : undefined;
  const analysis = latestSv?.analysis_json ? JSON.parse(latestSv.analysis_json) : undefined;
  const layers = projectLayers(store, p.id);
  const viewers = store.listViewers(p.id);
  const domains = store.listDomains(p.id);
  const latestDep = deps[0];
  const needsBuild = !latestDep || latestDep.source_version_id !== p.latest_source_version_id || latestDep.layers_json !== JSON.stringify(layers);

  const body = `<h1>${e(p.name)}</h1>
<div class="muted">${e(p.source_kind)} artifact${p.upstream_url ? ` · <a href="${e(p.upstream_url)}">${e(p.upstream_url)}</a>` : ""} · owner ${e(p.owner)}</div>
<div class="stamp">Last imported <b>${ago(p.last_imported_at)}</b> · ${fmt(p.last_imported_at)}</div>
${live && linkFor(p) ? `<div class="stamp">Public link: <a href="${e(linkFor(p))}">${e(linkFor(p))}</a></div>` : ""}
<form method="post" action="/console/p/${e(p.slug)}" class="card" style="margin:8px 0"><input type="hidden" name="do" value="access">
<label><input type="radio" name="access" value="public" ${p.access === "public" ? "checked" : ""}> Anyone with the link</label> &nbsp;
<label><input type="radio" name="access" value="signin" ${p.access === "signin" ? "checked" : ""}> Only people I add, by email sign-in (served on its own custom domain)</label>
<button type="submit" class="ghost">Save</button></form>
<div>${live ? `<span class="pill live">live</span> ${domains.length ? domains.map(d => `<a href="https://${e(d)}">${e(d)}</a>`).join(", ") : `<span class="muted">no domain yet: <a href="/preview/${e(live.id)}/">preview</a></span>`}` : `<span class="pill">not published</span>`}</div>

${analysis ? `<h2>What the analyzer found</h2><div class="card"><b>${e(analysis.summary)}</b><ul class="find">${analysis.findings.map((f: any) => `<li>${f.level === "warn" ? "Review: " : f.level === "block" ? "BLOCKING: " : ""}${e(f.text)}</li>`).join("")}</ul></div>` : ""}

<h2>Hosting layer <span class="muted">(added around the artifact; its code is never changed)</span></h2>
<form class="card" method="post" action="/console/p/${e(p.slug)}"><input type="hidden" name="do" value="layers">
<label><input type="checkbox" name="font_inter" ${layers.fonts.includes("inter") ? "checked" : ""}> Serve the Inter font with the app, so it looks the same for every viewer</label><br>
<label>Hide in the hosted copy (CSS selectors, one per line):<br><textarea name="hide" rows="2" cols="50" placeholder=".admin">${e(layers.hide.join("\n"))}</textarea></label><br>
<button type="submit" class="ghost">Save layer</button></form>

<h2>Deployments</h2>
${needsBuild ? `<form method="post" action="/console/p/${e(p.slug)}" style="margin-bottom:8px"><input type="hidden" name="do" value="stage"><button type="submit">Build latest version</button> <span class="muted">${latestDep ? "the latest import or layer isn't built yet" : "nothing built yet"}</span></form>` : ""}
<table><tr><th>Deployment</th><th>Status</th><th></th><th></th></tr>${deps.map(d => depRow(d, p)).join("") || `<tr><td colspan=4 class="muted">None yet.</td></tr>`}</table>

<h2>Who can open it</h2>
<div class="card"><div class="muted">Exact emails, or a whole domain written as <code>@client.com</code>. You (the owner) always have access.</div>
<ul>${viewers.map(v => `<li>${e(v)} <form class="inline" method="post" action="/console/p/${e(p.slug)}"><input type="hidden" name="do" value="remove_viewer"><input type="hidden" name="pattern" value="${e(v)}"><button class="ghost" type="submit">Remove</button></form></li>`).join("") || `<li class="muted">Only you.</li>`}</ul>
<form method="post" action="/console/p/${e(p.slug)}"><input type="hidden" name="do" value="add_viewer"><input type="text" name="pattern" placeholder="name@client.com or @client.com" size="32" required> <button type="submit">Add</button></form></div>

<h2>Domains</h2>
<div class="card">${domains.map(d => `<div><a href="https://${e(d)}">${e(d)}</a></div>`).join("") || `<div class="muted">No domain yet.</div>`}
<form method="post" action="/console/p/${e(p.slug)}" style="margin-top:8px"><input type="hidden" name="do" value="add_domain"><input type="text" name="hostname" placeholder="dashboard.example.com" size="32" required> <button type="submit">Add domain</button>
<div class="muted">After adding, the domain also has to be attached on the hosting side and pointed here with a DNS CNAME record.</div></form></div>

<h2>Imported versions</h2>
<table><tr><th>#</th><th>Imported</th><th>Via</th><th>Upstream version</th><th>Content</th></tr>
${versions.map(v => `<tr><td>${e(v.seq)}</td><td>${fmt(v.acquired_at)}<div class="muted">${e(v.acquired_by)}</div></td><td>${e(v.channel)}</td><td><code>${e(v.upstream_version ?? "—")}</code></td><td><code>${e(String(v.content_hash).slice(0, 12))}</code></td></tr>`).join("")}</table>

<h2>Activity</h2>
<table><tr><th>When</th><th>Who</th><th>What</th></tr>${store.auditFor(p.id, 30).map(a => `<tr><td>${fmt(a.at)}</td><td>${e(a.actor)}</td><td>${e(a.action)}</td></tr>`).join("")}</table>`;
  return shell(p.name, owner, body, banner);
}
