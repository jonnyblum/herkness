// One interface for every place an artifact can come from.
// Each source (Claude, ChatGPT, Lovable, a Git repo, Tableau, ...) is an adapter.
// Adapters only *acquire* bytes and say where they came from; analysis, build,
// verification and serving are source-agnostic and live elsewhere.

export type SourceKind =
  | "claude"
  | "chatgpt"
  | "lovable"
  | "git"
  | "tableau"
  | "upload"; // paste / file with no known origin

/** How the bytes reached us. Recorded on every source version for the audit trail. */
export type AcquisitionChannel =
  | "paste"
  | "file"
  | "link" // we fetched a URL ourselves
  | "mcp-push" // an assistant pushed bytes to our MCP tool on the user's behalf
  | "api"; // an official API of the source, with credentials the user granted

export interface SourceFile {
  /** Path the file is served at, e.g. "index.html" or "assets/app.js". */
  path: string;
  contentType: string;
  bytes: Uint8Array;
  sha256: string;
}

/** Exactly what we received, plus where it came from. Immutable once stored. */
export interface AcquiredSource {
  kind: SourceKind;
  channel: AcquisitionChannel;
  /** The source's own identity for the thing, stable across versions (e.g. Claude artifact slug, repo URL). */
  upstreamId?: string;
  /** The source's own version marker, when it has one (Claude version id, git commit). */
  upstreamVersion?: string;
  /** Human-facing link back to the original, when there is one. */
  upstreamUrl?: string;
  title?: string;
  /** What the bytes are, so the right build path is chosen. */
  format: "html-document" | "react-component" | "static-site" | "unknown";
  files: SourceFile[];
  /** sha256 claimed by the source, if it publishes one; checked against what we hold. */
  upstreamSha256?: Record<string, string>;
  acquiredAt: string; // ISO time
  acquiredBy: string; // user id or email
}

/** What an adapter can do with a given input, so the UI can offer the right option. */
export interface AdapterCapabilities {
  link: boolean; // can resolve a URL on its own
  paste: boolean;
  file: boolean;
  mcpPush: boolean;
  /** Can re-acquire later without the user (needed for "resend" and drift checks). */
  refetch: boolean;
}

export type AcquireInput =
  | { type: "link"; url: string }
  | { type: "paste"; text: string; filename?: string }
  | { type: "files"; files: Array<{ path: string; bytes: Uint8Array; contentType?: string }> }
  | { type: "mcp-push"; files: Array<{ path: string; bytes: Uint8Array; contentType?: string }>; upstreamId?: string; upstreamVersion?: string; upstreamSha256?: Record<string, string> };

export interface SourceAdapter {
  kind: SourceKind;
  capabilities: AdapterCapabilities;
  /** True when this adapter recognises the input (e.g. a URL on its domain). */
  matches(input: AcquireInput): boolean;
  acquire(input: AcquireInput, ctx: { userId: string; upstreamUrl?: string; title?: string }): Promise<AcquiredSource>;
}
