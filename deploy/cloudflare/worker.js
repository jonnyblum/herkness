// Herkness: sits in front of every customer domain (Cloudflare for SaaS custom hostnames) and forwards the
// request to the app on Railway, saying which domain was asked for. The app trusts that only with the secret.
//
// Settings (Worker → Settings → Variables):
//   ORIGIN        https://assignlinkcontrol-production-772d2b04.up.railway.app   (the app's Railway address)
//   PROXY_SECRET  the same value as HERKNESS_PROXY_SECRET on Railway (a secret)
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const headers = new Headers(request.headers);
    headers.set("x-herkness-host", url.hostname);
    headers.set("x-herkness-proxy", env.PROXY_SECRET);
    headers.set("x-forwarded-proto", "https");
    const ip = request.headers.get("cf-connecting-ip");
    if (ip) headers.set("x-forwarded-for", ip);
    const target = new URL(url.pathname + url.search, env.ORIGIN);
    return fetch(target, { method: request.method, headers, body: request.body, redirect: "manual" });
  },
};
