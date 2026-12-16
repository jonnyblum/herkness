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
    assert.equal(r.structuredContent.url, "https://jonny.herkness.test/ample-hydration-performance-dashboard/");
    assert.match(r.content[0].text, /^LIVE: https:\/\/jonny\.herkness\.test\/ample-hydration-performance-dashboard\/$/m);

    const w = await http("jonny.herkness.test", "/ample-hydration-performance-dashboard/");
    assert.equal(w.status, 200);
    const src = w.body.match(/src="(\/v\/[^"]+)"/)![1];
    const c = await http("jonny.herkness.test", src);
    assert.equal(c.status, 200);
    assert.match(c.headers["content-security-policy"], /^sandbox /);
    assert.equal((await http("jonny.herkness.test", "/ample-hydration-performance-dashboard")).status, 301);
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
    assert.equal((await http("newedition.herkness.test", "/ample-hydration-performance-dashboard/")).status, 200);
    const mine: any = await client.callTool({ name: "my_links", arguments: {} });
    assert.match(mine.content[0].text, /https:\/\/newedition\.herkness\.test\/ample-hydration-performance-dashboard\//);
  } finally { await client.close().catch(() => {}); server.close(); }
});
