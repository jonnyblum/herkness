// Signed content paths: /v/<deployment>.<expiry>.<signature>/<file>
// The wrapper page (our code, after its access check) puts this path in a sandboxed iframe.
// The artifact's code runs with an opaque origin: it can't read cookies, sessions, or any
// other artifact. Its relative requests carry the signed prefix, so no cookie is needed.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function loadSigningKey(dataDir: string, fromEnv?: string): Buffer {
  if (fromEnv && fromEnv.length >= 32) return Buffer.from(fromEnv);
  const p = join(dataDir, "signing.key");
  if (!existsSync(p)) writeFileSync(p, randomBytes(32).toString("base64url"), { mode: 0o600 });
  return Buffer.from(readFileSync(p, "utf8").trim());
}

const HOUR = 3600;

export function signContentPath(key: Buffer, deploymentId: string, ttlHours = 12): string {
  // Expiry rounded up to the hour so the same page load and nearby loads share cacheable URLs.
  const exp = Math.ceil(Date.now() / 1000 / HOUR) * HOUR + ttlHours * HOUR;
  const sig = createHmac("sha256", key).update(`${deploymentId}.${exp}`).digest("base64url").slice(0, 32);
  return `/v/${deploymentId}.${exp}.${sig}/`;
}

/** Returns the deployment id if the token is valid and unexpired. */
export function verifyContentToken(key: Buffer, token: string): string | undefined {
  const m = token.match(/^(dep_[a-z0-9]+)\.(\d{10})\.([A-Za-z0-9_-]{32})$/);
  if (!m) return undefined;
  const [, dep, exp, sig] = m;
  if (Number(exp) * 1000 < Date.now()) return undefined;
  const want = Buffer.from(createHmac("sha256", key).update(`${dep}.${exp}`).digest("base64url").slice(0, 32));
  const got = Buffer.from(sig);
  return got.length === want.length && timingSafeEqual(got, want) ? dep : undefined;
}

/** CSP for artifact content: sandboxed (opaque origin), frameable only by our own pages. */
export const SANDBOX = "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads";
export function contentCsp(frameAncestors: string[]): string {
  return `sandbox ${SANDBOX}; frame-ancestors 'self' ${frameAncestors.join(" ")}`.trim();
}
