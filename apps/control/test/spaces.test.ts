// Spaces on their own subdomains: nike.herkness.test/<path>/, old addresses kept as aliases.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { request } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createControlServer } from "../src/server.ts";
import { closeBrowser } from "../src/verify.ts";
after(() => closeBrowser());

const fixture = readFileSync(new URL("../../../fixtures/artifacts/ample-dashboard/index.html", import.meta.url), "utf8");
const KEY = "k".repeat(40);

test("links live at <space>.herkness/<readable path>/ and old addresses keep working", async () => {
  const { server, accounts } = createControlServer({ port: 0, dataDir: mkdtempSync(join(tmpdir(), "al-")), connectorKey: KEY, ownerEmail: "jonny@newedition.test",
    publicBaseUrl: "https://herkness.test", appsBaseUrl: "https://old-apps.test", spacesDomain: "herkness.test", aliasControlHosts: ["old-control.test"],
    mailer: { describe: "t", async send() {} } });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as any).port;
  const http = (host: string, path: string) => new Promise<{ status: number; headers: any; body: string }>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, headers: { host } }, r => { let d = ""; r.on("data", c => d += c); r.on("end", () => resolve({ status: r.statusCode!, headers: r.headers, body: d })); });
    req.on("error", reject); req.end();
  });
  const client = new Client({ name: "t", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp/${KEY}`)));
  try {
    const r: any = await client.callTool({ name: "publish", arguments: { artifact_slug: "a1", files: [{ path: "index.html", content: fixture, sha256: createHash("sha256").update(fixture).digest("hex") }] } });
    assert.equal(r.structuredContent.url, "https://jonny.herkness.test/ample/");
    assert.match(r.content[0].text, /^LIVE: https:\/\/jonny\.herkness\.test\/ample\/$/m);

    const w = await http("jonny.herkness.test", "/ample/");
    assert.equal(w.status, 200);
    // A link preview: full name and a picture of the artifact.
    assert.match(w.body, /<meta property="og:title" content="Ample Hydration — Performance Dashboard">/);
    assert.match(w.body, /<meta property="og:image" content="https:\/\/jonny\.herkness\.test\/ample\/__preview\.png">/);
    const img = await new Promise<{ status: number; type: string; bytes: Buffer }>((resolve, reject) => {
      const q = request({ host: "127.0.0.1", port, path: "/ample/__preview.png", headers: { host: "jonny.herkness.test" } }, r => { const b: Buffer[] = []; r.on("data", c => b.push(c)); r.on("end", () => resolve({ status: r.statusCode!, type: String(r.headers["content-type"]), bytes: Buffer.concat(b) })); });
      q.on("error", reject); q.end();
    });
    assert.equal(img.status, 200);
    assert.equal(img.type, "image/png");
    const iw = img.bytes.readUInt32BE(16), ih = img.bytes.readUInt32BE(20);
    assert.ok(Math.abs(iw / ih - 1.905) < 0.02, `preview is about 1.91:1 (${iw}x${ih})`);
    const src = w.body.match(/src="(\/v\/[^"]+)"/)![1];
    const c = await http("jonny.herkness.test", src);
    assert.equal(c.status, 200);
    assert.match(c.headers["content-security-policy"], /^sandbox /);
    assert.equal((await http("jonny.herkness.test", "/ample")).status, 301);
    assert.equal((await http("jonny.herkness.test", "/nope/")).status, 404);
    assert.equal((await http("nobody.herkness.test", "/")).status, 404);

    const door = await http("jonny.herkness.test", "/");
    assert.doesNotMatch(door.body, /Ample Hydration/, "public links aren't listed on the front door");

    // The product moved; old addresses redirect people but still answer the connector.
    const old = await http("old-control.test", "/s");
    assert.equal(old.status, 301);
    assert.equal(old.headers.location, "https://herkness.test/s");
    assert.equal((await http("www.herkness.test", "/")).status, 301);

    // Renaming the space's address moves its links.
    const sp = accounts.spacesFor(accounts.userByEmail("jonny@newedition.test")!.id)[0];
    assert.equal(accounts.setSubdomain(sp.id, "admin", "t"), "That name is reserved.");
    assert.equal(accounts.setSubdomain(sp.id, "newedition", "t"), "");
    assert.equal((await http("newedition.herkness.test", "/ample/")).status, 200);
    const mine: any = await client.callTool({ name: "my_links", arguments: {} });
    assert.match(mine.content[0].text, /https:\/\/newedition\.herkness\.test\/ample\//);

    // Choosing a link name: the old one redirects; private things get no preview.
    const ch: any = await client.callTool({ name: "update_settings", arguments: { artifact: "Ample Hydration — Performance Dashboard", link_name: "Ample Q4" } });
    assert.match(ch.content[0].text, /newedition\.herkness\.test\/ample-q4\//);
    const moved = await http("newedition.herkness.test", "/ample/?x=1");
    assert.equal(moved.status, 301);
    assert.equal(moved.headers.location, "/ample-q4/?x=1");
    await client.callTool({ name: "update_settings", arguments: { artifact: "Ample Hydration — Performance Dashboard", visibility: "private" } });
    assert.equal((await http("newedition.herkness.test", "/ample-q4/__preview.png")).status, 404);
    const priv = await http("newedition.herkness.test", "/ample-q4/");
    assert.doesNotMatch(priv.body, /og:image/);
  } finally { await client.close().catch(() => {}); server.close(); }
});

test("existing long links are shortened once, and the long ones keep working", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "al-"));
  const cfg = { port: 0, dataDir, connectorKey: KEY, ownerEmail: "jonny@newedition.test", ownerSubdomain: "newedition",
    publicBaseUrl: "https://herkness.test", appsBaseUrl: "https://old-apps.test", spacesDomain: "herkness.test", mailer: { describe: "t", async send() {} } };
  const first = createControlServer(cfg);
  const sp = first.accounts.spacesFor(first.accounts.userByEmail("jonny@newedition.test")!.id)[0];
  const pid = first.accounts.createPortal(sp.id, "Ample Hydration Performance Dashboard", [], "t").id;
  // As it was before short links: the whole name, and the meta marker not yet written.
  first.accounts.store.db.prepare("UPDATE portals SET space_path = 'ample-hydration-performance-dashboard' WHERE id = ?").run(pid);
  first.accounts.store.db.prepare("DELETE FROM meta").run();
  const { server, accounts } = createControlServer(cfg);
  assert.equal(accounts.targetInSpace(sp.id, "ample")?.row.id, pid);
  assert.equal(accounts.pathRedirect(sp.id, "ample-hydration-performance-dashboard"), "ample");
  // Chosen names are left alone.
  assert.equal(accounts.setPath("portal", pid, "q4-numbers", "t"), "");
  first.accounts.store.db.prepare("DELETE FROM meta").run();
  const again = createControlServer(cfg);
  assert.equal(again.accounts.targetInSpace(sp.id, "q4-numbers")?.row.id, pid);
  server.close(); first.server.close(); again.server.close();
});
