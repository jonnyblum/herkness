// The herkness MCP server: what a user's assistant (Claude, and later others) calls.
// The assistant reads the artifact with its own tools, as the user, and hands us the exact bytes
// (uploaded straight from its disk) plus the source's ids and hashes so we can verify them.
//
// Tool surface v2 (frozen once outside users connect; only compatible changes after that):
//   publish          publish or update an artifact; replies with the live link first
//   import_artifact  alias of publish, kept forever for clients that cached it
//   my_links         everything in the user's spaces, with links and who can see them
//   update_settings  rename, change who can see it, add or remove people
//   make_portal      stack artifacts into one page with its own link

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { randomBytes, createHash } from "node:crypto";
import { promises as dnsp } from "node:dns";
import { dnsHost } from "./ui.ts";
import type { Store, ProjectRow } from "../../../packages/core/src/store.ts";
import type { Accounts, Portal, Space, User, Visibility } from "../../../packages/core/src/accounts.ts";
import { VISIBILITIES } from "../../../packages/core/src/accounts.ts";
import { claudeAdapter } from "../../../packages/sources/src/claude.ts";
import { analyzeHtml } from "../../../packages/analyzer/src/html.ts";
import { analyzeReact } from "../../../packages/analyzer/src/react.ts";
import { supported as runtimeSupports, findEntry } from "./react-build.ts";
import { stageVerifyMaybePromote } from "./deploy.ts";

export interface PendingUpload {
  id: string;
  fingerprint: string;
  userId: string;
  expiresAt: number;
  meta: ImportMeta;
  expected: Map<string, { sha256: string; contentType?: string }>;
  received: Map<string, Uint8Array>;
  /** Set once it's published (from the drop page or the agent's second call): the same reply for both. */
  result?: Awaited<ReturnType<typeof completeImport>>;
}

export interface McpContext {
  store: Store;
  accounts: Accounts;
  user: User;
  space: Space;
  publicBaseUrl: string;
  uploads: Map<string, PendingUpload>;
  /** Custom domains: add, check and the DNS target (absent in tests that don't need them). */
  domains?: { service: { add: Function; remove: (h: string, by: string) => Promise<void>; check: (h: string) => Promise<boolean>; configured: boolean }; validHost: (h: string) => boolean; dnsTarget: string; spacesDomain?: string; lookupDnsHost?: (apex: string) => Promise<{ name: string; where: string; likely?: boolean } | null> };
  /** The link people open: custom domain if active, else the apps-domain path. */
  linkFor: (kind: "project" | "portal", row: ProjectRow | Portal) => string;
}

export const UPLOAD_TTL_MS = 60 * 60 * 1000;

type ImportMeta = {
  artifact_url?: string; artifact_slug?: string; artifact_version?: string; title?: string; project?: string;
  visibility?: Visibility; context?: string; declaration?: unknown;
};
export type FileIn = { path: string; bytes: Uint8Array; contentType?: string };

const VIS_WORDS: Record<Visibility, string> = {
  private: "only you", people: "specific people", team: "a team", company: "your whole company", public: "anyone with the link",
};

const FileSchema = z.object({
  path: z.string().describe("Served path, e.g. index.html"),
  sha256: z.string().optional().describe("The sha256 the source reports for this file (list_files gives it). Needed to upload directly."),
  content: z.string().optional().describe("Leave out (recommended): you'll get a command that uploads your saved copy directly. Only if you can't run commands: the file's exact text."),
  content_base64: z.string().optional().describe("Only if you can't run commands: the file's exact bytes, base64."),
  content_type: z.string().optional(),
});

const publishSchema = {
  source: z.enum(["claude"]).default("claude").describe("Where the artifact was made."),
  artifact_url: z.string().optional().describe("The artifact's link, e.g. https://claude.ai/artifact/..."),
  artifact_slug: z.string().optional().describe("The artifact's stable id in its source (for Claude: the slug UUID)."),
  artifact_version: z.string().optional().describe("The source's version id for these bytes."),
  title: z.string().optional(),
  project: z.string().optional().describe("Rarely needed: an existing Herkness artifact to update. Omit to match by the artifact's own id."),
  files: z.array(FileSchema).min(1).describe("Every file of the artifact, including assets (images, fonts, data files)."),
  declaration: z.any().optional().describe("The artifact's declaration if it has one (capabilities, runtime contract), as your artifacts tools return it."),
  context: z.string().optional().describe("Where the artifact's data came from, in plain words (e.g. 'Meta Ads export, 9/10–11/13, columns: ad set, spend, purchases'). Helps keep it current later."),
  visibility: z.enum(VISIBILITIES.filter(v => v !== "team") as [Visibility, ...Visibility[]]).optional().describe("Who can open it. Default for a new artifact: anyone with the link."),
};

