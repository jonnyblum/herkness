// Durable metadata (SQLite here, Postgres in production: the SQL stays portable)
// plus content-addressed blobs on disk (S3-compatible store in production).
// Everything here is append-only except a project's pointers.

import { DatabaseSync } from "node:sqlite";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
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
CREATE UNIQUE INDEX IF NOT EXISTS projects_upstream ON projects(org_id, source_kind, upstream_id);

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
  live_deployment_id: string | null; last_imported_at: string | null; created_at: string;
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

  findByUpstream(kind: string, upstreamId: string): ProjectRow | undefined {
    return this.db.prepare("SELECT * FROM projects WHERE org_id = ? AND source_kind = ? AND upstream_id = ?")
      .get(DEFAULT_ORG, kind, upstreamId) as unknown as ProjectRow | undefined;
  }

  listVersions(projectId: string) {
    return this.db.prepare("SELECT id, seq, channel, format, upstream_version, content_hash, acquired_by, acquired_at FROM source_versions WHERE project_id = ? ORDER BY seq DESC").all(projectId);
  }

  /** Store an acquired source as a new immutable version, creating the project on first import. */
  importSource(src: AcquiredSource, opts: { projectSlug?: string; analysis?: unknown }): ImportResult {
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
    if (!project && src.upstreamId) project = this.findByUpstream(src.kind, src.upstreamId);
    let created = false;

    this.db.exec("BEGIN");
    try {
      if (!project) {
        const id = "prj_" + randomUUID().replace(/-/g, "").slice(0, 16);
        const slug = opts.projectSlug ?? slugify(src.title ?? "app") + "-" + id.slice(4, 8);
        this.db.prepare(`INSERT INTO projects (id, org_id, slug, name, owner, source_kind, upstream_id, upstream_url, created_at)
          VALUES (?,?,?,?,?,?,?,?,?)`).run(id, DEFAULT_ORG, slug, src.title ?? slug, src.acquiredBy, src.kind,
          src.upstreamId ?? null, src.upstreamUrl ?? null, now);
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
}

export function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "app";
}
