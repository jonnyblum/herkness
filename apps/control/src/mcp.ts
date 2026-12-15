// The assignlink MCP server: what a user's assistant (Claude, and later others) calls
// to hand us an artifact. The assistant reads the artifact with its own tools, as the user,
// and passes us the exact bytes plus the source's own identifiers and hashes so we can verify them.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { randomBytes, createHash } from "node:crypto";
import type { Store } from "../../../packages/core/src/store.ts";
import { claudeAdapter } from "../../../packages/sources/src/claude.ts";
import { analyzeHtml } from "../../../packages/analyzer/src/html.ts";
import { stageVerifyMaybePromote } from "./deploy.ts";

export interface PendingUpload {
  id: string;
  fingerprint: string;
  expiresAt: number;
  meta: { artifact_url?: string; artifact_slug?: string; artifact_version?: string; title?: string; project?: string };
  expected: Map<string, { sha256: string; contentType?: string }>;
  received: Map<string, Uint8Array>;
}

export interface McpContext {
  store: Store;
  userId: string;
  publicBaseUrl: string;
  uploads: Map<string, PendingUpload>;
  /** Public link for a project, if it has one. */
  linkFor?: (p: import("../../../packages/core/src/store.ts").ProjectRow) => string | undefined;
}

export const UPLOAD_TTL_MS = 15 * 60 * 1000;

const FileSchema = z.object({
  path: z.string().describe("Served path, e.g. index.html"),
  content: z.string().optional().describe("Leave out to upload the file directly (recommended): you get a curl command for it. Only if you cannot run commands: the file's exact text."),
  content_base64: z.string().optional().describe("The file's exact bytes, base64. Use for binary files."),
  content_type: z.string().optional(),
  sha256: z.string().optional().describe("The sha256 the source reports for this file, so we can check we received it intact."),
});


type ImportMeta = PendingUpload["meta"];
type FileIn = { path: string; bytes: Uint8Array; contentType?: string };

async function completeImport(ctx: McpContext, files: FileIn[], upstreamSha256: Record<string, string>, args: ImportMeta) {

  const acquired = await claudeAdapter.acquire(
    { type: "mcp-push", files, upstreamId: args.artifact_slug, upstreamVersion: args.artifact_version, upstreamSha256 },
    { userId: ctx.userId, upstreamUrl: args.artifact_url, title: args.title },
  );

  const index = acquired.files.find(f => f.path === "index.html") ?? acquired.files[0];
  const analysis = acquired.format === "html-document" || acquired.format === "static-site"
    ? analyzeHtml(new TextDecoder().decode(index.bytes)) : undefined;

  // A project id the caller remembers may no longer exist; fall back to matching by the artifact's own id, and say so.
  const unknownProject = args.project && !ctx.store.getProject(args.project) ? args.project : undefined;
  const r = ctx.store.importSource(acquired, { projectSlug: unknownProject ? undefined : args.project, analysis });
  if (r.hashMismatches.length) {
    const lines = r.hashMismatches.map(m => `- ${m.path}: received ${m.ours.slice(0, 12)}…, source says ${m.upstream.slice(0, 12)}…`);
    return { isError: true, content: [{ type: "text", text: `Nothing was imported: the bytes received don't match the source's own hashes, so something changed them in transit.\n${lines.join("\n")}\nRead the files again and send them unchanged.` }] };
  }

  // Build, render-check, and (for a project that's already live) publish automatically if nothing
  // changed that a person should look at. Deterministic: no model calls.
  let outcome: Awaited<ReturnType<typeof stageVerifyMaybePromote>> | undefined;
  let stageError = "";
  if (!r.unchanged || !r.project.live_deployment_id) {
    try { outcome = await stageVerifyMaybePromote(ctx.store, r.project.id, ctx.userId, r.sourceVersionId); } catch (e) { stageError = (e as Error).message; }
  }
  const staged = outcome?.deployment;
  const consoleUrl = `${ctx.publicBaseUrl}/console/p/${r.project.slug}`;
  const verified = Object.keys(upstreamSha256).length;
  const report = [
    r.created ? `Created project "${r.project.name}" (${r.project.slug}).` : `Added version ${r.seq} to "${r.project.name}" (${r.project.slug}).`,
    unknownProject ? `There's no project "${unknownProject}" any more; matched this artifact by its own id instead. Use "${r.project.slug}" from now on.` : "",
    r.unchanged ? "These bytes are identical to the previous version: nothing changed upstream." : "",
    `Received ${acquired.files.length} file${acquired.files.length === 1 ? "" : "s"}, ${acquired.files.reduce((n, f) => n + f.bytes.byteLength, 0).toLocaleString("en-US")} bytes. ${verified ? `${verified} checked against the source's hashes: intact.` : "No source hashes were sent, so integrity wasn't checked."}`,
    "",
    analysis ? `What I found: ${analysis.summary}` : `Format: ${acquired.format}. Detailed analysis for this format isn't available yet.`,
    ...(analysis?.findings.map(f => `${f.level === "block" ? "BLOCKING: " : f.level === "warn" ? "Review: " : "- "}${f.text}`) ?? []),
    "",
    ...renderOutcome(outcome, stageError, consoleUrl, ctx.linkFor?.(ctx.store.getProject(r.project.id)!)),
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "");
  return {
    content: [{ type: "text", text: report.join("\n") }],
    structuredContent: { report: report.join("\n"), project: r.project.slug, sourceVersion: r.sourceVersionId, seq: r.seq, created: r.created, unchanged: r.unchanged, deployment: staged?.id ?? null, verification: outcome?.report?.status ?? null, published: outcome?.promoted ?? false, url: ctx.linkFor?.(ctx.store.getProject(r.project.id)!) ?? null, console: consoleUrl, summary: analysis?.summary ?? null },
  };
}

