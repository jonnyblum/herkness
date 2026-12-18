import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildBundle, injectLayer } from "../src/build.ts";

const src = readFileSync(new URL("../../../fixtures/artifacts/ample-dashboard/index.html", import.meta.url));

test("bundle keeps the artifact intact apart from one injected link", () => {
  const b = buildBundle([{ path: "index.html", contentType: "text/html", bytes: src }], { fonts: ["inter"], hide: [], shim: true });
  assert.ok(new TextDecoder().decode(b.files.find(f => f.path === "index.html")!.bytes).indexOf("data-assignlink=\"shim\"") < new TextDecoder().decode(b.files.find(f => f.path === "index.html")!.bytes).indexOf("<style"));
  const html = new TextDecoder().decode(b.files.find(f => f.path === "index.html")!.bytes);
  const original = src.toString("utf8");
  const link = '<link rel="stylesheet" href="__al/layer.css" data-assignlink="layer">';
  assert.equal(html.replace(link, "").replace('<script src="__al/shim.js" data-assignlink="shim"></script>', ""), original);
  assert.ok(html.indexOf(link) < html.indexOf("</head>"));
  assert.ok(html.indexOf(link) > html.lastIndexOf("</style>", html.indexOf("</head>")));
  const css = new TextDecoder().decode(b.files.find(f => f.path === "__al/layer.css")!.bytes);
  assert.match(css, /font-family:"Inter"/);
  assert.equal(b.files.filter(f => f.path.startsWith("__al/fonts/")).length, 4);
});

test("same input, same bytes", () => {
  const a = buildBundle([{ path: "index.html", contentType: "text/html", bytes: src }], { fonts: ["inter"], hide: [".admin"] });
  const b = buildBundle([{ path: "index.html", contentType: "text/html", bytes: src }], { fonts: ["inter"], hide: [".admin"] });
  assert.deepEqual(a.files.map(f => f.sha256), b.files.map(f => f.sha256));
});

test("injection is idempotent and works without a head", () => {
  assert.equal(injectLayer(injectLayer("<html><head></head></html>")).match(/data-assignlink/g)!.length, 1);
  assert.match(injectLayer("<body>x</body>"), /^<link[^>]+><body>/);
  // A page with no head or body tags: the link must never go before the doctype (quirks mode).
  assert.match(injectLayer("<!doctype html><title>T</title><p>x"), /^<!doctype html><link[^>]+data-assignlink="layer"><title>/);
});

test("shim keeps a storage-using page alive in the sandbox", async () => {
  const { captureFiles, closeBrowser } = await import("../../../apps/control/src/verify.ts");
  const page = '<!doctype html><html><head><script>localStorage.setItem("k","v");document.title=localStorage.getItem("k")</script></head><body><h1>ok</h1><p>' + "text ".repeat(20) + "</p></body></html>";
  const src = [{ path: "index.html", contentType: "text/html", bytes: new TextEncoder().encode(page) }];
  const without = buildBundle(src, { fonts: [], hide: [], shim: false });
  const withShim = buildBundle(src, { fonts: [], hide: [], shim: true });
  const toMap = (b: any) => new Map(b.files.map((f: any) => [f.path, { bytes: f.bytes, contentType: f.contentType }]));
  const a = await captureFiles(toMap(without) as any), c = await captureFiles(toMap(withShim) as any);
  await closeBrowser();
  assert.ok(a.signature.pageErrors.length > 0, "without the shim the sandbox breaks localStorage");
  assert.deepEqual(c.signature.pageErrors, []);
  assert.equal(c.signature.title, "v");
});