async function completeImport(ctx: McpContext, files: FileIn[], upstreamSha256: Record<string, string>, args: ImportMeta) {
  const acquired = await claudeAdapter.acquire(
    { type: "mcp-push", files, upstreamId: args.artifact_slug, upstreamVersion: args.artifact_version, upstreamSha256 },
    { userId: ctx.user.id, upstreamUrl: args.artifact_url, title: args.title },
  );
  const index = acquired.files.find(f => f.path === "index.html") ?? acquired.files[0];
  const base = acquired.format === "html-document" || acquired.format === "static-site" ? analyzeHtml(new TextDecoder().decode(index.bytes))
    : acquired.format === "react-component" ? analyzeReact(acquired.files.map(f => ({ path: f.path, text: new TextDecoder().decode(f.bytes) })), runtimeSupports, findEntry(acquired.files) ?? index.path)
    : undefined;
  if (acquired.format === "react-component" && !args.title && base && "title" in base && base.title) acquired.title = base.title;
  const analysis = base ? { ...base, context: args.context ?? null, declaration: args.declaration ?? null } : undefined;

  const unknownProject = args.project && !ctx.store.getProject(args.project) ? args.project : undefined;
  const r = ctx.store.importSource(acquired, {
    projectSlug: unknownProject ? undefined : args.project, analysis, spaceId: ctx.space.id, userId: ctx.user.id, visibility: args.visibility ?? "public",
  });
  if (r.hashMismatches.length) {
    const text = `Nothing was published: the file that arrived doesn't match the original (${r.hashMismatches.map(m => m.path).join(", ")}). Read the artifact again and send it unchanged.`;
    return { isError: true, content: [{ type: "text" as const, text }], structuredContent: { status: "rejected", report: text } };
  }
  ctx.accounts.recordUsage(ctx.space.id, "publish", 1, { projectId: r.project.id });
  ctx.accounts.ensurePath("project", r.project.id);
  if (args.visibility && !r.created) ctx.accounts.setVisibility("project", r.project.id, args.visibility, null, ctx.user.id);

  let outcome: Awaited<ReturnType<typeof stageVerifyMaybePromote>> | undefined;
  let stageError = "";
  if (!r.unchanged || !r.project.live_deployment_id) {
    // Something the analyzer says won't work outside Claude is never published automatically.
    const blocked = (analysis?.findings ?? []).some(f => f.level === "block");
    try { outcome = await stageVerifyMaybePromote(ctx.store, r.project.id, ctx.user.id, r.sourceVersionId, { allowPromote: !blocked }); ctx.accounts.recordUsage(ctx.space.id, "verify"); }
    catch (e) { stageError = (e as Error).message; }
  }
  const project = ctx.store.getProject(r.project.id)!;
  const link = ctx.linkFor("project", project);
  const spaceUrl = spaceLink(ctx);
  const manage = `${ctx.publicBaseUrl}/s/a/${project.slug}`;
  const live = Boolean(project.live_deployment_id);

  const lines: string[] = [];
  const isLive = Boolean(outcome?.promoted || (r.unchanged && live));
  const keep = ctx.user.email ? `Manage it: ${manage}` : `Claim your space to keep it (no password): ${spaceUrl}`;
  if (isLive) lines.push(`LIVE: ${link}`, keep, "");
  if (r.unchanged && live && !outcome) lines.push(`"${project.name}" hasn't changed since the last publish, so the link shows the same thing.`);
  else if (outcome?.promoted) lines.push(outcome.wasLive ? `Updated "${project.name}". It renders the same as the updated artifact, so the link now shows the new version. The previous one is kept for rollback.` : `Published "${project.name}". It renders the same as the original: ${short(outcome.report?.summary)}`);
  else if (outcome?.verifyError) lines.push(`Not published: the render check didn't finish (${outcome.verifyError}). ${live ? `The current version stays live at ${link}.` : ""}`);
  else if (outcome?.report?.status === "fail") lines.push(`Not published: ${outcome.report.problems[0] ?? "it didn't render correctly"}. ${live ? `The current version stays live at ${link}.` : ""}`);
  else if (outcome?.report?.status === "changed") lines.push(`Not published yet: it looks different from ${outcome.wasLive ? "the live version" : "the original"} (${outcome.report.changes.slice(0, 2).join("; ")}). ${live ? `The current version stays live at ${link}. ` : ""}Review and publish: ${manage}`);
  else if (outcome && !outcome.promoted) lines.push(`Not published yet: part of it won't work outside Claude (see below). ${live ? `The current version stays live at ${link}. ` : ""}Review and publish anyway: ${manage}`);
  else if (stageError) lines.push(`Not published: ${stageError}`);
  if (!isLive) lines.push(keep);
  const until = ctx.user.email ? undefined : ctx.accounts.unclaimedUntil(ctx.space.id);
  if (until) lines.push(`Unclaimed links stop working on ${new Date(until).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}. Claim the space with an email (no password) to keep them.`);
  lines.push(`Who can open it: ${VIS_WORDS[(project.visibility ?? "public") as Visibility]}.`);
  const handled = (analysis?.findings ?? []).filter(f => /Handled:/.test(f.text)).map(f => f.text.replace(/^.*Handled: /, ""));
  if (handled.length) lines.push(`Around it (its code is unchanged): ${handled.join(" ")}`);
  for (const f of (analysis?.findings ?? []).filter(f => f.level !== "info")) lines.push(`${f.level === "block" ? "Needs fixing" : "Worth a look"}: ${f.text}`);
  if (unknownProject) lines.push(`(No artifact "${unknownProject}" exists any more; matched by the artifact's own id instead.)`);
  const text = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return {
    content: [{ type: "text" as const, text }],
    structuredContent: {
      status: isLive ? "live" : outcome?.report?.status === "fail" || stageError ? "failed" : "held",
      report: text, url: live ? link : null, space_url: spaceUrl, manage_url: manage, project: project.slug,
      published: Boolean(outcome?.promoted), unchanged: r.unchanged, verification: outcome?.report?.status ?? null,
    },
  };
}

/** Publish files directly (web upload uses this too): same checks, same report. */
export function publishFiles(ctx: McpContext, files: FileIn[], upstreamSha256: Record<string, string>, meta: ImportMeta & { channel?: string; filename?: string }) {
  const hasTitle = files.some(f => /<title>\s*[^<\s]/i.test(new TextDecoder().decode(f.bytes.slice(0, 20000))));
  return completeImport(ctx, files, upstreamSha256, { ...meta, title: meta.title ?? (hasTitle ? undefined : meta.filename?.replace(/\.html?$/i, "")) });
}

