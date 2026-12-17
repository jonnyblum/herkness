// Publishing without the connector: an agent or script POSTs files to /publish and gets the link back.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { createControlServer } from "../src/server.ts";
import { closeBrowser } from "../src/verify.ts";
after(() => closeBrowser());

const page = readFileSync(new URL("../../../fixtures/artifacts/ample-dashboard/index.html", import.meta.url), "utf8");

test("agents publish with a POST, get the link and a claim link; unclaimed links expire", async () => {
  const { server, accounts } = createControlServer({ port: 0, dataDir: mkdtempSync(join(tmpdir(), "al-")), publicBaseUrl: "https://herkness.test",
    appsBaseUrl: "https://apps.test", spacesDomain: "herkness.test", mailer: { describe: "t", async send() {} } });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as any).port;
  const http = (host: string, path: string, opts: { method?: string; headers?: Record<string, string>; body?: string | Buffer } = {}) =>
    new Promise<{ status: number; headers: any; body: string }>((resolve, reject) => {
      const q = request({ host: "127.0.0.1", port, path, method: opts.method ?? "GET", headers: { host, ...opts.headers } }, r => {
        let d = ""; r.on("data", c => d += c); r.on("end", () => resolve({ status: r.statusCode!, headers: r.headers, body: d }));
      });
      q.on("error", reject); if (opts.body) q.write(opts.body); q.end();
    });
  try {
    // 1. Raw HTML, plain-text reply (what curl --data-binary gets).
    const a = await http("herkness.test", "/publish", { method: "POST", headers: { "content-type": "text/html", accept: "*/*" }, body: page });
    assert.equal(a.status, 200, a.body);
    assert.match(a.headers["content-type"], /^text\/plain/);
    const link = a.body.match(/^LIVE: (\S+)$/m)?.[1];
    assert.ok(link, a.body);
    assert.match(a.body, /Claim your space to keep it \(no password\): https:\/\/herkness\.test\/claim\//);
    assert.match(a.body, /Unclaimed links stop working on [A-Z][a-z]+ \d{1,2}, \d{4}\./);
    const u = new URL(link!);
    const w = await http(u.host, u.pathname);
    assert.equal(w.status, 200);
    assert.match(w.body, /Published with Herkness/, "unclaimed pages carry the marker");
    const sub = u.hostname.split(".")[0], pth = u.pathname.replace(/\//g, "");
    assert.match(w.body, new RegExp(`href="https://herkness\\.test/\\?ref=${sub}/${pth}"`), "the pill links home, tagged with the page");
    const home = await http("herkness.test", `/?ref=${sub}/${pth}`);
    assert.equal(home.status, 200);
    assert.doesNotMatch(home.body, /class="keep"/, "visitors don't see the owner banner");
    const sp = accounts.spaceBySubdomain(sub)!;
    assert.equal((accounts.store.db.prepare("SELECT COUNT(*) n FROM usage WHERE space_id = ? AND kind = 'badge_click'").get(sp.id) as { n: number }).n, 1);

    // 2. JSON in, JSON out, several files.
    const j = await http("herkness.test", "/publish", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ title: "Two files", files: [{ path: "index.html", content: '<!doctype html><html><head><title>Two files</title><link rel="stylesheet" href="s.css"></head><body><h1>Hello</h1><p>' + "Words ".repeat(40) + "</p></body></html>" }, { path: "s.css", content: "h1{color:#123}" }] }) });
    assert.equal(j.status, 200, j.body);
    const jr = JSON.parse(j.body);
    assert.equal(jr.status, "live");
    assert.match(jr.link, /^https:\/\/space-[0-9a-f]{6}\.herkness\.test\/two\/$/);
    assert.match(jr.claim_url, /\/claim\//);
    assert.ok(Date.parse(jr.expires_at) > Date.now() + 6 * 86400_000);

    // 3. Multipart, the way curl -F sends a file under any name.
    const boundary = "----x";
    const mp = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="report.html"\r\nContent-Type: text/html\r\n\r\n${page}\r\n--${boundary}--\r\n`;
    const m = await http("herkness.test", "/publish", { method: "POST", headers: { "content-type": `multipart/form-data; boundary=${boundary}` }, body: mp });
    assert.equal(m.status, 200, m.body);
    assert.match(m.body, /^LIVE: /m);

    // 4. Bad input gets a plain answer pointing at the guide.
    const bad = await http("herkness.test", "/publish", { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
    assert.equal(bad.status, 400);
    assert.match(bad.body, /doesn't parse/);
    const evil = await http("herkness.test", "/publish", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ files: [{ path: "../x.html", content: "x" }] }) });
    assert.equal(evil.status, 400);
    assert.equal((await http("herkness.test", "/publish", { method: "POST", headers: { "content-type": "text/html", origin: "https://evil.test" }, body: page })).status, 403);

    // 5. The drop box in a browser still lands on the link page with a session.
    const br = await http("herkness.test", "/publish", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "text/html" }, body: new URLSearchParams({ html: page, filename: "drop.html" }).toString() });
    assert.equal(br.status, 303);
    assert.match(br.headers.location, /^\/l\//);
    assert.ok(br.headers["set-cookie"]);
    // The person who dropped it, coming back from its pill, is offered to keep it.
    const ck = String(br.headers["set-cookie"]).split(";")[0];
    const lm = await http("herkness.test", br.headers.location, { headers: { cookie: ck } });
    const mine = accounts.store.db.prepare("SELECT s.subdomain, p.space_path FROM projects p JOIN spaces s ON s.id = p.space_id WHERE p.slug = ?").get(br.headers.location.replace("/l/", "")) as { subdomain: string; space_path: string };
    assert.equal(lm.status, 200);
    const back2 = await http("herkness.test", `/?ref=${mine.subdomain}/${mine.space_path}`, { headers: { cookie: ck, accept: "text/html" } });
    assert.equal(back2.status, 200);
    assert.match(back2.body, /class="keep"><span class="lg">You have 1 unclaimed page, expiring [A-Z][a-z]{2} \d{1,2}\.<\/span>/);
    assert.match(back2.body, /href="\/s">My space<\/a>/, "signed-in people stay on the homepage, with a link to their space");
    const spaceView = await http("herkness.test", "/s", { headers: { cookie: ck } });
    assert.match(spaceView.body, /class="keepbar pages"><span class="lg">You have 1 unclaimed page/);
    assert.doesNotMatch(spaceView.body, /30 days/);
    assert.match((await http("herkness.test", "/s/settings", { headers: { cookie: ck } })).body, /action="\/logout"><button class="btn small ghost">Sign out/);
    assert.match(back2.body, /href="\/claim">Keep it</);

    // 6. Rate limit: 10 an hour per address without an account (4 used above that published).
    let last = 0;
    for (let i = 0; i < 8; i++) last = (await http("herkness.test", "/publish", { method: "POST", headers: { "content-type": "text/html", "x-forwarded-for": "203.0.113.9" }, body: "<!doctype html><title>t</title><h1>x</h1>" })).status;
    for (let i = 0; i < 3; i++) last = (await http("herkness.test", "/publish", { method: "POST", headers: { "content-type": "text/html", "x-forwarded-for": "203.0.113.9" }, body: "<!doctype html><title>t</title><h1>x</h1>" })).status;
    assert.equal(last, 429);

    // 7. Expiry: an unclaimed link stops working; claiming keeps it.
    const space = accounts.spaceBySubdomain(u.hostname.split(".")[0])!;
    accounts.store.db.prepare("UPDATE unclaimed_spaces SET expires_at = ? WHERE space_id = ?").run(Date.now() - 1000, space.id);
    const gone = await http(u.host, u.pathname);
    assert.equal(gone.status, 410);
    assert.match(gone.body, /This link has expired/);
    const owner = accounts.store.db.prepare("SELECT user_id FROM memberships WHERE space_id = ?").get(space.id) as { user_id: string };
    accounts.claim(owner.user_id, "maker@example.test");
    assert.equal(accounts.unclaimedUntil(space.id), undefined);
    const back = await http(u.host, u.pathname);
    assert.equal(back.status, 200);
    assert.doesNotMatch(back.body, /Published with Herkness/);

    // 8. The guide tells agents how.
    const md = await http("herkness.test", "/start.md");
    assert.match(md.body, /curl -s https:\/\/herkness\.test\/publish -H "content-type: text\/html" --data-binary @index\.html/);
    assert.match((await http("herkness.test", "/llms.txt")).body, /POST the files to https:\/\/herkness\.test\/publish/);
  } finally { server.close(); }
});
