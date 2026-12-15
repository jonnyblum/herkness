import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildBundle, injectLayer } from "../src/build.ts";

const src = readFileSync(new URL("../../../fixtures/artifacts/ample-dashboard/index.html", import.meta.url));

test("bundle keeps the artifact intact apart from one injected link", () => {
  const b = buildBundle([{ path: "index.html", contentType: "text/html", bytes: src }], { fonts: ["inter"], hide: [] });
  const html = new TextDecoder().decode(b.files.find(f => f.path === "index.html")!.bytes);
  const original = src.toString("utf8");
  const link = '<link rel="stylesheet" href="__al/layer.css" data-assignlink="layer">';
  assert.equal(html.replace(link, ""), original);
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
});