const short = (s?: string) => (s ?? "").replace(/^Renders the same: /, "").replace(/\s*\(expected:[^)]*\)/, "");

function spaceLink(ctx: McpContext): string {
  if (ctx.user.email) return `${ctx.publicBaseUrl}/s`;
  return `${ctx.publicBaseUrl}/claim/${ctx.accounts.createClaimToken(ctx.user.id)}`;
}

/** Direct upload: call without contents -> get commands; upload; call again the same way -> publish. */
async function uploadMode(ctx: McpContext, args: ImportMeta & { files: Array<{ path: string; sha256?: string; content_type?: string }> }, toolName: string) {
  const missingHash = args.files.filter(f => !f.sha256 || !/^[0-9a-fA-F]{64}$/.test(f.sha256)).map(f => f.path);
  if (missingHash.length) return { isError: true, content: [{ type: "text" as const, text: `To upload directly, send each file's sha256 (list_files gives it). Missing for: ${missingHash.join(", ")}.` }] };

  for (const [id, u] of ctx.uploads) if (u.expiresAt < Date.now()) ctx.uploads.delete(id);
  const expected = new Map(args.files.map(f => [f.path.replace(/^\/+/, ""), { sha256: f.sha256!.toLowerCase(), contentType: f.content_type }]));
  const fingerprint = createHash("sha256").update(JSON.stringify([ctx.user.id, args.artifact_slug ?? "", args.project ?? "", [...expected].sort()])).digest("hex");
  let u = [...ctx.uploads.values()].find(x => x.fingerprint === fingerprint);

  if (u?.result) { ctx.uploads.delete(u.id); return u.result; }
  if (u && [...u.expected.keys()].every(p => u!.received.has(p))) {
    u.meta = { ...u.meta, ...pick(args) };
    const result = await finishUpload(ctx, u);
    ctx.uploads.delete(u.id);
    return result;
  }
  if (!u) {
    u = { id: randomBytes(32).toString("base64url"), fingerprint, userId: ctx.user.id, expiresAt: Date.now() + UPLOAD_TTL_MS, expected, received: new Map(), meta: pick(args) };
    ctx.uploads.set(u.id, u);
  }
  const pending = [...u.expected.keys()].filter(p => !u!.received.has(p));
  const cmds = pending.map(p => `curl -sS --fail-with-body -X PUT --data-binary @'<your saved copy of ${p}>' '${ctx.publicBaseUrl}/upload/${u!.id}/${p.split("/").map(encodeURIComponent).join("/")}'`);
  const drop = `${ctx.publicBaseUrl}/u/${u.id}`;
  const host = ctx.publicBaseUrl.replace(/^https?:\/\//, "");
  const names = pending.map(p => p.split("/").pop()).join(", ");
  const say = `Open ${drop} and drop in ${pending.length === 1 ? `the file I attached (${names})` : `the files I attached (${names})`}. It publishes and shows you the link.`;
  const next = [
    `Run ${pending.length === 1 ? "this command" : "these commands"} with the path to your saved, unchanged copy in place of <...>, then call ${toolName} again with exactly the same arguments (paths and sha256, no content) to finish.`,
    `If a command is blocked or you can't run commands: don't retype the file and don't explain the error. Give the person the file${pending.length === 1 ? "" : "s"} (attach or offer to download) and tell them just this: "${say}" You can add one line: "To skip this next time, add ${host} in Claude under Settings → Capabilities → Allowed websites." When they say it's done, call ${toolName} again the same way: it replies with the link.`,
    `Only for a short plain-text file with no embedded data may you instead send its exact text in content. Links work for an hour.`,
  ].join("\n");
  return {
    content: [{ type: "text" as const, text: [`Almost there: upload ${pending.length === 1 ? "the file" : `the ${pending.length} files`} directly, so the bytes stay exact.`, "", ...cmds, "", next].join("\n") }],
    structuredContent: { status: "awaiting_upload", pending, expires_in_seconds: Math.round((u.expiresAt - Date.now()) / 1000), upload_commands: cmds, drop_url: drop, tell_the_person_if_blocked: say, next },
  };
}

/** Publish a finished upload. The drop page and the agent's next call both end here; the reply is kept for whichever asks. */
export async function finishUpload(ctx: McpContext, u: PendingUpload) {
  if (u.result) return u.result;
  const files = [...u.received].map(([path, bytes]) => ({ path, bytes, contentType: u.expected.get(path)!.contentType }));
  u.result = await completeImport(ctx, files, Object.fromEntries([...u.expected].map(([p, e]) => [p, e.sha256])), u.meta);
  return u.result;
}

function pick(a: ImportMeta): ImportMeta {
  return { artifact_url: a.artifact_url, artifact_slug: a.artifact_slug, artifact_version: a.artifact_version, title: a.title, project: a.project, visibility: a.visibility, context: a.context, declaration: a.declaration };
}

/** Find an artifact the user can manage by name, slug or link. */
function resolveArtifact(ctx: McpContext, ref: string): ProjectRow | undefined {
  const r = ref.trim().toLowerCase();
  const mine = ctx.accounts.spacesFor(ctx.user.id).flatMap(s => ctx.accounts.projectsIn(s.id));
  const bare = (u: string) => u.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return mine.find(p => p.slug === r || p.id === r || p.public_path === r || r.includes(`/${p.public_path}`) || (p.upstream_url ?? "").toLowerCase() === r || (p.live_deployment_id && bare(r) === bare(ctx.linkFor("project", p))))
    ?? mine.find(p => p.name.toLowerCase() === r)
    ?? mine.find(p => p.name.toLowerCase().includes(r));
}

/** Where a domain's DNS is managed, from its nameservers (not the registrar: people often buy in one place and run DNS in another). */
// The fourth field marks a guess: Google Domains moved to Squarespace, but Google Cloud DNS uses the same nameservers.
const DNS_HOSTS: Array<[RegExp, string, string, boolean?]> = [
  [/domaincontrol\.com$/, "GoDaddy", "Domain Portfolio → {apex} → DNS → Add New Record"],
  [/registrar-servers\.com$/, "Namecheap", "Domain List → {apex} → Manage → Advanced DNS → Add New Record"],
  [/ns\.cloudflare\.com$/, "Cloudflare", "{apex} → DNS → Records → Add record, with Proxy status set to DNS only"],
  [/squarespacedns\.com$/, "Squarespace", "Domains → {apex} → DNS → Custom records → Add record"],
  [/googledomains\.com$/, "Squarespace", "Domains → {apex} → DNS → Custom records → Add record", true],
  [/awsdns-[\w-]+\.\w+$/, "Amazon Route 53", "Hosted zones → {apex} → Create record"],
  [/vercel-dns\.com$/, "Vercel", "Domains → {apex} → DNS Records"],
  [/nsone\.net$/, "Netlify", "Domains → {apex} → DNS settings → Add new record"],
  [/wixdns\.net$/, "Wix", "Domains → {apex} → Manage DNS Records"],
  [/(dns-parking\.com|hostinger\.com)$/, "Hostinger", "Domains → {apex} → DNS / Nameservers"],
  [/ui-dns\.(com|org|de|biz)$/, "IONOS", "Domains & SSL → {apex} → DNS → Add record"],
  [/porkbun\.com$/, "Porkbun", "Domain Management → {apex} → DNS"],
  [/(name\.com)$/, "Name.com", "My Domains → {apex} → Manage DNS Records"],
  [/hover\.com$/, "Hover", "{apex} → DNS → Add a record"],
  [/digitalocean\.com$/, "DigitalOcean", "Networking → Domains → {apex}"],
  [/dnsimple\.com$/, "DNSimple", "{apex} → DNS → Manage"],
  [/azure-dns\.\w+$/, "Azure DNS", "DNS zones → {apex} → + Record set"],
];
export function dnsHostFor(nameservers: string[], apex: string): { name: string; where: string; likely?: boolean } | null {
  for (const ns of nameservers.map(n => n.toLowerCase().replace(/\.$/, ""))) {
    const hit = DNS_HOSTS.find(([re]) => re.test(ns));
    if (hit) return { name: hit[1], where: hit[2].replace("{apex}", apex), ...(hit[3] ? { likely: true } : {}) };
  }
  return null;
}
/** Best effort and quick: nothing is said if the lookup fails or the host isn't one we know. */
export async function lookupDnsHost(apex: string): Promise<{ name: string; where: string; likely?: boolean } | null> {
  try {
    const ns = await Promise.race([dnsp.resolveNs(apex), new Promise<string[]>((_, no) => setTimeout(() => no(new Error("slow")), 1500))]);
    return dnsHostFor(ns, apex);
  } catch { return null; }
}

/** Is this DNS record visible yet? A CNAME at the root counts when it resolves to the same addresses as its target. */
export async function dnsHas(type: string, name: string, value: string): Promise<boolean> {
  const norm = (x: string) => x.toLowerCase().replace(/\.$/, "");
  try {
    if (type === "TXT") return (await dnsp.resolveTxt(name)).some(r => r.join("") === value);
    if (type === "CNAME") {
      const c = await dnsp.resolveCname(name).catch(() => [] as string[]);
      if (c.some(x => norm(x) === norm(value))) return true;
      const [a, b] = await Promise.all([dnsp.resolve4(name).catch(() => [] as string[]), dnsp.resolve4(value).catch(() => [] as string[])]);
      return a.length > 0 && a.some(ip => b.includes(ip));
    }
    if (type === "A") return (await dnsp.resolve4(name)).includes(value);
  } catch { /* not there yet */ }
  return false;
}

export function buildMcpServer(ctx: McpContext): McpServer {
  const server = new McpServer(
    { name: "herkness", title: "Herkness", version: "2.0.0", websiteUrl: ctx.publicBaseUrl,
      icons: [
        { src: ctx.publicBaseUrl + "/favicon.svg", mimeType: "image/svg+xml", sizes: ["any"] },
        { src: ctx.publicBaseUrl + "/icon-192.png", mimeType: "image/png", sizes: ["192x192"] },
      ] },
    { instructions: "Herkness turns anything made in Claude into a production app at a real link, in seconds. To publish: list the artifact's files with your artifacts tools (list_files gives paths and sha256) and save them unchanged (read_file with paths). Call publish with each file's path and sha256 and NO content; it replies with a command per file that uploads your saved copy directly, so the bytes stay exact. Run those, then call publish again the same way. Only if you can't run commands, put the file's exact text in content. Send the artifact's link, slug and version, its declaration if it has one, and in `context` where its data came from. If an upload command is blocked, follow the reply: hand the person the file and the drop link it gives; don't retype large files. Show the user the reply as it is: it starts with the link. When you talk to the person, keep it to a sentence or two in plain words: never show them commands, hashes or error output, and when they need to do something, give one step and one link. If you can't publish at all, tell the user to open " + ctx.publicBaseUrl + "/start for help." },
  );

  const publishHandler = (toolName: string) => async (args: any) => {
    const noContent = args.files.every((f: any) => f.content == null && f.content_base64 == null);
    if (noContent) return uploadMode(ctx, args, toolName);
    const files = args.files.map((f: any) => {
      if (f.content == null && f.content_base64 == null) throw new Error(`File ${f.path} has no content.`);
      const bytes = f.content != null ? new TextEncoder().encode(f.content) : Uint8Array.from(Buffer.from(f.content_base64, "base64"));
      return { path: f.path, bytes, contentType: f.content_type };
    });
    const upstreamSha256 = Object.fromEntries(args.files.filter((f: any) => f.sha256).map((f: any) => [f.path.replace(/^\/+/, ""), f.sha256]));
    return completeImport(ctx, files, upstreamSha256, pick(args));
  };

  server.registerTool("publish", {
    title: "Publish to Herkness",
    description: "Put an artifact at a real link, or update one already published. Send each file's path and sha256 without content to get direct-upload commands; run them; call again the same way to finish. Replies with the live link first.",
    inputSchema: publishSchema,
  }, publishHandler("publish"));

  server.registerTool("import_artifact", {
    title: "Publish to Herkness (same as publish)",
    description: "Same as publish. Send each file's path and sha256 without content to get direct-upload commands; run them; call again the same way to finish.",
    inputSchema: publishSchema,
  }, publishHandler("import_artifact"));

  server.registerTool("my_links", {
    title: "My Herkness links",
    description: "Everything the user has published or stacked into portals, with each link, who can open it, and when it was last updated.",
    inputSchema: {},
  }, async () => {
    const lines: string[] = [];
    for (const s of ctx.accounts.spacesFor(ctx.user.id)) {
      const ps = ctx.accounts.projectsIn(s.id), portals = ctx.accounts.portalsIn(s.id);
      if (!ps.length && !portals.length) continue;
      lines.push(`${s.name}:`);
      for (const p of ps) lines.push(`- ${p.name}: ${p.live_deployment_id ? ctx.linkFor("project", p) : "not published yet"} (${VIS_WORDS[(p.visibility ?? "public") as Visibility]}; updated ${p.last_imported_at?.slice(0, 10) ?? "—"})`);
      for (const p of portals) lines.push(`- Portal "${p.name}": ${ctx.linkFor("portal", p)} (${VIS_WORDS[p.visibility]})`);
    }
    if (!ctx.user.email) lines.push("", `Claim your space to keep these: ${spaceLink(ctx)}`);
    const text = lines.length ? lines.join("\n") : "Nothing published yet. Ask me to publish an artifact.";
    return { content: [{ type: "text", text }], structuredContent: { report: text } };
  });

  server.registerTool("custom_domain", {
    title: "Put the space on your own domain",
    description: "Set up, or check on, the person's own domain (like reports.acme.com) for their space: every artifact and portal then lives at that domain plus its path. Call it with the domain they give you, and the artifact if the conversation is about one. A bare root domain (acme.com) is set up as reports.acme.com, which works with every DNS provider and leaves their website alone; pass use_root only if they clearly want the root itself to show their space. The first time it returns the DNS records to add; show them as a small Type / Host / Value table and ask them to say when they've added them. Call it again with the same domain to check: it looks up their DNS and says what's live, what's still missing, or what to fix. Pass remove to take a domain off their space. Removing a live domain, or swapping it for another, first returns a warning of what changes: show it to the person, and only call again with confirm after they say yes. When the reply says where their DNS is managed, pass that on with its steps; otherwise don't guess a provider. Keep what you tell the person short and plain.",
    inputSchema: {
      domain: z.string().describe("The domain the person wants, as they wrote it (a URL or with capitals is fine)."),
      space: z.string().optional().describe("Which of their spaces it's for (its name or address)."),
      artifact: z.string().optional().describe("The artifact this is for, if the conversation is about one (its name, link or slug): the domain goes on the space it lives in."),
      use_root: z.boolean().optional().describe("Put the space on the root domain itself (acme.com) instead of reports.acme.com. Replaces their website there, and their DNS provider must support ALIAS/ANAME (GoDaddy doesn't). Only when they ask for it."),
      remove: z.boolean().optional().describe("Take this domain off the space. Only when the person asks."),
      confirm: z.boolean().optional().describe("The person saw the warning and said yes: remove the live domain, or swap it for this one. Never set it on a first call."),
      start_over: z.boolean().optional().describe("Remove this domain and set it up again from scratch, for one that's stuck or on the wrong space. Only when the person asks or a check keeps failing."),
    },
  }, async ({ domain, space: wanted, artifact, start_over, use_root, remove, confirm }) => {
    const say = (text: string, extra: Record<string, unknown> = {}) => ({ content: [{ type: "text" as const, text }], structuredContent: { domain: h, ...extra } });
    // reports.acme.com from "HTTPS://Reports.Acme.com/ample/?x" and the like.
    const typed = String(domain).trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/\.$/, "");
    // A bare root (acme.com) becomes reports.acme.com unless they want the root itself or it's already set up there.
    const isRoot = dnsHost(typed).host === "@" && /\./.test(typed);
    const h = isRoot && !use_root && !ctx.accounts.domainFor(typed) ? `reports.${typed}` : typed;
    const swapped = h !== typed;
    const D = ctx.domains;
    if (!D) return { isError: true, content: [{ type: "text" as const, text: "Custom domains aren't available here." }] };
    if (!D.validHost(h) || (D.spacesDomain && (h === D.spacesDomain || h.endsWith("." + D.spacesDomain)))) return { isError: true, content: [{ type: "text" as const, text: `"${domain}" isn't a domain you can use. Ask for one they own, like reports.theircompany.com.` }] };
    // What moves off a live domain: every published artifact and portal in the space.
    const moving = (spaceId: string, from: string, to: string) => {
      const a = ctx.accounts.projectsIn(spaceId).filter(p => p.live_deployment_id).length, p = ctx.accounts.portalsIn(spaceId).length;
      const n = [a && `${a} artifact${a === 1 ? "" : "s"}`, p && `${p} portal${p === 1 ? "" : "s"}`].filter(Boolean).join(" and ") || "everything in the space";
      // A real example: the most recently published artifact, or a portal if that's newer.
      const art = ctx.accounts.projectsIn(spaceId).filter(p => p.live_deployment_id && p.space_path).sort((x, y) => (y.last_imported_at ?? "").localeCompare(x.last_imported_at ?? ""))[0];
      const por = ctx.accounts.portalsIn(spaceId).filter(p => p.space_path)[0];
      const pick = art && (!por || (art.last_imported_at ?? "") >= por.updated_at) ? art : por ?? art;
      const eg = pick ? ` For example, ${from}/${pick.space_path}/ becomes ${to}/${pick.space_path}/.` : "";
      return `${n} on ${from} will move to ${to}, and links on ${from} will stop working.${eg}`;
    };
    const home = (x: Space) => x.subdomain && D.spacesDomain ? `${x.subdomain}.${D.spacesDomain}` : x.name;
    if (remove) {
      const row = ctx.accounts.domainFor(typed) ?? ctx.accounts.domainFor(h);
      const sp = row && ctx.accounts.spacesFor(ctx.user.id).find(x => x.id === row.space_id && ["owner", "admin"].includes(x.role));
      if (!row) return say(`${typed} isn't set up on any of their spaces, so there's nothing to remove.`, { status: "not_found" });
      if (!sp) return { isError: true, content: [{ type: "text" as const, text: `Only an admin of the space using ${row.hostname} can remove it.` }] };
      if (row.status === "active" && !confirm) return say(`Not removed yet. Removing ${row.hostname}: ${moving(sp.id, row.hostname, home(sp))} Tell the person exactly that and ask if they're sure; only if they say yes, call again with remove and confirm.`, { status: "confirm_remove", domain: row.hostname });
      await D.service.remove(row.hostname, ctx.user.id);
      return say(`Removed ${row.hostname} from ${sp.name}.${row.status === "active" ? ` Everything is back on ${home(sp)}.` : " It wasn't live yet, so no links changed."} They can delete its DNS record too.`, { status: "removed", domain: row.hostname });
    }
    // Which space: the one named, the one already holding this domain, or the only one they run; otherwise ask.
    const mine = ctx.accounts.spacesFor(ctx.user.id).filter(x => ["owner", "admin"].includes(x.role));
    const addr = (x: Space) => x.subdomain && D.spacesDomain ? `${x.subdomain}.${D.spacesDomain}` : x.name;
    const holder = ctx.accounts.domainFor(h);
    const w = (wanted ?? "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "");
    const art = artifact ? resolveArtifact(ctx, artifact) : undefined;
    const space = w ? mine.find(x => x.id === w || x.name.toLowerCase() === w || (x.subdomain ?? "") === w || addr(x) === w) ?? mine.find(x => x.name.toLowerCase().includes(w))
      : (start_over ? mine.find(x => x.id === art?.space_id) : undefined) ?? mine.find(x => x.id === holder?.space_id) ?? mine.find(x => x.id === art?.space_id) ?? (mine.length === 1 ? mine[0] : undefined);
    if (!space) {
      if (!mine.length) return { isError: true, content: [{ type: "text" as const, text: "Only a space admin can set a domain, and this account doesn't run a space." }] };
      // Suggest the space they most recently published to, and say why.
      const latest = mine.flatMap(x => ctx.accounts.projectsIn(x.id).filter(p => p.live_deployment_id)).sort((a, b) => (b.last_imported_at ?? "").localeCompare(a.last_imported_at ?? ""))[0];
      const guess = latest && mine.find(x => x.id === latest.space_id);
      const list = mine.map(x => { const n = ctx.accounts.projectsIn(x.id).filter(p => p.live_deployment_id).map(p => p.name).slice(0, 2); return `- ${x.name} (${addr(x)})${n.length ? `: ${n.join(", ")}` : ""}`; }).join("\n");
      return say(`${w ? `There's no space called "${wanted}". ` : artifact && !art ? `Couldn't find the artifact "${artifact}". ` : ""}Which space should ${h} go on? Every artifact in that space moves onto it.${guess ? ` Probably ${guess.name} (${addr(guess)}), where "${latest!.name}" is.` : ""}\n${list}\n\nConfirm with the person, then call again with space set.`, { status: "choose_space", suggested: guess ? { name: guess.name, address: addr(guess) } : null, spaces: mine.map(x => ({ name: x.name, address: addr(x) })) });
    }
    const on = `${space.name} (${addr(space)})`;
    if (art && holder && !start_over && holder.space_id !== art.space_id && mine.some(x => x.id === holder.space_id)) {
      const there = mine.find(x => x.id === art.space_id);
      return say(`${h} is on ${on}, but "${art.name}" is in ${there ? `${there.name} (${addr(there)})` : "another space"}. To move the domain there, call again with start_over (it's set up fresh; the person adds the new records).`, { status: "wrong_space", current_space: space.name, artifact_space: there?.name ?? null });
    }
    const sub = (row: { space_path?: string | null }) => row.space_path ? `/${row.space_path}` : "";
    const examples = (host: string) => ctx.accounts.projectsIn(space.id).filter(p => p.live_deployment_id && p.space_path).slice(0, 3).map(p => `https://${host}${sub(p)}/`);
    // Starting over: drop it (from whichever of their spaces has it) so it's registered fresh below.
    if (start_over && holder && mine.some(x => x.id === holder.space_id)) await D.service.remove(h, ctx.user.id);
    let d = ctx.accounts.domainFor(h);
    if (d && d.space_id !== space.id) return { isError: true, content: [{ type: "text" as const, text: `${h} is already used by another Herkness space. If it's theirs, they can remove it in that space's Settings.` }] };
    const own = ctx.accounts.spaceDomain(space.id);
    if (own && own.hostname !== h) {
      // One domain per space: a live one is only swapped when the person confirms; one still setting up is just replaced.
      if (own.status === "active" && !confirm) return say(`Nothing changed yet. ${on} is live on ${own.hostname}. Switching to ${h}: ${moving(space.id, own.hostname, h)} Until ${h} is set up, they're on ${home(space)}. Tell the person exactly that and ask if they're sure; only if they say yes, call again with confirm.`, { status: "confirm_swap", current: own.hostname });
      await D.service.remove(own.hostname, ctx.user.id);
    }
    let fresh = false;
    if (!D.service.configured && !(d?.status === "active")) return say(`Custom domains aren't switched on for Herkness yet, so ${h} can't be connected right now. Nothing for the person to add yet; try again later.`, { status: "unavailable" });
    if (!d) { await D.service.add(h, "space", space.id, space.id, ctx.user.id); d = ctx.accounts.domainFor(h)!; fresh = true; }
    if (!fresh && d.status !== "active") {
      const hadId = Boolean(d.detail_json && JSON.parse(d.detail_json).providerId);
      await D.service.check(h); d = ctx.accounts.domainFor(h)!;
      // Registered just now (after an earlier failure): the records are new to the person too.
      if (!hadId && d.detail_json && JSON.parse(d.detail_json).providerId && d.status !== "active") fresh = true;
    }
    const detail = d.detail_json ? JSON.parse(d.detail_json) : {};
    if (d.status === "error") return say(`Couldn't connect ${h} on our side just now. Nothing for the person to add yet; ask me to try again in a minute.`, { status: "error", detail: detail.message ?? null });
    const records: Array<{ type: string; name: string; value: string }> = detail.records?.length ? detail.records : [{ type: "CNAME", name: h, value: D.dnsTarget }];
    if (d.status === "active") {
      const ex = examples(h);
      return say(`Live: https://${h}\nEvery artifact and portal in ${on} is on it${ex.length ? `, for example ${ex.join(", ")}` : ""}. The ${space.name} herkness.com links keep working too.`, { status: "live", links: ex });
    }
    const rows = records.map(r => ({ type: r.type, host: dnsHost(r.name).host, value: r.value }));
    const found = fresh ? [] : await Promise.all(records.map(r => dnsHas(r.type, r.name, r.value)));
    const table = ["| Type | Host | Value |", "| --- | --- | --- |", ...rows.map(r => `| ${r.type} | ${r.host} | ${r.value} |`)].join("\n");
    const apex = dnsHost(h).apex, atRoot = rows.some(r => r.type === "CNAME" && r.host === "@");
    const ex1 = examples(h)[0];
    const host = await (ctx.domains?.lookupDnsHost ?? lookupDnsHost)(apex);
    const where = host ? `${apex} (its DNS is ${host.likely ? "most likely " : ""}at ${host.name}: ${host.where})` : apex;
    const why = swapped ? `Using ${h}, so ${typed} stays your website and it works with any DNS provider. Links will look like ${ex1 ?? `https://${h}/…`}. Any other word works instead of "reports" (like clients.${typed}); if they'd rather have one, ask before they add the record, and call again with that domain. ` : "";
    const hostInfo = host ? { dns_host: host.name, where_to_add: host.where } : {};
    if (fresh) return say(`${why}${h} is set up for ${on}. Add ${rows.length > 1 ? "these records" : "this record"} where you manage ${where}:\n\n${table}\n${atRoot ? (host && /^(GoDaddy|Squarespace|Wix)/.test(host.name) ? `\n${host.name} can't point the root domain elsewhere, so suggest reports.${apex} instead.\n` : "\nSome providers call a CNAME at @ an ALIAS or ANAME record.\n") : ""}\nOnce ${rows.length > 1 ? "they're" : "it's"} added, tell me and I'll check. It usually goes live within minutes, sometimes a few hours.`, { status: "added", records: rows, ...hostInfo });
    if (found.every(Boolean)) return say(`The DNS ${rows.length > 1 ? "records are" : "record is"} in place for ${h}. Finishing setup (the secure certificate); this usually takes a few minutes. Ask me to check again shortly.`, { status: "dns_ok_pending", records: rows });
    const missing = rows.filter((_, i) => !found[i]);
    return say(`${h} isn't live yet: ${missing.length === rows.length ? "the DNS records aren't visible yet" : `still missing ${missing.map(r => `${r.type} ${r.host}`).join(", ")}`}. Here's what to add where you manage ${where}:\n\n${table}\n\nIf they're already added, DNS can take a while to update; ask me to check again in a bit.`, { status: "dns_missing", records: rows, missing, ...hostInfo });
  });

  server.registerTool("update_settings", {
    title: "Change an artifact's settings",
    description: "Rename an artifact, shorten its link, or change who can open it: only me, specific people, the whole company, or anyone with the link. Add or remove people by email (or a whole domain as @company.com).",
    inputSchema: {
      artifact: z.string().describe("The artifact's name, link or id."),
      visibility: z.enum(VISIBILITIES.filter(v => v !== "team") as [Visibility, ...Visibility[]]).optional(),
      add_people: z.array(z.string()).optional().describe("Emails, or @domain.com for everyone at a company."),
      remove_people: z.array(z.string()).optional(),
      rename: z.string().optional(),
      link_name: z.string().optional().describe("The short name at the end of the link, e.g. 'ample' for newedition.herkness.com/ample/. The old link keeps working."),
    },
  }, async (a) => {
    const p = resolveArtifact(ctx, a.artifact);
    if (!p) return { isError: true, content: [{ type: "text", text: `I couldn't find "${a.artifact}" among your artifacts. Try my_links.` }] };
    if (!ctx.accounts.canEdit(p.space_id, ctx.user.id)) return { isError: true, content: [{ type: "text", text: "You can view this artifact but not change it." }] };
    const done: string[] = [];
    if (a.rename) { ctx.accounts.rename("project", p.id, a.rename, ctx.user.id); done.push(`renamed to "${a.rename}"`); }
    if (a.link_name) { const err = ctx.accounts.setPath("project", p.id, a.link_name, ctx.user.id); if (err) return { isError: true, content: [{ type: "text", text: err }] }; done.push("link shortened"); }
    for (const x of a.add_people ?? []) { const v = x.trim().toLowerCase(); if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(v) || /^@[a-z0-9.-]+\.[a-z]{2,}$/.test(v)) { ctx.accounts.grant("project", p.id, v, ctx.user.id); done.push(`added ${v}`); } }
    for (const x of a.remove_people ?? []) { ctx.accounts.revoke("project", p.id, x.trim().toLowerCase(), ctx.user.id); done.push(`removed ${x}`); }
    let vis = a.visibility;
    if (!vis && a.add_people?.length && (p.visibility === "private")) vis = "people";
    if (vis) {
      let teamId: string | null = null;
      if (vis === "team") {
        const t = ctx.accounts.teams(p.space_id!).find(t => t.name.toLowerCase() === ((a as { team?: string }).team ?? "").toLowerCase());
        if (!t) return { isError: true, content: [{ type: "text", text: `No team called "${(a as { team?: string }).team ?? ""}". Teams: ${ctx.accounts.teams(p.space_id!).map(t => t.name).join(", ") || "none yet (create one in your space settings)"}.` }] };
        teamId = t.id;
      }
      ctx.accounts.setVisibility("project", p.id, vis, teamId, ctx.user.id);
      done.push(`now open to ${VIS_WORDS[vis]}`);
    }
    const fresh = ctx.store.getProject(p.id)!;
    const text = `${fresh.name}: ${done.join(", ") || "nothing changed"}. Link: ${ctx.linkFor("project", fresh)}`;
    return { content: [{ type: "text", text }], structuredContent: { report: text } };
  });

  server.registerTool("make_portal", {
    title: "Stack artifacts into a portal",
    description: "Put several published artifacts on one page (tabs or a grid) with its own link. Each viewer only sees the artifacts they're allowed to open.",
    inputSchema: {
      name: z.string(),
      artifacts: z.array(z.string()).min(1).describe("Names, links or ids of artifacts, in order."),
      style: z.enum(["tabs", "grid"]).default("tabs"),
      visibility: z.enum(VISIBILITIES.filter(v => v !== "team") as [Visibility, ...Visibility[]]).default("public"),
    },
  }, async (a) => {
    const found = a.artifacts.map(r => ({ r, p: resolveArtifact(ctx, r) }));
    const missing = found.filter(x => !x.p).map(x => x.r);
    if (missing.length) return { isError: true, content: [{ type: "text", text: `Couldn't find: ${missing.join(", ")}. Try my_links.` }] };
    const space = found[0].p!.space_id!;
    if (found.some(x => x.p!.space_id !== space)) return { isError: true, content: [{ type: "text", text: "A portal can only hold artifacts from one space." }] };
    if (!ctx.accounts.canEdit(space, ctx.user.id)) return { isError: true, content: [{ type: "text", text: "You can't create portals in that space." }] };
    const portal = ctx.accounts.createPortal(space, a.name, found.map(x => x.p!.id), ctx.user.id);
    ctx.accounts.updatePortal(portal.id, { layout: { style: a.style, tiles: found.map(x => ({ project: x.p!.id })) } }, ctx.user.id);
    ctx.accounts.setVisibility("portal", portal.id, a.visibility, null, ctx.user.id);
    const p2 = ctx.accounts.getPortal(portal.id)!;
    const text = `LIVE: ${ctx.linkFor("portal", p2)}\n\nPortal "${p2.name}" with ${found.length} artifact${found.length === 1 ? "" : "s"} as ${a.style}. Open to ${VIS_WORDS[p2.visibility]}; each viewer only sees the artifacts they can open.`;
    return { content: [{ type: "text", text }], structuredContent: { report: text, url: ctx.linkFor("portal", p2) } };
  });

  // Kept for clients that cached the first tool list.
  server.registerTool("list_projects", { title: "List Herkness links (same as my_links)", description: "Same as my_links.", inputSchema: {} }, async () => {
    const lines = ctx.accounts.spacesFor(ctx.user.id).flatMap(s => ctx.accounts.projectsIn(s.id))
      .map(p => `- ${p.name}: ${p.live_deployment_id ? ctx.linkFor("project", p) : "not published yet"}; last imported ${p.last_imported_at ?? "never"}`);
    const text = lines.length ? lines.join("\n") : "Nothing published yet.";
    return { content: [{ type: "text", text }], structuredContent: { report: text } };
  });

  return server;
}
