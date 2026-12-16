// Deterministic first pass over a Claude React artifact (JSX/TSX). No model calls.

import type { Finding } from "./html.ts";

export interface ReactAnalysis {
  format: "react-component";
  title: string | null;
  imports: string[];
  unsupported: string[];
  usesNetwork: string[];
  usesStorage: string[];
  usesClaudeRuntime: string[];
  fonts: { requested: string[]; loaded: string[] };
  findings: Finding[];
  summary: string;
}

export function analyzeReact(files: Array<{ path: string; text: string }>, supported: (spec: string) => boolean, entry: string): ReactAnalysis {
  const all = files.map(f => f.text).join("\n");
  const imports = [...new Set([...all.matchAll(/import\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g)].map(m => m[1]).filter(s => !s.startsWith(".")))].sort();
  const unsupported = imports.filter(s => !supported(s));
  const has = (re: RegExp) => re.test(all);
  const usesNetwork = [has(/\bfetch\(/) && "fetch", has(/XMLHttpRequest/) && "XMLHttpRequest", has(/new\s+WebSocket\(/) && "WebSocket"].filter(Boolean) as string[];
  const usesStorage = [has(/\blocalStorage\b/) && "localStorage", has(/\bsessionStorage\b/) && "sessionStorage", has(/window\.storage\b/) && "window.storage"].filter(Boolean) as string[];
  const usesClaudeRuntime = [...new Set([...all.matchAll(/window\.claude\.([a-zA-Z]+)/g)].map(m => "window.claude." + m[1]))];
  const fontReq = [...new Set([...all.matchAll(/font-family\s*:\s*["']?([A-Z][\w ]+)/g), ...all.matchAll(/fontFamily\s*:\s*["']([A-Z][\w ]+)/g)].map(m => m[1].trim()))];
  const title = all.match(/<h1[^>]*>\s*(?:<[^>]+>\s*)*([^<{]{3,80})</)?.[1]?.trim() ?? null;

  const findings: Finding[] = [];
  findings.push({ level: "info", text: `React component (${entry})${files.length > 1 ? ` with ${files.length - 1} more file${files.length === 2 ? "" : "s"}` : ""}, using ${imports.filter(supported).join(", ") || "only React"}. assignlink builds it with the same libraries Claude provides and serves them itself.` });
  if (unsupported.length) findings.push({ level: "block", text: `Imports ${unsupported.join(", ")}, which Claude's runtime doesn't provide and assignlink can't serve yet. Those parts would be empty.` });
  if (usesNetwork.length) findings.push({ level: "warn", text: `Makes network calls (${usesNetwork.join(", ")}). These need to be allowed and recorded as things this app touches.` });
  else findings.push({ level: "info", text: "Makes no network calls. Its data is inside the code (frozen at the time it was made)." });
  if (usesStorage.length) findings.push({ level: "info", text: `Keeps state in the browser (${usesStorage.join(", ")}). Handled for now: it works per page view; saving across visits comes with assignlink's storage.` });
  if (usesClaudeRuntime.length) findings.push({ level: "block", text: `Calls Claude from the page (${usesClaudeRuntime.join(", ")}), which isn't available outside Claude yet.` });

  const blocks = findings.filter(f => f.level === "block").length;
  return {
    format: "react-component", title, imports, unsupported, usesNetwork, usesStorage, usesClaudeRuntime, fonts: { requested: fontReq, loaded: [] }, findings,
    summary: blocks ? `Can be hosted, but ${blocks} part${blocks === 1 ? "" : "s"} won't work outside Claude yet.` : usesNetwork.length ? "Can be hosted, with the items marked for review." : "Can be hosted as is: built with Claude's libraries, no changes to its code.",
  };
}
