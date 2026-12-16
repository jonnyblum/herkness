// Vendor the most-used open-licence web fonts into the builder, latin + latin-ext subsets only,
// with each family's licence, and write a registry the analyzer and builder share.
// Re-run to add families: node scripts/vendor-fonts.ts
// Source: Fontsource packages on npm (the same files Google Fonts serves, OFL/Apache licensed).

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const OUT = new URL("../packages/builder/assets/fonts/", import.meta.url).pathname;

// The ~100 most used families on the web (Google Fonts usage), plus common monospace faces.
const FAMILIES = `Inter Roboto Open Sans Montserrat Lato Poppins Roboto Condensed Source Sans 3 Oswald Raleway Noto Sans Nunito
Roboto Mono Ubuntu Playfair Display Rubik Merriweather PT Sans Work Sans Roboto Slab Lora Kanit Mulish Fira Sans Quicksand
DM Sans Barlow Nunito Sans Titillium Web Inconsolata Heebo Karla Manrope IBM Plex Sans Libre Baskerville Josefin Sans Mukta
Noto Serif Arimo Bebas Neue Libre Franklin Hind Dosis Cabin PT Serif Archivo Space Grotesk Outfit Plus Jakarta Sans Figtree
Bitter Prompt Oxygen Crimson Text Source Serif 4 Exo 2 Abel Anton Cormorant Garamond EB Garamond Fjalla One Varela Round
Barlow Condensed Pacifico Teko Lexend Overpass Signika Asap Maven Pro Hind Siliguri Red Hat Display Sora Urbanist Assistant
Catamaran Tajawal Cairo Dancing Script Caveat Comfortaa Lobster Archivo Black Zilla Slab Domine Spectral Public Sans
IBM Plex Mono JetBrains Mono Fira Code Source Code Pro Space Mono DM Mono Geist Geist Mono Onest Instrument Sans Inter Tight
Schibsted Grotesk Bricolage Grotesque Fraunces Newsreader DM Serif Display`
  .split("\n").join(" ").match(/[A-Z][\w]*(?: (?:[A-Z0-9][\w]*|\d))*/g)!;

// Multi-word names need care: re-split the list on known families.
const KNOWN = ["Roboto Condensed", "Source Sans 3", "Open Sans", "Noto Sans", "Roboto Mono", "Playfair Display", "PT Sans", "Work Sans", "Roboto Slab",
  "Fira Sans", "DM Sans", "Nunito Sans", "Titillium Web", "IBM Plex Sans", "Libre Baskerville", "Josefin Sans", "Noto Serif", "Bebas Neue", "Libre Franklin",
  "PT Serif", "Space Grotesk", "Plus Jakarta Sans", "Crimson Text", "Source Serif 4", "Exo 2", "Cormorant Garamond", "EB Garamond", "Fjalla One", "Varela Round",
  "Barlow Condensed", "Maven Pro", "Hind Siliguri", "Red Hat Display", "Dancing Script", "Archivo Black", "Zilla Slab", "Public Sans", "IBM Plex Mono",
  "JetBrains Mono", "Fira Code", "Source Code Pro", "Space Mono", "DM Mono", "Geist Mono", "Instrument Sans", "Inter Tight", "Schibsted Grotesk",
  "Bricolage Grotesque", "DM Serif Display"];
function families(): string[] {
  let text = FAMILIES.join(" ");
  const out: string[] = [];
  for (const k of KNOWN.sort((a, b) => b.length - a.length)) if (text.includes(k)) { out.push(k); text = text.split(k).join(" "); }
  for (const w of text.split(/\s+/).filter(Boolean)) out.push(w);
  return [...new Set(out)];
}

const slug = (f: string) => f.toLowerCase().replace(/\s+/g, "-");
const registry: Record<string, { id: string; family: string; variable: boolean; files: Array<{ file: string; style: string; weight: string; subset: string }>; license: string }> = {};
const prior = existsSync(join(OUT, "registry.json")) ? JSON.parse(readFileSync(join(OUT, "registry.json"), "utf8")) : {};
const work = join(tmpdir(), "al-fonts");
mkdirSync(work, { recursive: true });

for (const family of families()) {
  const id = slug(family);
  if (prior[id] && existsSync(join(OUT, id))) { registry[id] = prior[id]; continue; }
  for (const variable of [true, false]) {
    const pkg = variable ? `@fontsource-variable/${id}` : `@fontsource/${id}`;
    const dir = join(work, id + (variable ? "-v" : ""));
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    try { execFileSync("npm", ["pack", "-q", pkg], { cwd: dir, stdio: ["ignore", "pipe", "ignore"] }); } catch { continue; }
    const tgz = readdirSync(dir).find(f => f.endsWith(".tgz"));
    if (!tgz) continue;
    execFileSync("tar", ["xzf", tgz], { cwd: dir });
    const files = readdirSync(join(dir, "package", "files")).filter(f => f.endsWith(".woff2") && /-(latin|latin-ext)-/.test(f));
    const keep = variable
      ? files.filter(f => /-wght-(normal|italic)\.woff2$/.test(f))
      : files.filter(f => /-(400|700)-(normal|italic)\.woff2$/.test(f));
    if (!keep.length) continue;
    mkdirSync(join(OUT, id), { recursive: true });
    const entries = [];
    for (const f of keep) {
      copyFileSync(join(dir, "package", "files", f), join(OUT, id, f));
      const m = f.match(/-(latin-ext|latin)-(wght|\d{3})-(normal|italic)\.woff2$/)!;
      entries.push({ file: f, subset: m[1], weight: m[2] === "wght" ? "100 900" : m[2], style: m[3] });
    }
    const lic = ["LICENSE", "LICENSE.md", "OFL.txt"].find(l => existsSync(join(dir, "package", l)));
    if (lic) copyFileSync(join(dir, "package", lic), join(OUT, id, "LICENSE"));
    const meta = JSON.parse(readFileSync(join(dir, "package", "package.json"), "utf8"));
    registry[id] = { id, family, variable, files: entries, license: meta.license ?? "OFL-1.1" };
    console.log(`${family}: ${entries.length} files${variable ? " (variable)" : ""}`);
    break;
  }
  if (!registry[id]) console.log(`${family}: not found`);
}
writeFileSync(join(OUT, "registry.json"), JSON.stringify(registry, null, 1) + "\n");
console.log(`${Object.keys(registry).length} families in the registry`);
