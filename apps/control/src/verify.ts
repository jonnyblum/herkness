// Render verification: load a bundle headless, take a structural signature and a screenshot,
// compare against a reference. Deterministic settings so the same bytes give the same capture:
// fixed viewport, fonts served from the bundle, animations and transitions off, reduced motion,
// fixed locale/timezone, Date frozen at the source's import time, network limited to the bundle.

import { chromium, type Browser } from "playwright";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { SANDBOX } from "./sign.ts";

export interface Signature {
  title: string;
  headings: string[];            // h1–h3 text, numbers masked (data changes, structure shouldn't)
  counts: Record<string, number>;
  charts: Array<{ marks: number }>; // each svg/canvas chart and how many marks it drew
  textLength: number;
  pageHeight: number;
  pageErrors: string[];
  consoleErrors: string[];
  blockedRequests: string[];     // anything the page tried to fetch outside the bundle
}

export interface Capture { signature: Signature; screenshot: Buffer; settings: Record<string, unknown> }

export interface Verdict {
  status: "pass" | "changed" | "fail";
  summary: string;
  problems: string[];            // why it failed
  changes: string[];             // what differs (needs a person's OK)
  notes: string[];               // differences that are expected and don't block
  visualDiffRatio: number | null;
  diffImage?: Buffer;
}

const VIEWPORT = { width: 1280, height: 900 };
const FREEZE_CSS = "*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important;scroll-behavior:auto!important}";

let browserPromise: Promise<Browser> | undefined;
function browser(): Promise<Browser> {
  browserPromise ??= chromium.launch({
    executablePath: process.env.AL_CHROMIUM_PATH || undefined,
    args: ["--font-render-hinting=none", "--disable-lcd-text", "--force-color-profile=srgb"],
  });
  return browserPromise;
}
export async function closeBrowser() { if (browserPromise) { (await browserPromise).close(); browserPromise = undefined; } }

