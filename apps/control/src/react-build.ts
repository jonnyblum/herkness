// Claude React artifacts -> a static bundle (index.html + app.js + app.css).
// Compiled against the pinned Claude runtime catalog (React 18, Recharts 2, lucide-react 0.263.1,
// three r128, shadcn/ui, Tailwind 3 …), all served from our origin. No third-party CDN at runtime.
// The artifact's own source is never edited; we only wrap it with an entry that mounts it.

import * as esbuild from "esbuild";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, extname } from "node:path";

const RUNTIME = fileURLToPath(new URL("../runtime/claude/", import.meta.url));
const PKG = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

/** What Claude's React runtime provides, with the versions we serve. */
export const CATALOG: Record<string, string> = Object.fromEntries(
  ["react", "react-dom", "recharts", "lucide-react", "lodash", "d3", "mathjs", "papaparse", "xlsx", "three", "chart.js", "tone", "plotly.js-dist-min", "class-variance-authority", "clsx", "tailwind-merge"]
    .map(n => [n, String(PKG.dependencies?.[n] ?? "").replace(/^\^/, "")]));
const ALIASES: Record<string, string> = { "plotly.js": "plotly.js-dist-min", "plotly": "plotly.js-dist-min", "chart.js/auto": "chart.js/auto", "sheetjs": "xlsx" };
const SHADCN = readdirSync(join(RUNTIME, "components/ui")).filter(f => f.endsWith(".tsx")).map(f => f.replace(/\.tsx$/, ""));

/** Is this bare import something the runtime provides? */
export function supported(spec: string): boolean {
  if (spec.startsWith("@/components/ui/")) return SHADCN.includes(spec.slice("@/components/ui/".length));
  if (spec === "@/lib/utils") return true;
  if (ALIASES[spec]) return true;
  const name = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
  return name in CATALOG || /^d3-[a-z-]+$/.test(name) || name.startsWith("@radix-ui/");
}

export interface ReactBuildResult {
  files: Array<{ path: string; contentType: string; bytes: Uint8Array }>;
  unsupported: string[];
  entry: string;
}

const isCode = (p: string) => /\.(jsx|tsx|js|ts|mjs)$/.test(p);

export function findEntry(files: Array<{ path: string; bytes: Uint8Array }>): string | undefined {
  const code = files.filter(f => isCode(f.path));
  const withDefault = code.filter(f => /export\s+default\b/.test(new TextDecoder().decode(f.bytes)));
  return (withDefault.find(f => /^(app|index|main|component|artifact)\.(jsx|tsx|js|ts)$/i.test(f.path.split("/").pop()!)) ?? withDefault[0] ?? code[0])?.path;
}

