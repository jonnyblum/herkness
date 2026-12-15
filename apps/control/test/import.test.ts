import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createControlServer } from "../src/server.ts";

const fixture = readFileSync(new URL("../../../fixtures/artifacts/ample-dashboard/index.html", import.meta.url), "utf8");
const sha = createHash("sha256").update(fixture).digest("hex");
const KEY = "k".repeat(40);

async function withServer(fn: (call: (name: string, args: object) => Promise<any>, base: string) => Promise<void>) {
  const { server } = createControlServer({ port: 0, dataDir: mkdtempSync(join(tmpdir(), "al-")), connectorKey: KEY, ownerEmail: "owner@test", publicBaseUrl: "http://test" });
  await new Promise<void>(r => server.listen(0, r));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${KEY}`)));
  try { await fn((name, args) => client.callTool({ name, arguments: args as any }), base); }
  finally { await client.close(); server.close(); }
}

const args = (extra: object = {}) => ({
  source: "claude", artifact_url: "https://claude.ai/artifact/LQe8PHBJASm3FeurFTzudP",
  artifact_slug: "9d2a9f2c-4122-4653-b7e5-11d7acaf6616", artifact_version: "1794603023-0132",
  files: [{ path: "index.html", content: fixture, sha256: sha }], ...extra,
});

test("import via MCP creates a project, re-import adds a version, tampered bytes are refused", async () => {
  await withServer(async (call, base) => {
    const first = await call("import_artifact", args());
    assert.ok(!first.isError, first.content?.[0]?.text);
    const text = first.content[0].text as string;
    assert.match(text, /Created project "Ample Hydration — Performance Dashboard"/);
    assert.match(text, /1 checked against the source's hashes: intact/);
    assert.match(text, /hosted exactly as is/);
    assert.match(text, /Inter/); // unloaded font flagged
    const slug = first.structuredContent.project;

    const second = await call("import_artifact", args());
    assert.equal(second.structuredContent.project, slug);
    assert.equal(second.structuredContent.seq, 2);
    assert.equal(second.structuredContent.unchanged, true);

    const bad = await call("import_artifact", args({ files: [{ path: "index.html", content: fixture.slice(0, -10), sha256: sha }] }));
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text, /don't match/);

    assert.equal((await fetch(`${base}/o/${"x".repeat(40)}/p/${slug}`)).status, 404);
    const page = await (await fetch(`${base}/o/${KEY}/p/${slug}`)).text();
    assert.match(page, /Last imported:/);
    assert.match(page, /mcp-push/);
  });
});

test("wrong connector key gets 404", async () => {
  const { server } = createControlServer({ port: 0, dataDir: mkdtempSync(join(tmpdir(), "al-")), connectorKey: KEY, ownerEmail: "o", publicBaseUrl: "http://t" });
  await new Promise<void>(r => server.listen(0, r));
  const r = await fetch(`http://127.0.0.1:${(server.address() as any).port}/mcp/${"x".repeat(40)}`, { method: "POST", body: "{}" });
  assert.equal(r.status, 404);
  server.close();
});

test("direct upload: begin_import, PUT the file, finish_import", async () => {
  await withServer(async (call, base) => {
    const size = Buffer.byteLength(fixture);
    const begin = await call("begin_import", { artifact_slug: "9d2a9f2c-4122-4653-b7e5-11d7acaf6616", artifact_version: "v1", artifact_url: "https://claude.ai/artifact/LQe8PHBJASm3FeurFTzudP",
      files: [{ path: "index.html", sha256: sha, size }] });
    assert.ok(!begin.isError, begin.content?.[0]?.text);
    const id = begin.structuredContent.upload_id;
    assert.match(begin.content[0].text, /curl .*--data-binary @<saved copy of index.html>.*\/upload\//);

    // finishing early names what's missing
    const early = await call("finish_import", { upload_id: id });
    assert.equal(early.isError, true);
    assert.match(early.content[0].text, /Still waiting for: index.html/);

    // a corrupted upload is refused and not recorded
    const bad = await fetch(`${base}/upload/${id}/index.html`, { method: "PUT", body: fixture.slice(1) });
    assert.equal(bad.status, 422);
    // undeclared path refused
    assert.equal((await fetch(`${base}/upload/${id}/other.js`, { method: "PUT", body: "x" })).status, 404);

    const ok = await fetch(`${base}/upload/${id}/index.html`, { method: "PUT", body: fixture });
    assert.equal(ok.status, 200);

    const done = await call("finish_import", { upload_id: id });
    assert.ok(!done.isError, done.content?.[0]?.text);
    assert.match(done.content[0].text, /Created project/);
    assert.match(done.content[0].text, /1 checked against the source's hashes: intact/);

    // single use
    const again = await call("finish_import", { upload_id: id });
    assert.equal(again.isError, true);
    assert.equal((await fetch(`${base}/upload/${id}/index.html`, { method: "PUT", body: fixture })).status, 404);
  });
});
