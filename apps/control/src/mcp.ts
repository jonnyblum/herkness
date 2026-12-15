// The assignlink MCP server: what a user's assistant (Claude, and later others) calls
// to hand us an artifact. The assistant reads the artifact with its own tools, as the user,
// and passes us the exact bytes plus the source's own identifiers and hashes so we can verify them.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Store } from "../../../packages/core/src/store.ts";
import { claudeAdapter } from "../../../packages/sources/src/claude.ts";
import { analyzeHtml } from "../../../packages/analyzer/src/html.ts";

export interface McpContext { store: Store; userId: string; publicBaseUrl: string }

const FileSchema = z.object({
  path: z.string().describe("Served path, e.g. index.html"),
  content: z.string().optional().describe("The file's exact text. Use for text files."),
  content_base64: z.string().optional().describe("The file's exact bytes, base64. Use for binary files."),
  content_type: z.string().optional(),
  sha256: z.string().optional().describe("The sha256 the source reports for this file, so we can check we received it intact."),
});

export function buildMcpServer(ctx: McpContext): McpServer {
  const server = new McpServer(
    { name: "assignlink", version: "0.1.0" },
    { instructions: "assignlink hosts artifacts as real applications at the user's own domain, behind a login. To publish a Claude artifact: read its files with your artifacts tools (list_files for paths and sha256, then read_file), and call import_artifact with every file's exact contents, the artifact's slug, version and link, and each file's sha256. Send the bytes unchanged: no reformatting, no summarising, no truncation. Then show the user the report that import_artifact returns." },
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
