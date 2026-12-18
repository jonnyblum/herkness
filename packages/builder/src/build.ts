// Source version -> deployment bundle.
// Wrap, don't modify: the artifact's own files are served byte-for-byte, except that index.html
// gets one <link> to our layer stylesheet. Everything we add lives under /__al/ and is described
// by `Layers`, which is stored on the deployment so every re-import gets the same treatment.

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

export interface Layers {
  /** Vendored fonts (registry ids) served with the app so every viewer sees the same type. */
  fonts: string[];
  /** CSS selectors hidden in the hosted copy (e.g. an authoring-only panel). */
  hide: string[];
  /** Stand-ins for browser APIs a sandboxed page can't use (storage, cookies), so artifacts don't crash. */
  shim?: boolean;
}

export const DEFAULT_LAYERS: Layers = { fonts: [], hide: [], shim: true };

// Runs before the artifact's own scripts. In-memory storage for this page view only;
// persistent storage through assignlink's backend replaces it in a later layer.
const SHIM_JS = `(function(){function mem(){var d={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[String(k)]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}}
["localStorage","sessionStorage"].forEach(function(n){try{window[n].getItem("_")}catch(e){try{Object.defineProperty(window,n,{value:mem(),configurable:true})}catch(_){}}});
try{void document.cookie}catch(e){try{Object.defineProperty(document,"cookie",{get:function(){return""},set:function(){},configurable:true})}catch(_){}}})();
`;

export interface BundleFile { path: string; contentType: string; bytes: Uint8Array; sha256: string }
export interface Bundle { files: BundleFile[]; layers: Layers; entry: string }

const FONT_DIR = new URL("../assets/fonts/", import.meta.url);

export interface FontEntry { id: string; family: string; variable: boolean; files: Array<{ file: string; style: string; weight: string; subset: string }>; license: string }
let registryCache: Record<string, FontEntry> | undefined;
/** The vendored font library (scripts/vendor-fonts.ts). Keyed by id, e.g. "inter", "ibm-plex-sans". */
export function fontRegistry(): Record<string, FontEntry> {
  registryCache ??= JSON.parse(readFileSync(new URL("registry.json", FONT_DIR), "utf8"));
  return registryCache!;
}
/** Find a vendored font by the family name a page asks for ("IBM Plex Sans" -> "ibm-plex-sans"). */
export function fontIdFor(family: string): string | undefined {
  const id = family.trim().toLowerCase().replace(/["']/g, "").replace(/\s+/g, "-");
  return fontRegistry()[id] ? id : undefined;
}

const LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const LATIN_EXT = "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const file = (path: string, contentType: string, bytes: Uint8Array): BundleFile => ({ path, contentType, bytes, sha256: sha(bytes) });

function fontFiles(id: string): { css: string; files: BundleFile[] } {
  const f = fontRegistry()[id];
  if (!f) return { css: "", files: [] };
  const faces: string[] = [], files: BundleFile[] = [];
  for (const e of f.files) {
    files.push(file(`__al/fonts/${e.file}`, "font/woff2", readFileSync(new URL(`${id}/${e.file}`, FONT_DIR))));
    faces.push(`@font-face{font-family:"${f.family}";font-style:${e.style};font-display:block;font-weight:${e.weight};src:url(fonts/${e.file}) format("woff2");unicode-range:${e.subset === "latin" ? LATIN : LATIN_EXT}}`);
  }
  return { css: faces.join("\n"), files };
}

/** The stylesheet and assets our layers add. Pure function of `layers`. */
export function layerFiles(layers: Layers): BundleFile[] {
  const css: string[] = ["/* assignlink layer: added at hosting time, not part of the artifact */"];
  const out: BundleFile[] = [];
  for (const id of layers.fonts) {
    const ff = fontFiles(id);
    css.push(ff.css);
    out.push(...ff.files);
  }
  if (layers.hide.length) css.push(`${layers.hide.join(",")}{display:none!important}`);
  if (layers.shim) out.push(file("__al/shim.js", "text/javascript; charset=utf-8", new TextEncoder().encode(SHIM_JS)));
  out.push(file("__al/layer.css", "text/css; charset=utf-8", new TextEncoder().encode(css.join("\n") + "\n")));
  return out;
}

const LINK = '<link rel="stylesheet" href="__al/layer.css" data-assignlink="layer">';

/** Insert our stylesheet at the end of <head> (after the artifact's own styles, so `hide` wins). */
const SHIM_TAG = '<script src="__al/shim.js" data-assignlink="shim"></script>';

/** The shim must run before any of the artifact's scripts: first thing in <head>. */
export function injectShim(html: string): string {
  if (html.includes('data-assignlink="shim"')) return html;
  const h = html.match(/<head(\s[^>]*)?>/i);
  if (h && h.index !== undefined) { const i = h.index + h[0].length; return html.slice(0, i) + SHIM_TAG + html.slice(i); }
  const m = html.match(/<html(\s[^>]*)?>/i);
  if (m && m.index !== undefined) { const i = m.index + m[0].length; return html.slice(0, i) + SHIM_TAG + html.slice(i); }
  const d = html.match(/<!doctype[^>]*>/i);
  return d && d.index !== undefined ? html.slice(0, d.index + d[0].length) + SHIM_TAG + html.slice(d.index + d[0].length) : SHIM_TAG + html;
}

export function injectLayer(html: string): string {
  if (html.includes('data-assignlink="layer"')) return html;
  const i = html.search(/<\/head\s*>/i);
  if (i >= 0) return html.slice(0, i) + LINK + html.slice(i);
  const b = html.search(/<body[\s>]/i);
  if (b >= 0) return html.slice(0, b) + LINK + html.slice(b);
  // No </head> or <body>: go after <html> or the doctype, never before it (that would switch
  // the page into quirks mode and change how it lays out).
  const m = html.match(/<html(\s[^>]*)?>/i) ?? html.match(/<!doctype[^>]*>/i);
  if (m && m.index !== undefined) { const i = m.index + m[0].length; return html.slice(0, i) + LINK + html.slice(i); }
  return LINK + html;
}

export function buildBundle(source: Array<{ path: string; contentType: string; bytes: Uint8Array }>, layers: Layers): Bundle {
  if (source.some(f => f.path.startsWith("__al/"))) throw new Error("The artifact uses the reserved path __al/.");
  const entry = source.find(f => f.path === "index.html") ? "index.html" : source.length === 1 ? source[0].path : "";
  if (!entry) throw new Error("No index.html to serve.");
  const files: BundleFile[] = source.map(f => {
    if (f.path !== entry) return file(f.path, f.contentType, f.bytes);
    let html = injectLayer(new TextDecoder().decode(f.bytes));
    if (layers.shim) html = injectShim(html);
    return file("index.html", "text/html; charset=utf-8", new TextEncoder().encode(html));
  });
  files.push(...layerFiles(layers));
  return { files, layers, entry: "index.html" };
}
