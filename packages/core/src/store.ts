// Durable metadata (SQLite here, Postgres in production: the SQL stays portable)
// plus content-addressed blobs on disk (S3-compatible store in production).
// Everything here is append-only except a project's pointers.

import { DatabaseSync } from "node:sqlite";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomUUID, randomBytes } from "node:crypto";
import type { AcquiredSource } from "./source.ts";

export const DEFAULT_ORG = "org_default";

export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  owner TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  upstream_id TEXT,
  upstream_url TEXT,
  latest_source_version_id TEXT,
  live_deployment_id TEXT,
  last_imported_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  seq INTEGER NOT NULL,
  channel TEXT NOT NULL,
  format TEXT NOT NULL,
  upstream_version TEXT,
  content_hash TEXT NOT NULL,
  acquired_by TEXT NOT NULL,
  acquired_at TEXT NOT NULL,
  analysis_json TEXT,
  UNIQUE(project_id, seq)
);

CREATE TABLE IF NOT EXISTS source_files (
  source_version_id TEXT NOT NULL REFERENCES source_versions(id),
  path TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  upstream_sha256 TEXT,
  PRIMARY KEY (source_version_id, path)
);

CREATE TABLE IF NOT EXISTS deployments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  source_version_id TEXT NOT NULL REFERENCES source_versions(id),
  layers_json TEXT NOT NULL,
  status TEXT NOT NULL,           -- staged | verified | failed | live | retired
  verify_json TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  promoted_at TEXT
);

CREATE TABLE IF NOT EXISTS deployment_files (
  deployment_id TEXT NOT NULL REFERENCES deployments(id),
  path TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  PRIMARY KEY (deployment_id, path)
);

-- Who may open a project's app: exact emails or whole domains ("@client.com").
CREATE TABLE IF NOT EXISTS project_viewers (
  project_id TEXT NOT NULL REFERENCES projects(id),
  pattern TEXT NOT NULL,
  added_by TEXT NOT NULL,
  added_at TEXT NOT NULL,
  PRIMARY KEY (project_id, pattern)
);

