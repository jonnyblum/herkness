// End to end: import -> owner signs in -> publish -> custom domain -> viewers sign in and see the app.
import { test, after } from "node:test";
import { closeBrowser } from "../src/verify.ts";
after(() => closeBrowser());
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { request } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createControlServer } from "../src/server.ts";

const fixture = readFileSync(new URL("../../../fixtures/artifacts/ample-dashboard/index.html", import.meta.url), "utf8");
const sha = createHash("sha256").update(fixture).digest("hex");
const KEY = "k".repeat(40);
const CONTROL = "control.test";
const APP = "dash.client.test";
const APPS = "apps.test";

type Res = { status: number; headers: Record<string, any>; body: string };

test("import publishes a public link; owner can switch to sign-in on a custom domain; viewers sign in by magic link", async () => {
  const mail: Array<{ to: string; text: string }> = [];
  const { server } = createControlServer({ port: 0, dataDir: mkdtempSync(join(tmpdir(), "al-")), connectorKey: KEY, ownerEmail: "Owner@Agency.com",
    publicBaseUrl: `https://${CONTROL}`, appsBaseUrl: `https://${APPS}`, mailer: { describe: "test", async send(to, _s, text) { mail.push({ to, text }); } } });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as any).port;
  try {

  const http = (host: string, method: string, path: string, opts: { cookie?: string; form?: Record<string, string>; origin?: string } = {}) =>
    new Promise<Res>((resolve, reject) => {
      const body = opts.form ? new URLSearchParams(opts.form).toString() : undefined;
      const req = request({ host: "127.0.0.1", port, method, path, headers: {
        host, ...(opts.cookie ? { cookie: opts.cookie } : {}), ...(body ? { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body) } : {}),
        ...(opts.origin ? { origin: opts.origin } : {}) } }, r => {
        let data = ""; r.setEncoding("utf8"); r.on("data", c => data += c); r.on("end", () => resolve({ status: r.statusCode!, headers: r.headers, body: data }));
      });
      req.on("error", reject); if (body) req.write(body); req.end();
    });

  const signIn = async (host: string, email: string): Promise<string | undefined> => {
    const before = mail.length;
    const r = await http(host, "POST", "/__al/login", { form: { email, return_to: "/" } });
    assert.equal(r.status, 200);
    assert.match(r.body, /If this address has access/); // same answer either way
    if (mail.length === before) return undefined;
    const token = mail.at(-1)!.text.match(/\/__al\/auth\?t=([A-Za-z0-9_-]+)/)![1];
    const a = await http(host, "GET", `/__al/auth?t=${token}`);
    assert.equal(a.status, 303);
    const reuse = await http(host, "GET", `/__al/auth?t=${token}`);
    assert.equal(reuse.status, 400, "a link works once");
    return String(a.headers["set-cookie"]).split(";")[0];
  };

  // 1. Import through MCP (as Claude would): stages a deployment.
  const client = new Client({ name: "t", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp/${KEY}`), ));
  const imp: any = await client.callTool({ name: "import_artifact", arguments: { artifact_slug: "9d2a", files: [{ path: "index.html", content: fixture, sha256: sha }] } });
  assert.ok(!imp.isError, imp.content?.[0]?.text);
  const slug = imp.structuredContent.project, dep = imp.structuredContent.deployment;
  assert.match(dep, /^dep_/);
  assert.equal(imp.structuredContent.published, true, imp.content[0].text);
  const link: string = imp.structuredContent.url;
  assert.match(link, new RegExp(`^https://${APPS}/ample-hydration-performance-dashboard-[a-z0-9]{12}/$`));
  assert.match(imp.content[0].text, /^LIVE: https:\/\/apps\.test\//m);

  // Re-sending identical bytes changes nothing.
  const same: any = await client.callTool({ name: "import_artifact", arguments: { artifact_slug: "9d2a", files: [{ path: "index.html", content: fixture, sha256: sha }] } });
  assert.equal(same.structuredContent.unchanged, true);
  assert.equal(same.structuredContent.deployment, null);

  // A changed version that drops a section is held, not published.
  const edited = fixture.replace(/<h2 class="blocktitle">Every ad set<\/h2>/, "");
  assert.notEqual(edited, fixture);
  const ch: any = await client.callTool({ name: "import_artifact", arguments: { artifact_slug: "9d2a", files: [{ path: "index.html", content: edited, sha256: createHash("sha256").update(edited).digest("hex") }] } });
  assert.equal(ch.structuredContent.verification, "changed", ch.content[0].text);
  assert.equal(ch.structuredContent.published, false);
  assert.match(ch.content[0].text, /Sections removed: Every ad set/);
  assert.match(ch.content[0].text, /Held for your OK/);
  await client.close();

  // 0. The public link works without sign-in, on the apps origin only.
  const pub = await http(APPS, "GET", new URL(link).pathname);
  assert.equal(pub.status, 200);
  assert.match(pub.body, /Ample Hydration — Performance Dashboard/);
  assert.equal(pub.headers["set-cookie"], undefined);
  assert.ok(pub.body.includes('<h2 class="blocktitle">Every ad set</h2>'), "the held version did not replace the live one");
  assert.equal((await http(APPS, "GET", "/console")).status, 404);
  const root = await http(CONTROL, "GET", "/");
  assert.equal(root.status, 302);
  assert.equal(root.headers.location, link);
  assert.equal((await http(APPS, "GET", "/ample-hydration-performance-dashboard-zzzzzzzzzzzz/")).status, 404);

  // 2. Console requires the owner.
  assert.equal((await http(CONTROL, "GET", "/console")).status, 303);
  assert.equal(await signIn(CONTROL, "stranger@else.com"), undefined, "no link for non-owners");
  const owner = (await signIn(CONTROL, "owner@agency.com"))!;
  const consolePage = await http(CONTROL, "GET", `/console/p/${slug}`, { cookie: owner });
  assert.equal(consolePage.status, 200);
  assert.match(consolePage.body, /Last imported <b>just now<\/b>/);
  assert.match(consolePage.body, /Serve the Inter font[^<]*<\/label>/);
  assert.match(consolePage.body, /name="font_inter" checked/, "analysis proposed the Inter layer");

  // 3. Preview is owner-only and serves the bundle with our layer.
  const prev = await http(CONTROL, "GET", `/preview/${dep}/`, { cookie: owner });
  assert.equal(prev.status, 200);
  assert.ok(prev.body.includes('href="__al/layer.css"'));
  assert.equal((await http(CONTROL, "GET", `/preview/${dep}/`)).status, 303);
  assert.equal((await http(CONTROL, "GET", `/preview/${dep}/__al/layer.css`, { cookie: owner })).status, 200);

  // 4. Cross-site form posts are refused.
  assert.equal((await http(CONTROL, "POST", `/console/p/${slug}`, { cookie: owner, origin: "https://evil.test", form: { do: "promote", deployment: dep } })).status, 403);

  // 5. Publish, add domain and a viewer domain.
  for (const form of [{ do: "access", access: "signin" }, { do: "add_domain", hostname: APP }, { do: "add_viewer", pattern: "@client.test" }]) {
    const r = await http(CONTROL, "POST", `/console/p/${slug}`, { cookie: owner, origin: `https://${CONTROL}`, form });
    assert.equal(r.status, 303);
    assert.doesNotMatch(decodeURIComponent(r.headers.location), /Couldn't|Enter/);
  }

  // Switching to sign-in takes the public link down at once.
  assert.equal((await http(APPS, "GET", new URL(link).pathname)).status, 404);

  // 6. The app: login required, viewer domain admitted, others not, owner session doesn't leak across hosts.
  const anon = await http(APP, "GET", "/");
  assert.equal(anon.status, 303);
  assert.match(anon.headers.location, /^\/__al\/login\?return_to=%2F/);
  assert.equal((await http(APP, "GET", "/", { cookie: owner })).status, 303, "control-host session is not valid on the app host");
  assert.equal(await signIn(APP, "someone@other.test"), undefined);
  const viewer = (await signIn(APP, "jane@client.test"))!;
  const app = await http(APP, "GET", "/", { cookie: viewer });
  assert.equal(app.status, 200);
  assert.match(app.body, /Ample Hydration — Performance Dashboard/);
  assert.equal(app.headers["cache-control"], "private, no-cache");
  const font = await http(APP, "GET", "/__al/fonts/inter-latin-wght-normal.woff2", { cookie: viewer });
  assert.equal(font.status, 200);
  assert.equal(font.headers["content-type"], "font/woff2");

  // 7. Revoking access takes effect on the next request.
  await http(CONTROL, "POST", `/console/p/${slug}`, { cookie: owner, origin: `https://${CONTROL}`, form: { do: "remove_viewer", pattern: "@client.test" } });
  assert.equal((await http(APP, "GET", "/", { cookie: viewer })).status, 403);

  // 8. Unknown hosts get nothing.
  assert.equal((await http("random.test", "GET", "/")).status, 404);
  } finally { server.close(); }
});
