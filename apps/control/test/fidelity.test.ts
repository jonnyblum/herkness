// Fidelity: React artifacts build with Claude's libraries; fonts a page asks for are served.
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
import { fontRegistry } from "../../../packages/builder/src/build.ts";
after(() => closeBrowser());

const KEY = "k".repeat(40);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

test("font library has the common families with licences", () => {
  const r = fontRegistry();
  assert.ok(Object.keys(r).length >= 100, `only ${Object.keys(r).length} families`);
  for (const id of ["inter", "roboto", "open-sans", "montserrat", "ibm-plex-sans", "jetbrains-mono", "playfair-display"]) assert.ok(r[id]?.files.length, id);
});

test("React artifact and a page asking for IBM Plex Sans publish in one message each", async () => {
  const { server, store } = createControlServer({ port: 0, dataDir: mkdtempSync(join(tmpdir(), "al-")), connectorKey: KEY, ownerEmail: "o@a.test",
    publicBaseUrl: "https://app.test", appsBaseUrl: "https://apps.test", mailer: { describe: "test", async send() {} } });
  await new Promise<void>(r => server.listen(0, r));
  const client = new Client({ name: "t", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(server.address() as any).port}/mcp/${KEY}`)));
  try {
    const jsx = readFileSync(new URL("../../../fixtures/artifacts/react-sales/App.jsx", import.meta.url), "utf8");
    const r: any = await client.callTool({ name: "publish", arguments: { artifact_slug: "react1", files: [{ path: "App.jsx", content: jsx, sha256: sha(jsx) }] } });
    assert.equal(r.structuredContent.status, "live", r.content[0].text);
    assert.match(r.content[0].text, /^LIVE: /m);
    assert.match(r.content[0].text, /Published "Sales overview"/);
    const p = store.getProject(r.structuredContent.project)!;
    const files = store.db.prepare("SELECT path FROM deployment_files WHERE deployment_id = ?").all(p.live_deployment_id) as Array<{ path: string }>;
    assert.deepEqual(files.map(f => f.path).filter(x => !x.startsWith("__al/")).sort(), ["app.css", "app.js", "index.html"]);

    const html = `<!doctype html><html><head><title>Plex page</title><style>body{font-family:"IBM Plex Sans",sans-serif}</style></head><body><h1>Quarterly numbers</h1><p>${"Text ".repeat(40)}</p></body></html>`;
    const r2: any = await client.callTool({ name: "publish", arguments: { artifact_slug: "plex", files: [{ path: "index.html", content: html, sha256: sha(html) }] } });
    assert.equal(r2.structuredContent.status, "live", r2.content[0].text);
    assert.match(r2.content[0].text, /assignlink serves IBM Plex Sans/);
    const p2 = store.getProject(r2.structuredContent.project)!;
    const fontFiles = store.db.prepare("SELECT path FROM deployment_files WHERE deployment_id = ? AND path LIKE '__al/fonts/%'").all(p2.live_deployment_id) as Array<{ path: string }>;
    assert.ok(fontFiles.some(f => f.path.includes("ibm-plex-sans")), "the font is in the bundle");

    const badJsx = `import pad from "left-pad";\nexport default function X(){ return <div className="p-4"><h1>Padded</h1>{pad("a", 3)}</div> }`;
    const r3: any = await client.callTool({ name: "publish", arguments: { artifact_slug: "bad", files: [{ path: "App.jsx", content: badJsx, sha256: sha(badJsx) }] } });
    assert.match(r3.content[0].text, /Needs fixing: Imports left-pad, which Claude's runtime doesn't provide/);
    assert.notEqual(r3.structuredContent.status, "live", "blocked parts are never auto-published");
  } finally { await client.close().catch(() => {}); server.close(); }
});