export async function buildReactArtifact(files: Array<{ path: string; contentType: string; bytes: Uint8Array }>, title: string): Promise<ReactBuildResult> {
  const entry = findEntry(files);
  if (!entry) throw new Error("No React component found (expected a .jsx/.tsx file with a default export).");
  const sources = new Map(files.map(f => [f.path.replace(/^\/+/, ""), new TextDecoder().decode(f.bytes)]));
  const unsupported = new Set<string>();

  const plugin: esbuild.Plugin = {
    name: "assignlink-claude-runtime",
    setup(b) {
      b.onResolve({ filter: /^@\/components\/ui\// }, a => {
        const name = a.path.slice("@/components/ui/".length);
        if (!SHADCN.includes(name)) { unsupported.add(a.path); return { path: a.path, namespace: "missing" }; }
        return { path: join(RUNTIME, "components/ui", `${name}.tsx`) };
      });
      b.onResolve({ filter: /^@\/lib\/utils$/ }, () => ({ path: join(RUNTIME, "lib/utils.ts") }));
      b.onResolve({ filter: /^virtual:entry$/ }, () => ({ path: "entry", namespace: "artifact" }));
      // Relative imports between the artifact's own files.
      b.onResolve({ filter: /^\.\.?\//, namespace: "artifact" }, a => {
        const base = a.importer === "entry" ? "" : dirname(a.importer);
        const want = join(base, a.path).replace(/^\/+/, "");
        const hit = [want, ...[".jsx", ".tsx", ".js", ".ts", "/index.jsx", "/index.tsx", "/index.js"].map(x => want + x)].find(p => sources.has(p));
        if (!hit) { unsupported.add(a.path); return { path: a.path, namespace: "missing" }; }
        return { path: hit, namespace: "artifact" };
      });
      // Bare imports from the artifact: only what the runtime provides.
      b.onResolve({ filter: /^[^./]/, namespace: "artifact" }, async a => {
        if (a.path.startsWith("@/")) return undefined; // handled above
        const spec = ALIASES[a.path] ?? a.path;
        if (!supported(a.path)) { unsupported.add(a.path); return { path: a.path, namespace: "missing" }; }
        const r = await b.resolve(spec, { resolveDir: RUNTIME, kind: "import-statement" });
        if (r.errors.length) { unsupported.add(a.path); return { path: a.path, namespace: "missing" }; }
        return { path: r.path };
      });
      b.onLoad({ filter: /.*/, namespace: "artifact" }, a => {
        if (a.path === "entry") {
          return { contents: `import React from "react";import { createRoot } from "react-dom/client";import * as M from "./${entry}";
const App = M.default || Object.values(M).find(v => typeof v === "function");
createRoot(document.getElementById("root")).render(React.createElement(App));`, loader: "jsx", resolveDir: RUNTIME };
        }
        const ext = extname(a.path).slice(1);
        return { contents: sources.get(a.path)!, loader: (ext === "js" || ext === "mjs" ? "jsx" : ext) as esbuild.Loader, resolveDir: RUNTIME };
      });
      b.onLoad({ filter: /.*/, namespace: "missing" }, () => ({ contents: "export default {};", loader: "js" }));
    },
  };

  const out = await esbuild.build({
    entryPoints: ["virtual:entry"], bundle: true, write: false, format: "iife", platform: "browser", target: "es2020",
    jsx: "automatic", minify: true, legalComments: "eof", define: { "process.env.NODE_ENV": '"production"', global: "window" },
    plugins: [plugin], logLevel: "silent", nodePaths: [fileURLToPath(new URL("../node_modules", import.meta.url))],
  });
  const js = out.outputFiles.find(f => f.path.endsWith(".js") || f.path === "<stdout>")!.contents;

  // Tailwind 3 with the shadcn/ui theme, generated from the classes the artifact actually uses.
  const css = await postcss([tailwindcss({
    content: [...[...sources.entries()].filter(([p]) => isCode(p)).map(([p, c]) => ({ raw: c, extension: extname(p).slice(1) })),
      ...SHADCN.map(n => ({ raw: readFileSync(join(RUNTIME, "components/ui", `${n}.tsx`), "utf8"), extension: "tsx" }))],
    darkMode: ["class"],
    theme: { extend: {
      colors: Object.fromEntries([
        ...["border", "input", "ring", "background", "foreground"].map(k => [k, `hsl(var(--${k}))`] as [string, any]),
        ...["primary", "secondary", "destructive", "muted", "accent", "popover", "card"].map(k => [k, { DEFAULT: `hsl(var(--${k}))`, foreground: `hsl(var(--${k}-foreground))` }] as [string, any]),
      ]),
      borderRadius: { lg: "var(--radius)", md: "calc(var(--radius) - 2px)", sm: "calc(var(--radius) - 4px)" },
    } },
  }) as any]).process(`@tailwind base;@tailwind components;@tailwind utilities;
@layer base{:root{--background:0 0% 100%;--foreground:222.2 84% 4.9%;--card:0 0% 100%;--card-foreground:222.2 84% 4.9%;--popover:0 0% 100%;--popover-foreground:222.2 84% 4.9%;--primary:222.2 47.4% 11.2%;--primary-foreground:210 40% 98%;--secondary:210 40% 96.1%;--secondary-foreground:222.2 47.4% 11.2%;--muted:210 40% 96.1%;--muted-foreground:215.4 16.3% 46.9%;--accent:210 40% 96.1%;--accent-foreground:222.2 47.4% 11.2%;--destructive:0 84.2% 60.2%;--destructive-foreground:210 40% 98%;--border:214.3 31.8% 91.4%;--input:214.3 31.8% 91.4%;--ring:222.2 84% 4.9%;--radius:0.5rem}
*{@apply border-border}}`, { from: undefined });

  const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><link rel="stylesheet" href="app.css"></head><body><div id="root"></div><script src="app.js"></script></body></html>`;
  const enc = new TextEncoder();
  return {
    entry,
    unsupported: [...unsupported],
    files: [
      { path: "index.html", contentType: "text/html; charset=utf-8", bytes: enc.encode(html) },
      { path: "app.js", contentType: "text/javascript; charset=utf-8", bytes: js },
      { path: "app.css", contentType: "text/css; charset=utf-8", bytes: enc.encode(css.css) },
      // Non-code files the artifact ships (images, data) are served next to it.
      ...files.filter(f => !isCode(f.path)).map(f => ({ path: f.path.replace(/^\/+/, ""), contentType: f.contentType, bytes: f.bytes })),
    ],
  };
}