/** Render files (path -> bytes) as if served at the site root. Nothing leaves the process. */
export async function captureFiles(files: Map<string, { bytes: Uint8Array; contentType: string }>, opts: { frozenTime?: string; sandbox?: boolean } = {}): Promise<Capture> {
  const b = await browser();
  const ctx = await b.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion: "reduce", colorScheme: "light", locale: "en-US", timezoneId: "UTC" });
  const page = await ctx.newPage();
  const pageErrors: string[] = [], consoleErrors: string[] = [], blockedRequests: string[] = [];
  page.on("pageerror", e => pageErrors.push(String(e.message).slice(0, 300)));
  page.on("console", m => { if (m.type() === "error") consoleErrors.push(m.text().slice(0, 300)); });
  const ORIGIN = "https://verify.assignlink.invalid";
  await ctx.route("**/*", async route => {
    const u = new URL(route.request().url());
    if (u.protocol === "data:" || u.protocol === "blob:") return route.continue();
    if (u.origin !== ORIGIN) { blockedRequests.push(u.origin + u.pathname); return route.abort("blockedbyclient"); }
    let p = decodeURIComponent(u.pathname).replace(/^\/+/, "");
    if (p === "" || p.endsWith("/")) p += "index.html";
    const f = files.get(p) ?? (!/\.[a-z0-9]{1,8}$/i.test(p) ? files.get("index.html") : undefined);
    if (!f) return route.fulfill({ status: 404, body: "not found" });
    // Rendered exactly as served: sandboxed, opaque origin, so anything that breaks under the
    // sandbox (e.g. localStorage) shows up here as an error instead of in front of a viewer.
    const headers: Record<string, string> = { "access-control-allow-origin": "*" };
    if (opts.sandbox !== false && f.contentType.startsWith("text/html")) headers["content-security-policy"] = `sandbox ${SANDBOX}`;
    return route.fulfill({ status: 200, contentType: f.contentType, body: Buffer.from(f.bytes), headers });
  });
  if (opts.frozenTime) await page.clock.setFixedTime(new Date(opts.frozenTime));
  try {
    await page.goto(`${ORIGIN}/`, { waitUntil: "load", timeout: 30000 });
    await page.addStyleTag({ content: FREEZE_CSS });
    await page.evaluate(() => document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))));
    await page.waitForTimeout(250);
    const signature = await page.evaluate(() => {
      const mask = (s: string) => s.replace(/\s+/g, " ").trim().replace(/[0-9]/g, "#");
      const visible = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const all = (sel: string) => [...document.querySelectorAll(sel)];
      const charts = [
        ...all("svg").filter(s => visible(s) && s.getBoundingClientRect().width >= 120 && s.getBoundingClientRect().height >= 60)
          .map(s => ({ marks: s.querySelectorAll("path,rect,circle,line,polyline,polygon,ellipse").length })),
        ...all("canvas").filter(visible).map(c => { const ctx2 = (c as HTMLCanvasElement).getContext("2d"); let marks = 0;
          try { const d = ctx2?.getImageData(0, 0, Math.min(200, (c as HTMLCanvasElement).width), Math.min(200, (c as HTMLCanvasElement).height)).data; if (d) for (let i = 3; i < d.length; i += 4) if (d[i]) { marks = 1; break; } } catch {}
          return { marks }; }),
      ];
      return {
        title: document.title,
        headings: all("h1,h2,h3").filter(visible).map(h => mask(h.textContent ?? "")).filter(Boolean),
        counts: {
          tables: all("table").filter(visible).length,
          tableRows: all("tbody tr").filter(visible).length,
          images: all("img").filter(i => visible(i) && (i as HTMLImageElement).naturalWidth > 0).length,
          brokenImages: all("img").filter(i => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth === 0).length,
          buttons: all("button,[role=tab],select").filter(visible).length,
          links: all("a[href]").filter(visible).length,
        },
        charts,
        textLength: (document.body?.innerText ?? "").replace(/\s+/g, " ").trim().length,
        pageHeight: Math.ceil(document.documentElement.scrollHeight),
      };
    });
    const screenshot = await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide", type: "png" });
    return {
      signature: { ...signature, pageErrors, consoleErrors, blockedRequests },
      screenshot,
      settings: { viewport: VIEWPORT, deviceScaleFactor: 1, locale: "en-US", timezone: "UTC", frozenTime: opts.frozenTime ?? null, chromium: b.version() },
    };
  } finally {
    await ctx.close();
  }
}

/** Fraction of differing pixels, perceptual (YIQ) with anti-aliasing ignored; compares the overlap. */
export function visualDiff(a: Buffer, b: Buffer): { ratio: number; image: Buffer; heightChange: number } {
  const A = PNG.sync.read(a), B = PNG.sync.read(b);
  const width = Math.min(A.width, B.width), height = Math.min(A.height, B.height);
  const crop = (p: PNG) => {
    if (p.width === width && p.height === height) return p.data;
    const out = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) p.data.copy(out, y * width * 4, y * p.width * 4, y * p.width * 4 + width * 4);
    return out;
  };
  const diff = new PNG({ width, height });
  const n = pixelmatch(crop(A), crop(B), diff.data, width, height, { threshold: 0.12, includeAA: false, alpha: 0.3 });
  return { ratio: n / (width * height), image: PNG.sync.write(diff), heightChange: B.height - A.height };
}

const TOLERANCE = 0.005; // 0.5% of pixels may differ (sub-pixel text rendering) before it counts as a visual change

/**
 * Compare a candidate against a reference.
 * - fail: broken in a way nobody would approve (errors, blocked requests, blank page, empty charts).
 * - changed: structure or look differs; a person should OK it before it goes live.
 * - pass: same structure, and the pixels match within tolerance (or only numbers moved, if allowDataChange).
 */
