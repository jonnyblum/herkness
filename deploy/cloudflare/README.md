# Customer domains on Cloudflare (no cap)

Railway caps custom domains per service. With Cloudflare for SaaS, every customer domain is a Cloudflare
"custom hostname" instead: the customer adds one CNAME, Cloudflare issues the certificate, and a small Worker
forwards the traffic to the app on Railway. Railway keeps running the app and keeps only herkness.com.

## One-time setup

1. **Move herkness.com's DNS to Cloudflare.** Add the site in Cloudflare (Free plan is fine), check the records
   it copied (herkness.com, *.herkness.com, the email records), then change the nameservers at Namecheap to
   the two Cloudflare gives you.
2. **The address customers point to.** In DNS, add `domains.herkness.com` as a CNAME to the app's Railway
   address (`assignlinkcontrol-production-772d2b04.up.railway.app`), proxied (orange cloud).
3. **Turn on Cloudflare for SaaS.** SSL/TLS → Custom Hostnames → enable, and set the fallback origin to
   `domains.herkness.com`.
4. **The Worker.** Workers → Create → paste `worker.js`. Variables: `ORIGIN` = the app's Railway address,
   `PROXY_SECRET` = a long random string (as a secret). Then add a route `*/*` on the herkness.com zone
   for this Worker, so it runs for customer domains. It also runs for herkness.com itself, which is fine:
   it forwards those requests the same way.
5. **Railway variables** on the Herkness service:
   - `CLOUDFLARE_API_TOKEN` — an API token with Zone → SSL and Certificates: Edit, for herkness.com
   - `CLOUDFLARE_ZONE_ID` — shown on the herkness.com overview page in Cloudflare
   - `CLOUDFLARE_CNAME_TARGET` — `domains.herkness.com`
   - `HERKNESS_PROXY_SECRET` — the same value as the Worker's `PROXY_SECRET`

After the redeploy the log says `[domains] custom domains: Cloudflare connected`. From then on, adding a domain
(Settings, an artifact's Links, or Claude's custom_domain tool) asks the customer for one record:
`CNAME <their host> → domains.herkness.com`.

Cost: the first 100 custom hostnames are free, then about $0.10 a month each.
