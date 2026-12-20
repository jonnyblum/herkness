// End to end through the real HTTP server:
// connect (OAuth, anonymous) -> publish -> live link + claim link -> sandboxed serving ->
// claim with email -> visibility + viewer sign-in -> portal -> custom domain -> web publish.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { request } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createControlServer } from "../src/server.ts";
import { closeBrowser } from "../src/verify.ts";
after(() => closeBrowser());

const fixture = readFileSync(new URL("../../../fixtures/artifacts/ample-dashboard/index.html", import.meta.url), "utf8");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const CONTROL = "app.test", APPS = "apps.test", CUSTOM = "reports.client.test";
type Res = { status: number; headers: Record<string, any>; body: string };

test("connect, publish, claim, share, portal, domain", async () => {
  const mail: Array<{ to: string; text: string }> = [];
  const { server, accounts } = createControlServer({
    port: 0, dataDir: mkdtempSync(join(tmpdir(), "al-")), publicBaseUrl: `https://${CONTROL}`, appsBaseUrl: `https://${APPS}`,
    mailer: { describe: "test", async send(to, _s, text) { mail.push({ to, text }); } },
    domainProvider: { configured: true, async attach() { return { id: "d1", records: [{ type: "CNAME", name: CUSTOM, value: "edge.test" }], active: true }; }, async refresh() { return { records: [], active: true }; }, async detach() {} },
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}`;
  const http = (host: string, method: string, path: string, opts: { cookie?: string; form?: Record<string, string | string[]>; origin?: string } = {}) =>
    new Promise<Res>((resolve, reject) => {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(opts.form ?? {})) for (const x of ([] as string[]).concat(v)) params.append(k, x);
      const body = opts.form ? params.toString() : undefined;
      const req = request({ host: "127.0.0.1", port, method, path, headers: { host, accept: "text/html,application/xhtml+xml,*/*;q=0.8", ...(opts.cookie ? { cookie: opts.cookie } : {}), ...(body ? { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body) } : {}), ...(opts.origin ? { origin: opts.origin } : {}) } }, r => {
        let d = ""; r.setEncoding("utf8"); r.on("data", c => d += c); r.on("end", () => resolve({ status: r.statusCode!, headers: r.headers, body: d }));
      });
      req.on("error", reject); if (body) req.write(body); req.end();
    });
  const cookieOf = (r: Res) => String(r.headers["set-cookie"] ?? "").split(";")[0];
  const signIn = async (host: string, email: string, returnTo: string, extra: Record<string, string> = {}, cookie?: string) => {
    const before = mail.length;
    const r = await http(host, "POST", "/__al/login", { form: { email, return_to: returnTo, ...extra }, cookie });
    assert.equal(r.status, 200);
    if (mail.length === before) return undefined;
    const m = mail.at(-1)!.text.match(/https:\/\/[^/]+(\/(?:__al\/)?auth)\?t=([A-Za-z0-9_-]+)/)!;
    const a = await http(host, "GET", `${m[1]}?t=${m[2]}`);
    assert.equal(a.status, 303);
    return cookieOf(a);
  };

  try {
    // ---- 1. Connect: discovery, registration, one-click authorize (anonymous), PKCE token ----
    const unauth = await fetch(`${base}/mcp`, { method: "POST", body: "{}" });
    assert.equal(unauth.status, 401);
    assert.match(unauth.headers.get("www-authenticate") ?? "", /resource_metadata="https:\/\/app\.test\/\.well-known\/oauth-protected-resource"/);
    const meta = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json();
    assert.equal(meta.code_challenge_methods_supported[0], "S256");
    const reg = await (await fetch(`${base}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] }) })).json();
    const verifier = randomBytes(32).toString("base64url");
    const q = new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: "https://claude.ai/api/mcp/auth_callback", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "xyz" });
    const authPage = await http(CONTROL, "GET", `/oauth/authorize?${q}`);
    assert.match(authPage.body, /<button type="submit">Connect<\/button>/);
    assert.match(authPage.body, /No account needed/);
    const authz = await http(CONTROL, "POST", "/oauth/authorize", { form: Object.fromEntries(q) });
    assert.equal(authz.status, 302);
    const back = new URL(authz.headers.location);
    assert.equal(back.searchParams.get("state"), "xyz");
    const tok = await (await fetch(`${base}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code")!, redirect_uri: "https://claude.ai/api/mcp/auth_callback", client_id: reg.client_id, code_verifier: verifier }) })).json();
    assert.ok(tok.access_token && tok.refresh_token);
    const bad = await fetch(`${base}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code")!, redirect_uri: "https://claude.ai/api/mcp/auth_callback", client_id: reg.client_id, code_verifier: verifier }) });
    assert.equal(bad.status, 400, "a code works once");

    const client = new Client({ name: "claude", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${tok.access_token}` } } }));
    const tools = (await client.listTools()).tools.map(t => t.name).sort();
    assert.deepEqual(tools, ["custom_domain", "import_artifact", "list_projects", "make_portal", "my_links", "publish", "update_settings"]);

    // ---- 2. Publish: one call, live link first, claim link for the anonymous space ----
    const pub: any = await client.callTool({ name: "publish", arguments: { artifact_slug: "9d2a", artifact_url: "https://claude.ai/artifact/X", context: "Meta Ads export, 9/10–11/13", files: [{ path: "index.html", content: fixture, sha256: sha(fixture) }] } });
    assert.ok(!pub.isError, pub.content?.[0]?.text);
    const text: string = pub.content[0].text;
    const link = text.match(/^LIVE: (https:\/\/apps\.test\/[a-z0-9-]+\/)$/m)![1];
    const claimUrl = text.match(/Claim your space to keep it \(no password\): (https:\/\/app\.test\/claim\/\S+)/)![1];
    assert.match(text, /Published "Ample Hydration — Performance Dashboard"\. It renders the same as the original/);
    assert.match(text, /Who can open it: anyone with the link\./);
    assert.match(text, /Around it \(its code is unchanged\): Herkness serves Inter/);
    assert.doesNotMatch(text, /dep_|src_|sha256/, "no internal ids in the reply");
    const slug = pub.structuredContent.project;

    // A second, different artifact for the portal later.
    const other = fixture.replace("Ample Hydration — Performance Dashboard</title>", "Ample — Email report</title>");
    const pub2: any = await client.callTool({ name: "publish", arguments: { artifact_slug: "e11", files: [{ path: "index.html", content: other, sha256: sha(other) }] } });
    assert.equal(pub2.structuredContent.status, "live", pub2.content[0].text);

    // ---- 3. Sandboxed serving on the apps domain ----
    const path = new URL(link).pathname;
    const wrap = await http(APPS, "GET", path);
    assert.equal(wrap.status, 200);
    const src = wrap.body.match(/<iframe id="a"[^>]* sandbox="([^"]+)" src="([^"]+)"/)!;
    assert.doesNotMatch(src[1], /allow-same-origin/);
    const content = await http(APPS, "GET", src[2]);
    assert.equal(content.status, 200);
    assert.match(content.headers["content-security-policy"], /^sandbox allow-scripts/);
    assert.match(content.headers["content-security-policy"], /frame-ancestors 'self' https:\/\/app\.test/);
    assert.equal(content.headers["access-control-allow-origin"], "*");
    assert.match(content.body, /data-assignlink="shim"/);
    assert.equal((await http(APPS, "GET", src[2].replace(/\.[A-Za-z0-9_-]{32}\//, ".AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/"))).status, 404, "tampered signature");
    assert.equal((await http(APPS, "GET", "/s")).status, 404, "no product UI on the apps domain");

    // ---- 4. Claim: the link opens the space; adding an email claims it ----
    const opened = await http(CONTROL, "GET", new URL(claimUrl).pathname);
    assert.equal(opened.status, 303);
    const anonSession = cookieOf(opened);
    const spaceHtml = await http(CONTROL, "GET", "/s", { cookie: anonSession });
    assert.match(spaceHtml.body, /Ample Hydration — Performance Dashboard/);
    assert.match(spaceHtml.body, /You(&#39;|')re using an unclaimed space\. <a class="il" href="\/claim">Claim it<\/a> with your email to keep everything\. Unclaimed links stop working after 30 days\./);
    assert.match(spaceHtml.body, /Unclaimed space · expires [A-Z][a-z]{2} \d{1,2}</);
    const claimed = await signIn(CONTROL, "jonny@agency.test", "/s", { claim: "1" }, anonSession);
    assert.ok(claimed);
    const after = await http(CONTROL, "GET", "/s", { cookie: claimed });
    assert.doesNotMatch(after.body, /unclaimed space/);
    assert.match(after.body, /jonny@agency\.test/);
    assert.equal((await http(CONTROL, "GET", new URL(claimUrl).pathname)).headers.location, "/login", "claim links stop working once claimed");

    // The same Claude connection now acts as the claimed account.
    const mine: any = await client.callTool({ name: "my_links", arguments: {} });
    assert.match(mine.content[0].text, /Ample Hydration — Performance Dashboard: https:\/\/apps\.test\//);
    assert.doesNotMatch(mine.content[0].text, /Claim your space/);

    // ---- 5. Visibility: people-only, viewer sign-in on the apps domain ----
    const upd: any = await client.callTool({ name: "update_settings", arguments: { artifact: "Ample Hydration — Performance Dashboard", visibility: "people", add_people: ["@client.test"] } });
    assert.match(upd.content[0].text, /added @client\.test, now open to specific people/);
    const locked = await http(APPS, "GET", path);
    assert.equal(locked.status, 303);
    assert.match(locked.headers.location, /^\/__al\/login\?return_to=/);
    assert.equal(await signIn(APPS, "stranger@else.test", path), undefined, "no link for people without access");
    const viewer = (await signIn(APPS, "ana@client.test", path))!;
    assert.equal((await http(APPS, "GET", path, { cookie: viewer })).status, 200);
    assert.equal((await http(APPS, "GET", path, { cookie: claimed })).status, 303, "control-domain session isn't valid on the apps domain");

    // ---- 6. Portal: the email report is public, the dashboard is people-only ----
    const portal: any = await client.callTool({ name: "make_portal", arguments: { name: "Ample · Client reporting", artifacts: ["Ample — Email report", "Ample Hydration — Performance Dashboard"], style: "tabs", visibility: "public" } });
    const plink = portal.content[0].text.match(/^LIVE: (\S+)$/m)[1];
    const anonPortal = await http(APPS, "GET", new URL(plink).pathname);
    assert.equal(anonPortal.status, 200);
    assert.match(anonPortal.body, />Ample — Email report</);
    assert.doesNotMatch(anonPortal.body, />Ample Hydration — Performance Dashboard</, "tiles a viewer can't open are left out");
    const viewerPortal = await http(APPS, "GET", new URL(plink).pathname, { cookie: viewer });
    assert.match(viewerPortal.body, />Ample Hydration — Performance Dashboard</);

    // ---- 7. Custom domain, self-serve from the artifact page ----
    const page = await http(CONTROL, "GET", `/s/a/${slug}`, { cookie: claimed });
    assert.equal(page.status, 200);
    assert.match(page.body, /Who can open it/);
    assert.equal((await http(CONTROL, "POST", `/s/a/${slug}`, { cookie: claimed, origin: "https://evil.test", form: { do: "visibility", visibility: "public" } })).status, 403, "cross-site posts refused");
    const addD = await http(CONTROL, "POST", `/s/a/${slug}`, { cookie: claimed, origin: `https://${CONTROL}`, form: { do: "add_domain", hostname: CUSTOM } });
    assert.match(decodeURIComponent(addD.headers.location), /Domain added/);
    // The domain stands in for the space's address: each artifact keeps its path.
    const onPath = `/${(accounts.store.getProject(slug) as any).space_path}/`;
    assert.equal((await http(CUSTOM, "GET", onPath)).status, 303, "still people-only on the custom domain");
    await http(CONTROL, "POST", `/s/a/${slug}`, { cookie: claimed, origin: `https://${CONTROL}`, form: { do: "visibility", visibility: "public" } });
    const onCustom = await http(CUSTOM, "GET", onPath);
    assert.equal(onCustom.status, 200);
    assert.match(onCustom.body, /<iframe id="a"/);
    const linksNow: any = await client.callTool({ name: "my_links", arguments: {} });
    assert.match(linksNow.content[0].text, new RegExp(`https://reports\\.client\\.test${onPath}`), "the custom domain replaces the space address in the link");

    // ---- 8. Thumbnails only for members; web publish works with no account ----
    const depId = accounts.store.getProject(slug)!.live_deployment_id!;
    assert.equal((await http(CONTROL, "GET", `/thumb/${depId}.png`, { cookie: claimed })).status, 200);
    assert.equal((await http(CONTROL, "GET", `/thumb/${depId}.png`)).status, 303);
    const web = await http(CONTROL, "POST", "/publish", { form: { html: "<!doctype html><title>Hello</title><h1>Hi there</h1><p>" + "words ".repeat(20) + "</p>", filename: "hello.html" } });
    assert.equal(web.status, 303);
    assert.match(web.headers.location, /^\/l\/hello-/);
    const moment = await http(CONTROL, "GET", web.headers.location, { cookie: cookieOf(web) });
    assert.match(moment.body, /It's live\./);
    assert.match(moment.body, /Claim it to keep it/);

    await client.close();
  } finally { server.close(); }
});
