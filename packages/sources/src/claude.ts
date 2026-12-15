// Claude artifacts.
// We cannot fetch a claude.ai link ourselves (see docs/findings/002). The bytes arrive either
// pushed by the user's own Claude through our MCP tool, or as a file/paste. A claude.ai link is
// still parsed, to identify which artifact (and so which project) the bytes belong to.

import { sha256 } from "../../core/src/store.ts";
import type { AcquireInput, AcquiredSource, SourceAdapter, SourceFile } from "../../core/src/source.ts";

const LINK_RE = /^https:\/\/(?:claude\.ai\/(?:code\/)?(?:public\/)?artifacts?\/|claude\.site\/artifacts\/)([A-Za-z0-9-]+)/;

/** The id in a Claude artifact link: a short public id or the artifact's UUID slug. */
export function parseClaudeLink(url: string): string | undefined {
  return url.match(LINK_RE)?.[1];
}

function contentTypeFor(path: string, given?: string): string {
  if (given) return given;
  if (/\.html?$/i.test(path)) return "text/html";
  if (/\.md$/i.test(path)) return "text/markdown";
  if (/\.(jsx|tsx|js)$/i.test(path)) return "text/javascript";
  if (/\.css$/i.test(path)) return "text/css";
  return "application/octet-stream";
}

function detectFormat(files: SourceFile[]): AcquiredSource["format"] {
  const index = files.find(f => f.path === "index.html") ?? (files.length === 1 ? files[0] : undefined);
  if (!index) return files.length > 1 ? "static-site" : "unknown";
  const head = new TextDecoder().decode(index.bytes.slice(0, 4096)).trimStart().toLowerCase();
  if (head.startsWith("<!doctype html") || head.startsWith("<html")) return files.length > 1 ? "static-site" : "html-document";
  if (/export\s+default|import\s+react/i.test(new TextDecoder().decode(index.bytes))) return "react-component";
  return "unknown";
}

export const claudeAdapter: SourceAdapter = {
  kind: "claude",
  capabilities: { link: false, paste: true, file: true, mcpPush: true, refetch: false },

  matches(input: AcquireInput) {
    return input.type === "link" ? Boolean(parseClaudeLink(input.url)) : true;
  },

  async acquire(input: AcquireInput, ctx: { userId: string; upstreamUrl?: string; title?: string }): Promise<AcquiredSource> {
    if (input.type === "link") {
      throw new Error("Claude links can't be fetched directly. Send the artifact from Claude with the assignlink connector, or upload the file.");
    }
    const raw = input.type === "paste"
      ? [{ path: input.filename ?? "index.html", bytes: new TextEncoder().encode(input.text) }]
      : input.files;
    const files: SourceFile[] = raw.map(f => ({ path: f.path.replace(/^\/+/, ""), contentType: contentTypeFor(f.path, (f as { contentType?: string }).contentType), bytes: f.bytes, sha256: sha256(f.bytes) }));
    if (!files.length) throw new Error("No files received.");

    const upstreamUrl = ctx.upstreamUrl;
    const upstreamId = input.type === "mcp-push" && input.upstreamId ? input.upstreamId : upstreamUrl ? parseClaudeLink(upstreamUrl) : undefined;
    const format = detectFormat(files);
    const title = ctx.title ?? (format !== "react-component"
      ? new TextDecoder().decode(files[0].bytes).match(/<title>([^<]*)<\/title>/i)?.[1]?.trim()
      : undefined);

    return {
      kind: "claude",
      channel: input.type === "mcp-push" ? "mcp-push" : input.type === "paste" ? "paste" : "file",
      upstreamId,
      upstreamVersion: input.type === "mcp-push" ? input.upstreamVersion : undefined,
      upstreamUrl,
      title,
      format,
      files,
      upstreamSha256: input.type === "mcp-push" ? input.upstreamSha256 : undefined,
      acquiredAt: new Date().toISOString(),
      acquiredBy: ctx.userId,
    };
  },
};
