// The legacy single-owner connector (/mcp/:key) and the direct-upload path.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createControlServer } from "../src/server.ts";
import { closeBrowser } from "../src/verify.ts";
after(() => closeBrowser());

const fixture = readFileSync(new URL("../../../fixtures/artifacts/ample-dashboard/index.html", import.meta.url), "utf8");
const sha = createHash("sha256").update(fixture).digest("hex");
const KEY = "k".repeat(40);
const cfg = () => ({ port: 0, dataDir: mkdtempSync(join(tmpdir(), "al-")), connectorKey: KEY, ownerEmail: "owner@agency.test",
  publicBaseUrl: "https://app.test", appsBaseUrl: "https://apps.test", mailer: { describe: "test", async send() {} } });

async function withClient(fn: (call: (name: string, args: object) => Promise<any>, base: string) => Promise<void>) {
  const { server } = createControlServer(cfg());
  await new Promise<void>(r => server.listen(0, r));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${KEY}`)));
  try { await fn((name, args) => client.callTool({ name, arguments: args as any }), base); }
  finally { await client.close().catch(() => {}); server.close(); }
}

const args = (extra: object = {}) => ({ artifact_url: "https://claude.ai/artifact/LQe8", artifact_slug: "9d2a", artifact_version: "v1", files: [{ path: "index.html", content: fixture, sha256: sha }], ...extra });

test("legacy key: publish, re-send unchanged, tampered bytes refused", async () => {
  await withClient(async call => {
    const first = await call("import_artifact", args());
    assert.ok(!first.isError, first.content?.[0]?.text);
    assert.match(first.content[0].text, /^LIVE: https:\/\/apps\.test\//);
    assert.match(first.content[0].text, /Manage it: https:\/\/app\.test\/s\/a\//, "the owner is a claimed account");
    assert.equal(first.structuredContent.report, first.content[0].text);
    const again = await call("publish", args());
    assert.equal(again.structuredContent.unchanged, true);
    assert.equal(again.structuredContent.project, first.structuredContent.project);
    assert.match(again.content[0].text, /hasn't changed since the last publish/);
    const bad = await call("publish", args({ files: [{ path: "index.html", content: fixture.slice(0, -10), sha256: sha }] }));
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text, /doesn't match the original/);
  });
});

test("direct upload: declare, PUT, call again", async () => {
  await withClient(async (call, base) => {
    const declare = () => call("publish", { artifact_slug: "up1", files: [{ path: "index.html", sha256: sha }] });
    const first = await declare();
    assert.equal(first.structuredContent.status, "awaiting_upload");
    assert.match(first.structuredContent.upload_commands[0], /^curl .*\/upload\//);
    assert.match(first.structuredContent.next, /call publish again/);
    const url = first.structuredContent.upload_commands[0].match(/'(https:[^']+\/upload\/[^']+)'/)[1].replace("https://app.test", base);
    assert.equal((await fetch(url, { method: "PUT", body: fixture.slice(1) })).status, 422);
    assert.equal((await fetch(url.replace("index.html", "x.js"), { method: "PUT", body: "x" })).status, 404);
    assert.equal((await fetch(url, { method: "PUT", body: fixture })).status, 200);
    const done = await declare();
    assert.equal(done.structuredContent.status, "live", done.content[0].text);
    assert.equal((await fetch(url, { method: "PUT", body: fixture })).status, 404, "single use");
  });
});

test("wrong key and missing token are refused", async () => {
  const { server } = createControlServer(cfg());
  await new Promise<void>(r => server.listen(0, r));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  assert.equal((await fetch(`${base}/mcp/${"x".repeat(40)}`, { method: "POST", body: "{}" })).status, 404);
  assert.equal((await fetch(`${base}/mcp`, { method: "POST", body: "{}" })).status, 401);
  server.close();
});
