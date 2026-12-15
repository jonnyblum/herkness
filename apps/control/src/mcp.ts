// The assignlink MCP server: what a user's assistant (Claude, and later others) calls
// to hand us an artifact. The assistant reads the artifact with its own tools, as the user,
// and passes us the exact bytes plus the source's own identifiers and hashes so we can verify them.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import type { Store } from "../../../packages/core/src/store.ts";
import { claudeAdapter } from "../../../packages/sources/src/claude.ts";
import { analyzeHtml } from "../../../packages/analyzer/src/html.ts";

export interface PendingUpload {
  id: string;
  expiresAt: number;
  meta: { artifact_url?: string; artifact_slug?: string; artifact_version?: string; title?: string; project?: string };
  expected: Map<string, { sha256: string; size: number; contentType?: string }>;
  received: Map<string, Uint8Array>;
}

export interface McpContext {
  store: Store;
  userId: string;
  publicBaseUrl: string;
  uploads: Map<string, PendingUpload>;
}

export const UPLOAD_TTL_MS = 15 * 60 * 1000;

const FileSchema = z.object({
  path: z.string().describe("Served path, e.g. index.html"),
  content: z.string().optional().describe("The file's exact text. Use for text files."),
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

  const r = ctx.store.importSource(acquired, { projectSlug: args.project, analysis });
  if (r.hashMismatches.length) {
    const lines = r.hashMismatches.map(m => `- ${m.path}: received ${m.ours.slice(0, 12)}…, source says ${m.upstream.slice(0, 12)}…`);
    return { isError: true, content: [{ type: "text", text: `Nothing was imported: the bytes received don't match the source's own hashes, so something changed them in transit.\n${lines.join("\n")}\nRead the files again and send them unchanged.` }] };
  }

  const verified = Object.keys(upstreamSha256).length;
  const report = [
    r.created ? `Created project "${r.project.name}" (${r.project.slug}).` : `Added version ${r.seq} to "${r.project.name}" (${r.project.slug}).`,
    r.unchanged ? "These bytes are identical to the previous version: nothing changed upstream." : "",
    `Received ${acquired.files.length} file${acquired.files.length === 1 ? "" : "s"}, ${acquired.files.reduce((n, f) => n + f.bytes.byteLength, 0).toLocaleString("en-US")} bytes. ${verified ? `${verified} checked against the source's hashes: intact.` : "No source hashes were sent, so integrity wasn't checked."}`,
    "",
    analysis ? `What I found: ${analysis.summary}` : `Format: ${acquired.format}. Detailed analysis for this format isn't available yet.`,
    ...(analysis?.findings.map(f => `${f.level === "block" ? "BLOCKING: " : f.level === "warn" ? "Review: " : "- "}${f.text}`) ?? []),
    "",
    `Next: build a staging deployment, check it renders the same as this source, then publish behind a magic-link login. Project id: ${r.project.slug}. Use list_projects to see every project and when it was last imported.`,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "");
  return {
    content: [{ type: "text", text: report.join("\n") }],
    structuredContent: { project: r.project.slug, sourceVersion: r.sourceVersionId, seq: r.seq, created: r.created, unchanged: r.unchanged, summary: analysis?.summary ?? null },
  };
}

export function buildMcpServer(ctx: McpContext): McpServer {
  const server = new McpServer(
    { name: "assignlink", version: "0.1.0" },
    { instructions: "assignlink hosts artifacts as real applications at the user's own domain, behind a login. To publish a Claude artifact: list its files with your artifacts tools (list_files gives paths and sha256) and save them unchanged (read_file with paths). If you can run shell commands, use begin_import, upload each saved file with the curl command it returns, then call finish_import: the bytes never pass through you, which is faster and exact. If you can't run commands, call import_artifact with each file's exact contents instead. Always send the artifact's slug, version and link, and each file's sha256 from list_files. Then show the user the report you get back." },
  );

  server.registerTool(
    "import_artifact",
    {
      title: "Import an artifact into assignlink",
      description: "Send the exact files of an artifact to assignlink. The first import creates a project; later imports of the same artifact add a new version to it. Returns a plain-language report of what was found and what happens next.",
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
    "begin_import",
    {
      title: "Start an import by direct upload",
      description: "For assistants that can run shell commands. Declare the files (path, sha256, size) and get a single-use upload URL and curl command for each. Upload every file unchanged, then call finish_import. Uploads expire after 15 minutes.",
      inputSchema: {
        source: z.enum(["claude"]).default("claude"),
        artifact_url: z.string().optional(),
        artifact_slug: z.string().optional(),
        artifact_version: z.string().optional(),
        title: z.string().optional(),
        project: z.string().optional(),
        files: z.array(z.object({
          path: z.string(),
          sha256: z.string().regex(/^[0-9a-fA-F]{64}$/).describe("sha256 the source reports for this file"),
          size: z.number().int().nonnegative().describe("Size in bytes"),
          content_type: z.string().optional(),
        })).min(1).max(256),
      },
    },
    async (args) => {
      for (const [id, u] of ctx.uploads) if (u.expiresAt < Date.now()) ctx.uploads.delete(id);
      const id = randomBytes(32).toString("base64url");
      const expected = new Map(args.files.map(f => [f.path.replace(/^\/+/, ""), { sha256: f.sha256.toLowerCase(), size: f.size, contentType: f.content_type }]));
      ctx.uploads.set(id, { id, expiresAt: Date.now() + UPLOAD_TTL_MS, received: new Map(), expected,
        meta: { artifact_url: args.artifact_url, artifact_slug: args.artifact_slug, artifact_version: args.artifact_version, title: args.title, project: args.project } });
      const lines = [...expected.keys()].map(p => {
        const url = `${ctx.publicBaseUrl}/upload/${id}/${p.split("/").map(encodeURIComponent).join("/")}`;
        return `curl -sS --fail-with-body -X PUT --data-binary @<saved copy of ${p}> -H 'content-type: application/octet-stream' '${url}'`;
      });
      return {
        content: [{ type: "text", text: `Upload id: ${id}\nRun one command per file, with the path to your saved copy in place of <...>. Each returns "ok" with the sha256 it received. Then call finish_import with this upload id.\n\n${lines.join("\n")}` }],
        structuredContent: { upload_id: id, expires_in_seconds: UPLOAD_TTL_MS / 1000, files: [...expected.keys()] },
      };
    },
  );

  server.registerTool(
    "finish_import",
    {
      title: "Finish an import started with begin_import",
      description: "Call after every file was uploaded. Checks each file against the declared sha256 and returns the same report as import_artifact.",
      inputSchema: { upload_id: z.string() },
    },
    async ({ upload_id }) => {
      const u = ctx.uploads.get(upload_id);
      if (!u || u.expiresAt < Date.now()) return { isError: true, content: [{ type: "text", text: "That upload id is unknown or expired. Start again with begin_import." }] };
      const missing = [...u.expected.keys()].filter(p => !u.received.has(p));
      if (missing.length) return { isError: true, content: [{ type: "text", text: `Still waiting for: ${missing.join(", ")}. Upload them, then call finish_import again.` }] };
      ctx.uploads.delete(upload_id);
      const files = [...u.received].map(([path, bytes]) => ({ path, bytes, contentType: u.expected.get(path)!.contentType }));
      const upstream = Object.fromEntries([...u.expected].map(([p, e]) => [p, e.sha256]));
      return completeImport(ctx, files, upstream, u.meta);
    },
  );

  server.registerTool(
    "list_projects",
    { title: "List assignlink projects", description: "The user's assignlink projects, with when each was last imported.", inputSchema: {} },
    async () => {
      const rows = ctx.store.listProjects();
      const text = rows.length
        ? rows.map(p => `- ${p.name} (${p.slug}), source ${p.source_kind}${p.upstream_url ? ` ${p.upstream_url}` : ""}, last imported ${p.last_imported_at ?? "never"}`).join("\n")
        : "No projects yet.";
      return { content: [{ type: "text", text }] };
    },
  );

  return server;
}