type ImportArgs = ImportMeta & { files: Array<{ path: string; sha256?: string; content_type?: string }> };

/** Direct upload, inside import_artifact so clients with an old tool list can use it:
 *  call without contents -> get curl commands; upload; call again the same way -> import. */
function uploadMode(ctx: McpContext, args: ImportArgs) {
  const missingHash = args.files.filter(f => !f.sha256 || !/^[0-9a-fA-F]{64}$/.test(f.sha256)).map(f => f.path);
  if (missingHash.length) return { isError: true, content: [{ type: "text" as const, text: `To upload directly, send each file's sha256 (from list_files). Missing for: ${missingHash.join(", ")}.` }] };

  for (const [id, u] of ctx.uploads) if (u.expiresAt < Date.now()) ctx.uploads.delete(id);
  const expected = new Map(args.files.map(f => [f.path.replace(/^\/+/, ""), { sha256: f.sha256!.toLowerCase(), contentType: f.content_type }]));
  // The same declaration (artifact + exact file set) finds the same pending upload.
  const fingerprint = createHash("sha256").update(JSON.stringify([args.artifact_slug ?? "", args.project ?? "", [...expected].sort()])).digest("hex");
  let u = [...ctx.uploads.values()].find(x => x.fingerprint === fingerprint);

  if (u && [...u.expected.keys()].every(p => u!.received.has(p))) {
    ctx.uploads.delete(u.id);
    const files = [...u.received].map(([path, bytes]) => ({ path, bytes, contentType: u!.expected.get(path)!.contentType }));
    return completeImport(ctx, files, Object.fromEntries([...u.expected].map(([p, e]) => [p, e.sha256])), u.meta);
  }
  if (!u) {
    u = { id: randomBytes(32).toString("base64url"), fingerprint, expiresAt: Date.now() + UPLOAD_TTL_MS, expected, received: new Map(),
      meta: { artifact_url: args.artifact_url, artifact_slug: args.artifact_slug, artifact_version: args.artifact_version, title: args.title, project: args.project } };
    ctx.uploads.set(u.id, u);
  }
  const pending = [...u.expected.keys()].filter(p => !u!.received.has(p));
  const cmds = pending.map(p => `curl -sS --fail-with-body -X PUT --data-binary @'<your saved copy of ${p}>' '${ctx.publicBaseUrl}/upload/${u!.id}/${p.split("/").map(encodeURIComponent).join("/")}'`);
  return {
    content: [{ type: "text" as const, text: [
      `Nothing is imported yet. Upload ${pending.length === 1 ? "this file" : `these ${pending.length} files`} directly, replacing <...> with the path to your saved, unchanged copy. Each command prints "ok" and the sha256 received; a changed file is refused.`,
      "", ...cmds, "",
      "Then call import_artifact again with exactly the same arguments (paths and sha256, no content) to finish. The upload links work once and expire in 15 minutes.",
    ].join("\n") }],
    // Some clients show only structuredContent, so it carries the instructions too.
    structuredContent: {
      status: "awaiting_upload", pending, expires_in_seconds: Math.round((u.expiresAt - Date.now()) / 1000),
      upload_commands: cmds,
      next: "Run each upload command with the path to your saved, unchanged copy in place of <...>, then call import_artifact again with exactly the same arguments (paths and sha256, no content) to finish.",
    },
  };
}

