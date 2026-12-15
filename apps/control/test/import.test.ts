import { test, after } from "node:test";
import { closeBrowser } from "../src/verify.ts";
after(() => closeBrowser());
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
  const { server } = createControlServer({ port: 0, dataDir: mkdtempSync(join(tmpdir(), "al-")), connectorKey: KEY, ownerEmail: "owner@test.com", publicBaseUrl: "http://test", mailer: { describe: "test", async send() {} } });
  await new Promise<void>(r => server.listen(0, r));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${KEY}`)));
  try { await fn((name, args) => client.callTool({ name, arguments: args as any }), base); }
  finally { await client.close().catch(() => {}); server.close(); }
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
    assert.match(text, /Handled: assignlink serves Inter/);
    const slug = first.structuredContent.project;

    const second = await call("import_artifact", args());
    assert.equal(second.structuredContent.project, slug);
    assert.equal(second.structuredContent.seq, 2);
    assert.equal(second.structuredContent.unchanged, true);

    const bad = await call("import_artifact", args({ files: [{ path: "index.html", content: fixture.slice(0, -10), sha256: sha }] }));
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text, /don't match/);

    assert.match(text, /Built deployment dep_/);
    assert.match(text, /Render check against the original artifact[^:]*: Renders the same/);
    assert.match(text, /It matched the original, so it's published/);
  });
});

test("wrong connector key gets 404", async () => {
  const { server } = createControlServer({ port: 0, dataDir: mkdtempSync(join(tmpdir(), "al-")), connectorKey: KEY, ownerEmail: "o@t.com", publicBaseUrl: "http://t", mailer: { describe: "test", async send() {} } });
  await new Promise<void>(r => server.listen(0, r));
  const r = await fetch(`http://127.0.0.1:${(server.address() as any).port}/mcp/${"x".repeat(40)}`, { method: "POST", body: "{}" });
  assert.equal(r.status, 404);
  server.close();
});

test("direct upload inside import_artifact: declare, PUT, call again", async () => {
  await withServer(async (call, base) => {
    const declare = () => call("import_artifact", { artifact_slug: "9d2a9f2c-4122-4653-b7e5-11d7acaf6616", artifact_version: "v1",
      artifact_url: "https://claude.ai/artifact/LQe8PHBJASm3FeurFTzudP", files: [{ path: "index.html", sha256: sha }] });

    const first = await declare();
    assert.ok(!first.isError, first.content?.[0]?.text);
    assert.equal(first.structuredContent.status, "awaiting_upload");
    assert.match(first.structuredContent.upload_commands[0], /^curl .*\/upload\//);
    assert.match(first.structuredContent.next, /call import_artifact again/);
    const url = (first.content[0].text as string).match(/'(http[^']+\/upload\/[^']+)'/)![1].replace("http://test", base);

    // asking again before uploading returns the same link, not a new upload
    const again = await declare();
    assert.equal(again.structuredContent.status, "awaiting_upload");
    assert.ok((again.content[0].text as string).includes(url.replace(base, "http://test")));

    assert.equal((await fetch(url, { method: "PUT", body: fixture.slice(1) })).status, 422); // changed bytes refused
    assert.equal((await fetch(url.replace("index.html", "other.js"), { method: "PUT", body: "x" })).status, 404); // undeclared path
    const ok = await fetch(url, { method: "PUT", body: fixture });
    assert.equal(ok.status, 200);

    const done = await declare();
    assert.ok(!done.isError, done.content?.[0]?.text);
    assert.match(done.content[0].text, /Created project/);
    assert.equal(done.structuredContent.report, done.content[0].text);
    assert.match(done.content[0].text, /1 checked against the source's hashes: intact/);

    assert.equal((await fetch(url, { method: "PUT", body: fixture })).status, 404); // single use
    const next = await declare(); // a later identical call starts a fresh upload
    assert.equal(next.structuredContent.status, "awaiting_upload");
  });
});
