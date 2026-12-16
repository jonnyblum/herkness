// Deterministic first pass over an HTML-document artifact.
// No model calls: this runs on every import. It reports facts and proposed defaults
// in plain language; anything it can't decide is listed as a question, not guessed.

import { fontIdFor, fontRegistry } from "../../builder/src/build.ts";

export interface Finding { level: "info" | "warn" | "block"; text: string }

export interface HtmlAnalysis {
  format: "html-document";
  bytes: number;
  title: string | null;
  scripts: { inline: number; external: string[] };
  externalHosts: string[]; // every host the page may load or call
  embeddedImages: number; // data: URIs
  fonts: { requested: string[]; loaded: string[] }; // named in CSS vs actually fetched (@font-face / font links)
  usesNetwork: string[]; // fetch / XHR / WebSocket / EventSource
  usesStorage: string[]; // localStorage, sessionStorage, indexedDB, window.storage
  usesClaudeRuntime: string[]; // window.claude.*, artifact runtime capabilities
  userFileInput: boolean; // FileReader / <input type=file> / drop zones
  animations: boolean;
  findings: Finding[];
  summary: string;
}

const uniq = <T,>(a: T[]) => [...new Set(a)];

export function analyzeHtml(html: string): HtmlAnalysis {
  const title = html.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim() ?? null;
  const inline = (html.match(/<script(?![^>]*\bsrc=)[^>]*>/gi) ?? []).length;
  const external = uniq([...html.matchAll(/<script[^>]*\bsrc=["']([^"']+)["']/gi)].map(m => m[1]));

  // Hosts from attributes and CSS url(), excluding plain links (<a href>) which the page never loads itself.
  const loadRefs = [
    ...[...html.matchAll(/<(?:script|img|link|iframe|source|video|audio)[^>]*\b(?:src|href)=["'](https?:\/\/[^"']+)["']/gi)].map(m => m[1]),
    ...[...html.matchAll(/url\(\s*["']?(https?:\/\/[^"')]+)/gi)].map(m => m[1]),
    ...[...html.matchAll(/\b(?:fetch|EventSource|WebSocket)\(\s*["'`](https?:\/\/|wss?:\/\/)([^"'`/]+)/g)].map(m => m[1] + m[2]),
  ];
  const externalHosts = uniq(loadRefs.map(u => { try { return new URL(u).host; } catch { return u; } })).sort();
  const linkHosts = uniq([...html.matchAll(/<a[^>]*\bhref=["'](https?:\/\/[^"']+)["']/gi)].map(m => { try { return new URL(m[1]).host; } catch { return m[1]; } }));

  const embeddedImages = (html.match(/data:image\//g) ?? []).length;

  // A font stack's first entry is what the author meant; the rest are fallbacks.
  const stacks = [...html.matchAll(/font-family\s*:\s*([^;}]+)/gi), ...html.matchAll(/--[a-z-]*(?:sans|serif|mono|font)[a-z-]*\s*:\s*([^;}]+)/gi)]
    .map(m => m[1].split(",").map(s => s.trim().replace(/^["']|["']$/g, "")))
    .filter(st => st[0] && !st[0].startsWith("var(") && !/^(inherit|initial|unset)$/i.test(st[0]));
  const generic = /^(sans-serif|serif|monospace|system-ui|ui-monospace|ui-sans-serif|ui-serif|-apple-system|BlinkMacSystemFont|cursive|fantasy)$/i;
  const requested = uniq(stacks.map(st => st[0]).filter(f => !generic.test(f)));
  const loaded = uniq([
    ...[...html.matchAll(/@font-face\s*{[^}]*font-family\s*:\s*["']?([^;"']+)/gi)].map(m => m[1].trim()),
    ...[...html.matchAll(/fonts\.googleapis\.com\/css2?\?family=([^"'&:]+)/gi)].map(m => decodeURIComponent(m[1]).replace(/\+/g, " ")),
  ]);

  const has = (re: RegExp) => re.test(html);
  const usesNetwork = [
    has(/\bfetch\(/) && "fetch", has(/XMLHttpRequest/) && "XMLHttpRequest",
    has(/new\s+WebSocket\(/) && "WebSocket", has(/new\s+EventSource\(/) && "EventSource",
  ].filter(Boolean) as string[];
  const usesStorage = [
    has(/\blocalStorage\b/) && "localStorage", has(/\bsessionStorage\b/) && "sessionStorage",
    has(/\bindexedDB\b/) && "indexedDB", has(/window\.storage\b/) && "window.storage",
  ].filter(Boolean) as string[];
  const usesClaudeRuntime = uniq([...html.matchAll(/window\.claude\.([a-zA-Z]+)/g)].map(m => "window.claude." + m[1]));
  const userFileInput = has(/\bFileReader\b|type=["']file["']|\bondrop\b|addEventListener\(\s*["']drop["']/);
  const animations = has(/\btransition\s*:|\banimation\s*:|@keyframes|requestAnimationFrame/);

  const findings: Finding[] = [];
  findings.push({ level: "info", text: `Single HTML document${title ? ` titled "${title}"` : ""}, ${(html.length / 1024).toFixed(0)} KB, ${inline} inline script${inline === 1 ? "" : "s"}${external.length ? ` and ${external.length} external` : ""}.` });
  if (externalHosts.length === 0) findings.push({ level: "info", text: "Self-contained: it loads nothing from other sites, so it can be hosted as is." });
  else findings.push({ level: "warn", text: `Loads from ${externalHosts.join(", ")}. These must stay reachable, or be copied into the deployment.` });
  if (linkHosts.length) findings.push({ level: "info", text: `Links out to ${linkHosts.join(", ")} (ordinary links; nothing is loaded from them).` });
  if (embeddedImages) findings.push({ level: "info", text: `${embeddedImages} image${embeddedImages === 1 ? " is" : "s are"} embedded in the file.` });
  const unloaded = requested.filter(f => !loaded.some(l => l.toLowerCase() === f.toLowerCase()));
  if (unloaded.length) {
    const served = unloaded.filter(f => fontIdFor(f)), missing = unloaded.filter(f => !fontIdFor(f));
    findings.push({ level: "info", text: `Asks for font${unloaded.length === 1 ? "" : "s"} ${unloaded.join(", ")} but never loads ${unloaded.length === 1 ? "it" : "them"}, so on its own each viewer would see their own system font. ${served.length ? `Handled: assignlink serves ${served.join(", ")} with the hosted app, so everyone sees the same type. Nothing to change in the artifact.` : ""}${missing.length ? ` ${missing.join(", ")} ${missing.length === 1 ? "isn't" : "aren't"} in the font library yet (commercial or rare), so viewers see their system font for ${missing.length === 1 ? "it" : "those"}.` : ""}`.trim() });
  }
  if (usesNetwork.length) findings.push({ level: "warn", text: `Makes network calls (${usesNetwork.join(", ")}). These need to be allowed and recorded as things this app touches.` });
  else findings.push({ level: "info", text: "Makes no network calls. All data is inside the file (frozen at the time it was made)." });
  if (usesStorage.length) findings.push({ level: "warn", text: `Keeps data in the browser (${usesStorage.join(", ")}). That data would be per-device unless redirected to the backend.` });
  if (usesClaudeRuntime.length) findings.push({ level: "block", text: `Calls Claude's runtime (${usesClaudeRuntime.join(", ")}), which doesn't exist outside Claude. Needs a shim before it can be hosted.` });
  if (userFileInput) findings.push({ level: "info", text: "Lets the viewer load a file in the browser (e.g. to replace data). Nothing is uploaded anywhere; it stays on that device." });

  const blocks = findings.filter(f => f.level === "block").length;
  const summary = blocks
    ? `Can't host as is: ${blocks} blocking issue${blocks === 1 ? "" : "s"}.`
    : externalHosts.length || usesNetwork.length || usesStorage.length
      ? "Can be hosted, with the items marked for review."
      : "Can be hosted exactly as is, behind a login, with no changes to its code.";

  return { format: "html-document", bytes: html.length, title, scripts: { inline, external }, externalHosts, embeddedImages,
    fonts: { requested, loaded }, usesNetwork, usesStorage, usesClaudeRuntime, userFileInput, animations, findings, summary };
}