CREATE TABLE IF NOT EXISTS domains (
  hostname TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS magic_tokens (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  host TEXT NOT NULL,             -- the site the link signs in to
  return_to TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  host TEXT NOT NULL,             -- a session is only valid on the host it was issued for
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  project_id TEXT,
  detail_json TEXT
);
`;

export interface ProjectRow {
  id: string; org_id: string; slug: string; name: string; owner: string; source_kind: string;
  upstream_id: string | null; upstream_url: string | null; latest_source_version_id: string | null;
  live_deployment_id: string | null; last_imported_at: string | null; created_at: string; layers_json: string | null;
  access: "public" | "signin"; public_path: string;
  space_id: string | null; visibility: string | null; team_id: string | null; created_by_user: string | null; space_path?: string | null;
}

export interface DeploymentRow {
  id: string; project_id: string; source_version_id: string; layers_json: string; status: string;
  verify_json: string | null; created_by: string; created_at: string; promoted_at: string | null;
}

export interface ImportResult {
  project: ProjectRow;
  sourceVersionId: string;
  seq: number;
  created: boolean; // new project
  unchanged: boolean; // same bytes as the previous version
  hashMismatches: Array<{ path: string; ours: string; upstream: string }>;
}

export class Store {
  db: DatabaseSync;
  blobDir: string;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.blobDir = join(dataDir, "blobs");
    mkdirSync(this.blobDir, { recursive: true });
    this.db = new DatabaseSync(join(dataDir, "assignlink.db"));
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
    this.db.exec(SCHEMA);
    this.addColumn("projects", "layers_json", "TEXT");
    this.addColumn("projects", "access", "TEXT NOT NULL DEFAULT 'public'");   // public | signin
    this.addColumn("projects", "public_path", "TEXT");
    for (const r of this.db.prepare("SELECT id, slug FROM projects WHERE public_path IS NULL").all() as Array<{ id: string; slug: string }>)
      this.db.prepare("UPDATE projects SET public_path = ? WHERE id = ?").run(publicPath(r.slug), r.id);
    for (const [c, t] of [["space_id", "TEXT"], ["visibility", "TEXT"], ["team_id", "TEXT"], ["created_by_user", "TEXT"]]) this.addColumn("projects", c, t);
    // An artifact maps to one project per space (two people publishing the same artifact get separate projects).
    this.db.exec("DROP INDEX IF EXISTS projects_upstream");
    this.db.exec("CREATE INDEX IF NOT EXISTS projects_space_upstream ON projects(space_id, source_kind, upstream_id)");
  }

  private addColumn(table: string, col: string, type: string) {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some(c => c.name === col)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }

  putBlob(bytes: Uint8Array): string {
    const h = sha256(bytes);
    const p = join(this.blobDir, h);
    if (!existsSync(p)) writeFileSync(p, bytes);
    return h;
  }

  getBlob(hash: string): Buffer {
    return readFileSync(join(this.blobDir, hash));
  }

  audit(actor: string, action: string, projectId: string | null, detail: unknown) {
    this.db.prepare("INSERT INTO audit_events VALUES (?,?,?,?,?,?,?)").run(
      randomUUID(), DEFAULT_ORG, new Date().toISOString(), actor, action, projectId, JSON.stringify(detail ?? null));
  }

  listProjects(): ProjectRow[] {
    return this.db.prepare("SELECT * FROM projects ORDER BY created_at").all() as unknown as ProjectRow[];
  }

  getProject(idOrSlug: string): ProjectRow | undefined {
    return this.db.prepare("SELECT * FROM projects WHERE id = ? OR slug = ?").get(idOrSlug, idOrSlug) as unknown as ProjectRow | undefined;
  }

  findByUpstream(kind: string, upstreamId: string, spaceId?: string): ProjectRow | undefined {
    return (spaceId
      ? this.db.prepare("SELECT * FROM projects WHERE space_id = ? AND source_kind = ? AND upstream_id = ?").get(spaceId, kind, upstreamId)
      : this.db.prepare("SELECT * FROM projects WHERE source_kind = ? AND upstream_id = ?").get(kind, upstreamId)) as unknown as ProjectRow | undefined;
  }

  listVersions(projectId: string) {
    return this.db.prepare("SELECT id, seq, channel, format, upstream_version, content_hash, acquired_by, acquired_at FROM source_versions WHERE project_id = ? ORDER BY seq DESC").all(projectId);
  }

  /** Store an acquired source as a new immutable version, creating the project on first import. */
  importSource(src: AcquiredSource, opts: { projectSlug?: string; analysis?: unknown; spaceId?: string; userId?: string; visibility?: string }): ImportResult {
    const now = new Date().toISOString();
    const hashMismatches: ImportResult["hashMismatches"] = [];
    for (const f of src.files) {
      const up = src.upstreamSha256?.[f.path];
      if (up && up.toLowerCase() !== f.sha256) hashMismatches.push({ path: f.path, ours: f.sha256, upstream: up });
    }
    if (hashMismatches.length) {
      // Never store bytes that don't match what the source says it holds.
      return { project: undefined as unknown as ProjectRow, sourceVersionId: "", seq: 0, created: false, unchanged: false, hashMismatches };
    }

    const contentHash = sha256(new TextEncoder().encode(
      src.files.map(f => `${f.path}\0${f.sha256}`).sort().join("\n")));

    let project = opts.projectSlug ? this.getProject(opts.projectSlug) : undefined;
    if (project && opts.spaceId && project.space_id && project.space_id !== opts.spaceId) project = undefined; // never write into another space
    if (!project && src.upstreamId) project = this.findByUpstream(src.kind, src.upstreamId, opts.spaceId);
    let created = false;

    this.db.exec("BEGIN");
    try {
      if (!project) {
        const id = "prj_" + randomUUID().replace(/-/g, "").slice(0, 16);
        const slug = opts.projectSlug ?? slugify(src.title ?? "app") + "-" + id.slice(4, 8);
        this.db.prepare(`INSERT INTO projects (id, org_id, slug, name, owner, source_kind, upstream_id, upstream_url, created_at, public_path, space_id, visibility, created_by_user, access)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, DEFAULT_ORG, slug, src.title ?? slug, src.acquiredBy, src.kind,
          src.upstreamId ?? null, src.upstreamUrl ?? null, now, publicPath(slug), opts.spaceId ?? null, opts.visibility ?? "public", opts.userId ?? null,
          (opts.visibility ?? "public") === "public" ? "public" : "signin");
        project = this.getProject(id)!;
        created = true;
        this.audit(src.acquiredBy, "project.created", id, { slug, kind: src.kind, upstreamId: src.upstreamId });
      }

      const prev = this.db.prepare("SELECT id, seq, content_hash FROM source_versions WHERE project_id = ? ORDER BY seq DESC LIMIT 1")
        .get(project.id) as { id: string; seq: number; content_hash: string } | undefined;
      const unchanged = prev?.content_hash === contentHash;
      const seq = (prev?.seq ?? 0) + 1;
      const svId = "src_" + randomUUID().replace(/-/g, "").slice(0, 16);

      for (const f of src.files) this.putBlob(f.bytes);
      this.db.prepare(`INSERT INTO source_versions (id, project_id, seq, channel, format, upstream_version, content_hash, acquired_by, acquired_at, analysis_json)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(svId, project.id, seq, src.channel, src.format, src.upstreamVersion ?? null,
        contentHash, src.acquiredBy, src.acquiredAt, opts.analysis ? JSON.stringify(opts.analysis) : null);
      const ins = this.db.prepare("INSERT INTO source_files VALUES (?,?,?,?,?,?)");
      for (const f of src.files) ins.run(svId, f.path, f.contentType, f.bytes.byteLength, f.sha256, src.upstreamSha256?.[f.path] ?? null);
      this.db.prepare("UPDATE projects SET latest_source_version_id = ?, last_imported_at = ?, upstream_url = COALESCE(?, upstream_url) WHERE id = ?")
        .run(svId, now, src.upstreamUrl ?? null, project.id);
      this.audit(src.acquiredBy, "source.imported", project.id, { sourceVersionId: svId, seq, channel: src.channel, unchanged, upstreamVersion: src.upstreamVersion });
      this.db.exec("COMMIT");
      return { project: this.getProject(project.id)!, sourceVersionId: svId, seq, created, unchanged, hashMismatches };
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  // ---- source versions ----
  getSourceVersion(id: string) {
    return this.db.prepare("SELECT * FROM source_versions WHERE id = ?").get(id) as Record<string, any> | undefined;
  }
  sourceFiles(sourceVersionId: string): Array<{ path: string; contentType: string; bytes: Uint8Array }> {
    const rows = this.db.prepare("SELECT path, content_type, sha256 FROM source_files WHERE source_version_id = ?").all(sourceVersionId) as Array<{ path: string; content_type: string; sha256: string }>;
    return rows.map(r => ({ path: r.path, contentType: r.content_type, bytes: new Uint8Array(this.getBlob(r.sha256)) }));
  }

  // ---- deployments: immutable bundles; the project's live pointer is the only thing that moves ----
  createDeployment(projectId: string, sourceVersionId: string, layers: unknown, files: Array<{ path: string; contentType: string; bytes: Uint8Array; sha256: string }>, by: string): DeploymentRow {
    const id = "dep_" + randomUUID().replace(/-/g, "").slice(0, 16);
    this.db.exec("BEGIN");
    try {
      this.db.prepare("INSERT INTO deployments (id, project_id, source_version_id, layers_json, status, created_by, created_at) VALUES (?,?,?,?,?,?,?)")
        .run(id, projectId, sourceVersionId, JSON.stringify(layers), "staged", by, new Date().toISOString());
      const ins = this.db.prepare("INSERT INTO deployment_files VALUES (?,?,?,?,?)");
      for (const f of files) { this.putBlob(f.bytes); ins.run(id, f.path, f.contentType, f.bytes.byteLength, f.sha256); }
      this.audit(by, "deployment.created", projectId, { deploymentId: id, sourceVersionId });
      this.db.exec("COMMIT");
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
    return this.getDeployment(id)!;
  }
  getDeployment(id: string): DeploymentRow | undefined {
    return this.db.prepare("SELECT * FROM deployments WHERE id = ?").get(id) as unknown as DeploymentRow | undefined;
  }
  listDeployments(projectId: string): DeploymentRow[] {
    return this.db.prepare("SELECT * FROM deployments WHERE project_id = ? ORDER BY created_at DESC").all(projectId) as unknown as DeploymentRow[];
  }
  deploymentFile(deploymentId: string, path: string): { contentType: string; sha256: string; size: number } | undefined {
    const r = this.db.prepare("SELECT content_type, sha256, size FROM deployment_files WHERE deployment_id = ? AND path = ?").get(deploymentId, path) as { content_type: string; sha256: string; size: number } | undefined;
    return r && { contentType: r.content_type, sha256: r.sha256, size: r.size };
  }
  setDeploymentVerification(id: string, status: "verified" | "failed", report: unknown) {
    this.db.prepare("UPDATE deployments SET status = CASE WHEN status IN ('live','retired') THEN status ELSE ? END, verify_json = ? WHERE id = ?").run(status, JSON.stringify(report), id);
  }
  /** Make a deployment live (also used for rollback: promote an older one). */
  promote(projectId: string, deploymentId: string, by: string) {
    const d = this.getDeployment(deploymentId);
    if (!d || d.project_id !== projectId) throw new Error("Deployment does not belong to this project.");
    const p = this.getProject(projectId)!;
    this.db.exec("BEGIN");
    try {
      if (p.live_deployment_id) this.db.prepare("UPDATE deployments SET status = 'retired' WHERE id = ? AND id <> ?").run(p.live_deployment_id, deploymentId);
      this.db.prepare("UPDATE deployments SET status = 'live', promoted_at = ? WHERE id = ?").run(new Date().toISOString(), deploymentId);
      this.db.prepare("UPDATE projects SET live_deployment_id = ? WHERE id = ?").run(deploymentId, projectId);
      this.audit(by, p.live_deployment_id ? "deployment.promoted" : "deployment.first_live", projectId, { from: p.live_deployment_id, to: deploymentId });
      this.db.exec("COMMIT");
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
  setProjectLayers(projectId: string, layers: unknown, by: string) {
    this.db.prepare("UPDATE projects SET layers_json = ? WHERE id = ?").run(JSON.stringify(layers), projectId);
    this.audit(by, "project.layers_changed", projectId, layers);
  }

  // ---- access ----
  projectByPublicPath(path: string): ProjectRow | undefined {
    return this.db.prepare("SELECT * FROM projects WHERE public_path = ?").get(path) as unknown as ProjectRow | undefined;
  }
  setAccess(projectId: string, access: "public" | "signin", by: string) {
    this.db.prepare("UPDATE projects SET access = ? WHERE id = ?").run(access, projectId);
    this.audit(by, "access.mode_changed", projectId, { access });
  }
  listViewers(projectId: string): string[] {
    return (this.db.prepare("SELECT pattern FROM project_viewers WHERE project_id = ? ORDER BY pattern").all(projectId) as Array<{ pattern: string }>).map(r => r.pattern);
  }
  addViewer(projectId: string, pattern: string, by: string) {
    this.db.prepare("INSERT OR IGNORE INTO project_viewers VALUES (?,?,?,?)").run(projectId, pattern.toLowerCase().trim(), by, new Date().toISOString());
    this.audit(by, "access.granted", projectId, { pattern });
  }
  removeViewer(projectId: string, pattern: string, by: string) {
    this.db.prepare("DELETE FROM project_viewers WHERE project_id = ? AND pattern = ?").run(projectId, pattern);
    this.audit(by, "access.revoked", projectId, { pattern });
  }

  // ---- domains ----
  projectForHost(host: string): ProjectRow | undefined {
    return this.db.prepare("SELECT p.* FROM domains d JOIN projects p ON p.id = d.project_id WHERE d.hostname = ?").get(host.toLowerCase()) as unknown as ProjectRow | undefined;
  }
  listDomains(projectId: string): string[] {
    return (this.db.prepare("SELECT hostname FROM domains WHERE project_id = ?").all(projectId) as Array<{ hostname: string }>).map(r => r.hostname);
  }
  addDomain(projectId: string, hostname: string, by: string) {
    this.db.prepare("INSERT INTO domains VALUES (?,?,?)").run(hostname.toLowerCase(), projectId, new Date().toISOString());
    this.audit(by, "domain.added", projectId, { hostname });
  }

  // ---- magic links & sessions (only hashes of tokens are stored) ----
  createMagicToken(tokenHash: string, email: string, host: string, returnTo: string, ttlMs: number) {
    this.db.prepare("INSERT INTO magic_tokens (token_hash, email, host, return_to, expires_at) VALUES (?,?,?,?,?)")
      .run(tokenHash, email, host, returnTo, Date.now() + ttlMs);
  }
  /** Single use: returns the token's data and marks it used, or undefined. */
  consumeMagicToken(tokenHash: string, host: string): { email: string; return_to: string } | undefined {
    const r = this.db.prepare("SELECT email, return_to, expires_at, used_at, host FROM magic_tokens WHERE token_hash = ?").get(tokenHash) as { email: string; return_to: string; expires_at: number; used_at: number | null; host: string } | undefined;
    if (!r || r.used_at || r.expires_at < Date.now() || r.host !== host) return undefined;
    const u = this.db.prepare("UPDATE magic_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").run(Date.now(), tokenHash);
    return u.changes === 1 ? { email: r.email, return_to: r.return_to } : undefined;
  }
  createSession(tokenHash: string, email: string, host: string, ttlMs: number) {
    this.db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?)").run(tokenHash, email, host, Date.now(), Date.now() + ttlMs);
  }
  sessionEmail(tokenHash: string, host: string): string | undefined {
    const r = this.db.prepare("SELECT email, host, expires_at FROM sessions WHERE token_hash = ?").get(tokenHash) as { email: string; host: string; expires_at: number } | undefined;
    return r && r.host === host && r.expires_at > Date.now() ? r.email : undefined;
  }
  deleteSession(tokenHash: string) {
    this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
  }
  auditFor(projectId: string, limit = 50) {
    return this.db.prepare("SELECT at, actor, action, detail_json FROM audit_events WHERE project_id = ? ORDER BY at DESC LIMIT ?").all(projectId, limit) as Array<{ at: string; actor: string; action: string; detail_json: string }>;
  }
}

/** Unguessable path for a project's public link: readable prefix + 60 random bits. */
export function publicPath(slug: string): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  const rnd = [...randomBytes(12)].map(b => alphabet[b % 32]).join("");
  return `${slug.replace(/-[0-9a-f]{4}$/, "").slice(0, 40)}-${rnd}`;
}

export function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "app";
}