function renderOutcome(o: Awaited<ReturnType<typeof stageVerifyMaybePromote>> | undefined, stageError: string, consoleUrl: string, link?: string): string[] {
  if (!o) return [stageError ? `Couldn't build a deployment: ${stageError}` : `Nothing new to build.${link ? ` Live at ${link}` : ""} Project: ${consoleUrl}`];
  const lines = [`Built deployment ${o.deployment.id}.`];
  if (o.verifyError) lines.push(`Render check didn't complete (${o.verifyError}). Nothing was published.`);
  else if (o.report) {
    lines.push(`Render check against ${o.report.reference}: ${o.report.summary}`);
    for (const c of o.report.changes.slice(0, 5)) lines.push(`- ${c}`);
    for (const n of (o.report.notes ?? []).slice(0, 3)) if (!o.report.summary.includes(n)) lines.push(`- Note: ${n}`);
    for (const pr of o.report.problems.slice(0, 5)) lines.push(`- Problem: ${pr}`);
  }
  if (o.promoted) {
    lines.push(o.wasLive ? "It matched, so it's now live. The previous version is kept for instant rollback." : "It matched the original, so it's published.");
    if (link) lines.unshift(`LIVE: ${link}`);
  }
  else if (o.wasLive) lines.push(o.report?.status === "fail" ? "The live version was left as it was." : "Held for your OK before it replaces the live version.");
  else lines.push("Not published yet: the first publish is yours. Preview it, choose who can open it, and publish:");
  lines.push(consoleUrl);
  return lines;
}

export function buildMcpServer(ctx: McpContext): McpServer {
  const server = new McpServer(
    { name: "assignlink", version: "0.1.0" },
    { instructions: "assignlink hosts artifacts as real applications at the user's own domain, behind a login. To publish a Claude artifact: list its files with your artifacts tools (list_files gives paths and sha256) and save them unchanged (read_file with paths). Then call import_artifact with each file's path and sha256 and NO content: it answers with a curl command per file that uploads your saved copy directly, so the bytes never pass through you. Run those commands, then call import_artifact again exactly the same way to finish. Only if you cannot run commands, put each file's exact text in content instead. Always send the artifact's slug, version and link. Show the user the report you get back." },
  );

  server.registerTool(
    "import_artifact",
    {
      title: "Import an artifact into assignlink",
      description: "Publish an artifact's exact files to assignlink. Send each file's path and sha256 without content to get direct-upload commands; run them, then call this again the same way to finish. The first import creates a project; later imports of the same artifact add a version. Returns a plain-language report.",
      inputSchema: {
        source: z.enum(["claude"]).default("claude").describe("Where the artifact was made."),
        artifact_url: z.string().optional().describe("The artifact's link, e.g. https://claude.ai/artifact/..."),
        artifact_slug: z.string().optional().describe("The artifact's stable id in its source (for Claude: the slug UUID)."),
        artifact_version: z.string().optional().describe("The source's version id for these bytes."),
        title: z.string().optional(),
        project: z.string().optional().describe("Existing assignlink project slug to add this version to. Omit to match by artifact id or create a new project."),
        files: z.array(FileSchema).min(1),
      },
    },
    async (args) => {
      const noContent = args.files.every(f => f.content == null && f.content_base64 == null);
      if (noContent) return uploadMode(ctx, args);
      const files = args.files.map(f => {
        if (f.content == null && f.content_base64 == null) throw new Error(`File ${f.path} has no content.`);
        const bytes = f.content != null ? new TextEncoder().encode(f.content) : Uint8Array.from(Buffer.from(f.content_base64!, "base64"));
        return { path: f.path, bytes, contentType: f.content_type };
      });
      const upstreamSha256 = Object.fromEntries(args.files.filter(f => f.sha256).map(f => [f.path.replace(/^\/+/, ""), f.sha256!]));
      return completeImport(ctx, files, upstreamSha256, args);
    },
  );

  server.registerTool(
    "list_projects",
    { title: "List assignlink projects", description: "The user's assignlink projects, with when each was last imported.", inputSchema: {} },
    async () => {
      const rows = ctx.store.listProjects();
      const text = rows.length
        ? rows.map(p => `- ${p.name}: ${p.live_deployment_id ? `live${ctx.linkFor?.(p) ? ` at ${ctx.linkFor(p)}` : ""}` : "not published"}${ctx.store.listDomains(p.id).length ? ` at ${ctx.store.listDomains(p.id).map(d => "https://" + d).join(", ")}` : ""}; last imported ${p.last_imported_at ?? "never"}. Console: ${ctx.publicBaseUrl}/console/p/${p.slug}`).join("\n")
        : "No projects yet.";
      return { content: [{ type: "text", text }] };
    },
  );

  return server;
}
