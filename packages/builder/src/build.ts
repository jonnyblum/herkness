// Source version -> deployment bundle.
// Wrap, don't modify: the artifact's own files are served byte-for-byte, except that index.html
// gets one <link> to our layer stylesheet. Everything we add lives under /__al/ and is described
// by `Layers`, which is stored on the deployment so every re-import gets the same treatment.

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

export interface Layers {
  /** Serve these fonts with the app so every viewer sees the same type. */
  fonts: Array<"inter">;
  /** CSS selectors hidden in the hosted copy (e.g. an authoring-only panel). */
  hide: string[];
}

export const DEFAULT_LAYERS: Layers = { fonts: [], hide: [] };

export interface BundleFile { path: string; contentType: string; bytes: Uint8Array; sha256: string }
export interface Bundle { files: BundleFile[]; layers: Layers; entry: string }

const LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const LATIN_EXT = "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF";
const FONT_DIR = new URL("../assets/fonts/", import.meta.url);

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const file = (path: string, contentType: string, bytes: Uint8Array): BundleFile => ({ path, contentType, bytes, sha256: sha(bytes) });

function interFiles(): { css: string; files: BundleFile[] } {
  const faces: string[] = [];
  const files: BundleFile[] = [];
  for (const style of ["normal", "italic"] as const) {
    for (const [subset, range] of [["latin-ext", LATIN_EXT], ["latin", LATIN]] as const) {
      const name = `inter-${subset}-wght-${style}.woff2`;
      files.push(file(`__al/fonts/${name}`, "font/woff2", readFileSync(new URL(`inter/${name}`, FONT_DIR))));
      faces.push(`@font-face{font-family:"Inter";font-style:${style};font-display:block;font-weight:100 900;src:url(fonts/${name}) format("woff2");unicode-range:${range}}`);
    }
  }
  return { css: faces.join("\n"), files };
}

/** The stylesheet and assets our layers add. Pure function of `layers`. */
export function layerFiles(layers: Layers): BundleFile[] {
  const css: string[] = ["/* assignlink layer: added at hosting time, not part of the artifact */"];
  const out: BundleFile[] = [];
  if (layers.fonts.includes("inter")) {
    const inter = interFiles();
    css.push(inter.css);
    out.push(...inter.files);
  }
  if (layers.hide.length) css.push(`${layers.hide.join(",")}{display:none!important}`);
  out.push(file("__al/layer.css", "text/css; charset=utf-8", new TextEncoder().encode(css.join("\n") + "\n")));
  return out;
}

const LINK = '<link rel="stylesheet" href="__al/layer.css" data-assignlink="layer">';

/** Insert our stylesheet at the end of <head> (after the artifact's own styles, so `hide` wins). */
export function injectLayer(html: string): string {
  if (html.includes('data-assignlink="layer"')) return html;
  const i = html.search(/<\/head\s*>/i);
  if (i >= 0) return html.slice(0, i) + LINK + html.slice(i);
  const b = html.search(/<body[\s>]/i);
  return b >= 0 ? html.slice(0, b) + LINK + html.slice(b) : LINK + html;
}

export function buildBundle(source: Array<{ path: string; contentType: string; bytes: Uint8Array }>, layers: Layers): Bundle {
  if (source.some(f => f.path.startsWith("__al/"))) throw new Error("The artifact uses the reserved path __al/.");
  const entry = source.find(f => f.path === "index.html") ? "index.html" : source.length === 1 ? source[0].path : "";
  if (!entry) throw new Error("No index.html to serve.");
  const files: BundleFile[] = source.map(f => {
    if (f.path !== entry) return file(f.path, f.contentType, f.bytes);
    const html = injectLayer(new TextDecoder().decode(f.bytes));
    return file("index.html", "text/html; charset=utf-8", new TextEncoder().encode(html));
  });
  files.push(...layerFiles(layers));
  return { files, layers, entry: "index.html" };
}
