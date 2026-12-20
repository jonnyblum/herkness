// Self-serve custom domains. The owner types a hostname; we attach it to this service on Railway
// (which issues the TLS certificate), show the exact DNS records Railway asks for, and keep
// checking until it's live. Without a Railway token configured, the domain waits with a CNAME
// instruction and an admin attaches it by hand.

import type { Accounts } from "../../../packages/core/src/accounts.ts";

export interface DomainProvider {
  configured: boolean;
  /** When not configured: what's missing, for the startup log. */
  missing?: string[];
  name?: string;
  attach(hostname: string): Promise<{ id?: string; records: Array<{ type: string; name: string; value: string }>; active: boolean; message?: string }>;
  refresh(id: string): Promise<{ records: Array<{ type: string; name: string; value: string }>; active: boolean; message?: string }>;
  detach(id: string): Promise<void>;
}

type DnsRecord = { recordType: string; hostlabel: string; fqdn: string; requiredValue: string; status: string; purpose?: string };
type Status = { dnsRecords: DnsRecord[] | null; verificationDnsHost: string | null; verificationToken: string | null; verified: boolean | null; certificateStatus: string | null; certificateErrorMessage: string | null };

const STATUS_FIELDS = "status { dnsRecords { recordType hostlabel fqdn requiredValue status purpose } verificationDnsHost verificationToken verified certificateStatus certificateErrorMessage }";

function toRecords(hostname: string, s: Status | null | undefined, fallbackTarget: string) {
  const out: Array<{ type: string; name: string; value: string }> = [];
  for (const r of s?.dnsRecords ?? []) out.push({ type: String(r.recordType).replace(/^DNS_RECORD_TYPE_/, ""), name: r.fqdn || hostname, value: r.requiredValue });
  if (s?.verificationDnsHost && s.verificationToken) out.push({ type: "TXT", name: s.verificationDnsHost, value: s.verificationToken });
  if (!out.length) out.push({ type: "CNAME", name: hostname, value: fallbackTarget });
  return out;
}

function isActive(s: Status | null | undefined): boolean {
  if (!s) return false;
  const recordsOk = (s.dnsRecords ?? []).every(r => /VALID|PROPAGATED|OK/i.test(String(r.status)));
  return Boolean(recordsOk && /VALID|ISSUED|ACTIVE/i.test(String(s.certificateStatus ?? "")));
}

export function railwayProvider(env: NodeJS.ProcessEnv, fallbackTarget: string): DomainProvider {
  // Prefer a project token (scoped to this project only) over an account token.
  const projectToken = env.RAILWAY_PROJECT_TOKEN, token = env.RAILWAY_API_TOKEN;
  const projectId = env.RAILWAY_PROJECT_ID, serviceId = env.RAILWAY_SERVICE_ID, environmentId = env.RAILWAY_ENVIRONMENT_ID;
  const configured = Boolean((projectToken || token) && projectId && serviceId && environmentId);
  const authHeader: Record<string, string> = projectToken ? { "project-access-token": projectToken } : { authorization: `Bearer ${token}` };
  async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const r = await fetch("https://backboard.railway.com/graphql/v2", {
      method: "POST", headers: { "content-type": "application/json", ...authHeader }, body: JSON.stringify({ query, variables }),
    });
    const j = await r.json() as { data?: T; errors?: Array<{ message: string }> };
    if (j.errors?.length) throw new Error(j.errors[0].message);
    return j.data as T;
  }
  const missing = [!(projectToken || token) && "RAILWAY_PROJECT_TOKEN", !projectId && "RAILWAY_PROJECT_ID", !serviceId && "RAILWAY_SERVICE_ID", !environmentId && "RAILWAY_ENVIRONMENT_ID"].filter(Boolean) as string[];
  return {
    configured, missing, name: "Railway",
    async attach(hostname) {
      if (!configured) return { records: [{ type: "CNAME", name: hostname, value: fallbackTarget }], active: false };
      const d = await gql<{ customDomainCreate: { id: string } & { status: Status } }>(
        `mutation($input: CustomDomainCreateInput!) { customDomainCreate(input: $input) { id ${STATUS_FIELDS} } }`,
        { input: { domain: hostname, projectId, serviceId, environmentId, targetPort: Number(env.PORT ?? 8080) } });
      const s = d.customDomainCreate.status;
      return { id: d.customDomainCreate.id, records: toRecords(hostname, s, fallbackTarget), active: isActive(s) };
    },
    async refresh(id) {
      const d = await gql<{ customDomain: { domain: string; status: Status } | null }>(`query($id: String!, $projectId: String!) { customDomain(id: $id, projectId: $projectId) { domain ${STATUS_FIELDS} } }`, { id, projectId });
      const s = d.customDomain?.status;
      return { records: toRecords(d.customDomain?.domain ?? "", s, fallbackTarget), active: isActive(s), message: s?.certificateErrorMessage ?? undefined };
    },
    async detach(id) { if (configured) await gql(`mutation($id: String!) { customDomainDelete(id: $id) }`, { id }); },
  };
}