export function compare(ref: Capture, cand: Capture, opts: { allowDataChange?: boolean; visualIsExpected?: string } = {}): Verdict {
  const r = ref.signature, c = cand.signature;
  const problems: string[] = [], changes: string[] = [], notes: string[] = [];
  const newErrors = c.pageErrors.filter(e => !r.pageErrors.includes(e));
  if (newErrors.length) problems.push(`Script errors: ${newErrors.slice(0, 3).join(" | ")}`);
  if (c.blockedRequests.length) problems.push(`Tried to load from outside the app: ${[...new Set(c.blockedRequests)].slice(0, 3).join(", ")}`);
  if (c.textLength < Math.max(20, r.textLength * 0.2)) problems.push(`Page is nearly blank (${c.textLength} characters of text vs ${r.textLength}).`);
  if (c.counts.brokenImages > r.counts.brokenImages) problems.push(`${c.counts.brokenImages - r.counts.brokenImages} image(s) failed to load.`);
  const emptyNow = c.charts.filter(x => x.marks === 0).length, emptyBefore = r.charts.filter(x => x.marks === 0).length;
  if (emptyNow > emptyBefore) problems.push(`${emptyNow - emptyBefore} chart(s) rendered empty.`);

  if (c.title !== r.title) changes.push(`Title changed: "${r.title}" → "${c.title}"`);
  const gone = r.headings.filter(h => !c.headings.includes(h)), added = c.headings.filter(h => !r.headings.includes(h));
  if (gone.length) changes.push(`Sections removed: ${gone.join("; ")}`);
  if (added.length) changes.push(`Sections added: ${added.join("; ")}`);
  if (c.charts.length !== r.charts.length) changes.push(`Charts: ${r.charts.length} → ${c.charts.length}`);
  for (const k of ["tables", "images", "buttons"]) if (c.counts[k] !== r.counts[k]) changes.push(`${k}: ${r.counts[k]} → ${c.counts[k]}`);
  if (c.counts.tableRows !== r.counts.tableRows && !opts.allowDataChange) changes.push(`Table rows: ${r.counts.tableRows} → ${c.counts.tableRows}`);

  const v = visualDiff(ref.screenshot, cand.screenshot);
  const visualChanged = v.ratio > TOLERANCE || Math.abs(v.heightChange) > 24;
  const visualText = `${(v.ratio * 100).toFixed(2)}% of pixels changed${v.heightChange ? `, page ${v.heightChange > 0 ? "taller" : "shorter"} by ${Math.abs(v.heightChange)}px` : ""}`;
  if (visualChanged && opts.visualIsExpected) notes.push(`${visualText} (${opts.visualIsExpected}).`);
  else if (visualChanged && !opts.allowDataChange) changes.push(`Looks different: ${visualText}.`);

  const status = problems.length ? "fail" : changes.length ? "changed" : "pass";
  const summary = status === "fail" ? `Failed: ${problems[0]}`
    : status === "changed" ? `Renders, but differs: ${changes[0]}${changes.length > 1 ? ` (+${changes.length - 1} more)` : ""}`
    : `Renders the same: no errors and ${v.ratio === 0 ? "0%" : `less than ${under(v.ratio * 100)}%`} pixel difference.`;
  return { status, summary, problems, changes, notes, visualDiffRatio: v.ratio, diffImage: v.image };
}

/** Checks that need no reference (first deployment). */
export function sanity(c: Capture): string[] {
  const s = c.signature, out: string[] = [];
  if (s.pageErrors.length) out.push(`Script errors: ${s.pageErrors.slice(0, 3).join(" | ")}`);
  if (s.blockedRequests.length) out.push(`Tried to load from outside the app: ${[...new Set(s.blockedRequests)].slice(0, 3).join(", ")}`);
  if (s.textLength < 20) out.push("Page is blank.");
  if (s.counts.brokenImages) out.push(`${s.counts.brokenImages} image(s) failed to load.`);
  if (s.charts.some(x => x.marks === 0)) out.push("A chart rendered empty.");
  return out;
}

/** A round number just above a percentage: 0.15 -> 0.2, 0.004 -> 0.1, 2.4 -> 3. */
const under = (pct: number) => String(pct < 1 ? (Math.floor(pct * 10) + 1) / 10 : Math.floor(pct) + 1);