/**
 * Cloudflare for SaaS: each customer domain is a custom hostname on our Cloudflare zone, so there's no per-service
 * cap. The customer adds one CNAME to our target (e.g. domains.herkness.com); Cloudflare checks it over HTTP and
 * issues the certificate. A Worker on the zone forwards the traffic to the app with the original host (see
 * deploy/cloudflare/worker.js and HERKNESS_PROXY_SECRET).
 */
export function cloudflareProvider(env: NodeJS.ProcessEnv, opts: { fetch?: typeof fetch } = {}): DomainProvider {
  const token = env.CLOUDFLARE_API_TOKEN, zone = env.CLOUDFLARE_ZONE_ID, target = env.CLOUDFLARE_CNAME_TARGET;
  const configured = Boolean(token && zone && target);
  const missing = [!token && "CLOUDFLARE_API_TOKEN", !zone && "CLOUDFLARE_ZONE_ID", !target && "CLOUDFLARE_CNAME_TARGET"].filter(Boolean) as string[];
  const f = opts.fetch ?? fetch;
  type Hostname = { id: string; hostname: string; status: string; ssl?: { status?: string; validation_errors?: Array<{ message: string }> }; verification_errors?: string[] };
  async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await f(`https://api.cloudflare.com/client/v4/zones/${zone}/custom_hostnames${path}`, {
      method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json() as { success: boolean; result: T; errors?: Array<{ message: string }> };
    if (!j.success) throw new Error(j.errors?.[0]?.message ?? `Cloudflare said ${r.status}`);
    return j.result;
  }
  const shape = (h: Hostname) => ({
    records: [{ type: "CNAME", name: h.hostname, value: target! }],
    active: h.status === "active" && h.ssl?.status === "active",
    message: h.ssl?.validation_errors?.[0]?.message ?? h.verification_errors?.[0] ?? undefined,
  });
  return {
    configured, missing, name: "Cloudflare",
    async attach(hostname) {
      if (!configured) return { records: [{ type: "CNAME", name: hostname, value: target ?? "" }], active: false };
      // Already there (added before, or a retry): reuse it.
      const found = await api<Hostname[]>("GET", `?hostname=${encodeURIComponent(hostname)}`);
      const h = found[0] ?? await api<Hostname>("POST", "", { hostname, ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } } });
      return { id: h.id, ...shape(h) };
    },
    async refresh(id) { return shape(await api<Hostname>("GET", `/${id}`)); },
    async detach(id) { if (configured) await api("DELETE", `/${id}`); },
  };
}

/** Add, show and keep checking domains. */
export function createDomainService(accounts: Accounts, provider: DomainProvider) {
  async function add(hostname: string, kind: "project" | "portal" | "space", targetId: string, spaceId: string, by: string) {
    accounts.addCustomDomain(hostname, kind, targetId, spaceId, by);
    try {
      const r = await provider.attach(hostname);
      accounts.setDomainStatus(hostname, r.active ? "active" : "pending", { providerId: r.id, records: r.records, message: r.message });
    } catch (err) {
      console.warn(`[domains] ${hostname}: ${(err as Error).message}`);
      accounts.setDomainStatus(hostname, "error", { message: `Couldn't attach: ${(err as Error).message}` });
    }
  }
  async function remove(hostname: string, by: string) {
    const d = accounts.domainFor(hostname);
    const id = d?.detail_json ? JSON.parse(d.detail_json).providerId : undefined;
    if (id) await provider.detach(id).catch(() => {});
    accounts.removeCustomDomain(hostname, by);
  }
  /** Look again now: attach it if that never happened, otherwise ask for its status. True once live. */
  async function check(hostname: string): Promise<boolean> {
    const d = accounts.domainFor(hostname);
    if (!d) return false;
    if (d.status === "active") return true;
    const detail = d.detail_json ? JSON.parse(d.detail_json) : {};
    try {
      const r = detail.providerId ? await provider.refresh(detail.providerId) : provider.configured ? await provider.attach(hostname) : undefined;
      if (!r) return false;
      accounts.setDomainStatus(hostname, r.active ? "active" : "pending", { ...detail, ...("id" in r && r.id ? { providerId: r.id } : {}), records: r.records, message: r.message });
      return r.active;
    } catch (err) {
      // Say what went wrong instead of quietly showing the fallback record forever.
      console.warn(`[domains] ${hostname}: ${(err as Error).message}`);
      if (!detail.providerId) accounts.setDomainStatus(hostname, "error", { ...detail, message: `Couldn't attach: ${(err as Error).message}` });
      return false;
    }
  }
  async function refreshPending() {
    const pending = accounts.db.prepare("SELECT * FROM custom_domains WHERE status <> 'active'").all() as any[];
    for (const d of pending) {
      const detail = d.detail_json ? JSON.parse(d.detail_json) : {};
      if (!detail.providerId) { if (provider.configured) await check(d.hostname); continue; }
      try {
        const r = await provider.refresh(detail.providerId);
        accounts.setDomainStatus(d.hostname, r.active ? "active" : "pending", { ...detail, records: r.records, message: r.message });
      } catch { /* try again next round */ }
    }
  }
  console.log(`[domains] custom domains: ${provider.configured ? `${provider.name ?? "provider"} connected` : `not connected (missing ${(provider.missing ?? []).join(", ") || "configuration"})`}`);
  return { add, remove, check, refreshPending, configured: provider.configured };
}
