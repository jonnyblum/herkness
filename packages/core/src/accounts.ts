// Accounts: users, spaces (a person or a company), roles, teams, visibility, portals,
// custom domains, claim links, OAuth for the connector, usage. Same database as Store;
// SQL kept portable for the move to Postgres.

import { randomUUID, randomBytes, createHash } from "node:crypto";
import type { Store, ProjectRow } from "./store.ts";
import { publicPath, slugify } from "./store.ts";

/** Unclaimed spaces made through the connector pause after this many days (published-without-account pages: 7). */
export const UNCLAIMED_SPACE_DAYS = 30;

/** Words a space's own link names can't be: our routes on every host. */
const RESERVED_PATHS = new Set(["__al", "v", "s", "static", "login", "logout", "auth"]);

export type Role = "owner" | "admin" | "editor" | "viewer";
export type Visibility = "private" | "people" | "team" | "company" | "public";
export const VISIBILITIES: Visibility[] = ["private", "people", "team", "company", "public"];

export interface User { id: string; email: string | null; created_at: string; claimed_at: string | null }
export interface Space { id: string; name: string; kind: "personal" | "company"; plan: string; email_domain: string | null; created_at: string; created_by: string; subdomain: string | null }

/** Names a space can't take as its subdomain. */
export const RESERVED_SUBDOMAINS = new Set(("www app api admin mail email smtp imap pop ftp static assets cdn docs help support status blog about login signin signup " +
  "auth oauth mcp connect claim dashboard console settings billing pay payments security legal privacy terms abuse dev test staging prod production " +
  "herkness assignlink ns ns1 ns2 mx _acme-challenge").split(" "));
export const SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
export interface Portal {
  id: string; space_id: string; name: string; slug: string; public_path: string; visibility: Visibility; team_id: string | null;
  layout_json: string; branding_json: string; created_by: string; created_at: string; updated_at: string; space_path?: string | null;
}
export interface CustomDomain {
  hostname: string; target_kind: "project" | "portal" | "space"; target_id: string; space_id: string;
  status: "pending" | "active" | "error"; detail_json: string | null; created_at: string; verified_at: string | null;
}
export type Target = { kind: "project"; row: ProjectRow } | { kind: "portal"; row: Portal };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE, created_at TEXT NOT NULL, claimed_at TEXT
);
CREATE TABLE IF NOT EXISTS spaces (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, plan TEXT NOT NULL DEFAULT 'free',
  email_domain TEXT, created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS memberships (
  space_id TEXT NOT NULL REFERENCES spaces(id), user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL, added_at TEXT NOT NULL, PRIMARY KEY (space_id, user_id)
);
CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY, space_id TEXT NOT NULL REFERENCES spaces(id), name TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS team_members (
  team_id TEXT NOT NULL REFERENCES teams(id), user_id TEXT NOT NULL REFERENCES users(id), PRIMARY KEY (team_id, user_id)
);
-- "Specific people" for an artifact or portal: exact emails or whole domains ("@client.com").
CREATE TABLE IF NOT EXISTS grants (
  target_kind TEXT NOT NULL, target_id TEXT NOT NULL, pattern TEXT NOT NULL, added_by TEXT NOT NULL, added_at TEXT NOT NULL,
  PRIMARY KEY (target_kind, target_id, pattern)
);
CREATE TABLE IF NOT EXISTS portals (
  id TEXT PRIMARY KEY, space_id TEXT NOT NULL REFERENCES spaces(id), name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  public_path TEXT NOT NULL UNIQUE, visibility TEXT NOT NULL, team_id TEXT, layout_json TEXT NOT NULL,
  branding_json TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS custom_domains (
  hostname TEXT PRIMARY KEY, target_kind TEXT NOT NULL, target_id TEXT NOT NULL, space_id TEXT NOT NULL,
  status TEXT NOT NULL, detail_json TEXT, created_at TEXT NOT NULL, verified_at TEXT
);
CREATE TABLE IF NOT EXISTS claim_tokens (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS oauth_clients (
  id TEXT PRIMARY KEY, name TEXT, redirect_uris_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, user_id TEXT NOT NULL, redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL, scope TEXT, expires_at INTEGER NOT NULL, used_at INTEGER
);
CREATE TABLE IF NOT EXISTS oauth_tokens (
  token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL, client_id TEXT NOT NULL, user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL, revoked_at INTEGER
);
CREATE TABLE IF NOT EXISTS path_aliases (space_id TEXT NOT NULL, path TEXT NOT NULL, kind TEXT NOT NULL, target_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (space_id, path));
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS unclaimed_spaces (space_id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usage (
  id TEXT PRIMARY KEY, space_id TEXT NOT NULL, kind TEXT NOT NULL, qty INTEGER NOT NULL, at TEXT NOT NULL, detail_json TEXT
);
`;

const now = () => new Date().toISOString();
const id = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

export function emailMatches(patterns: string[], email: string | null | undefined): boolean {
  if (!email) return false;
  const e = email.toLowerCase(), domain = e.slice(e.lastIndexOf("@"));
  return patterns.some(p => p === e || (p.startsWith("@") && p === domain));
}

export class Accounts {
  store: Store;
  constructor(store: Store) {
    this.store = store;
    const db = store.db;
    db.exec(SCHEMA);
    addColumn(store, "projects", "space_id", "TEXT");
    addColumn(store, "projects", "visibility", "TEXT");
    addColumn(store, "projects", "team_id", "TEXT");
    addColumn(store, "projects", "created_by_user", "TEXT");
    addColumn(store, "sessions", "user_id", "TEXT");
    addColumn(store, "magic_tokens", "claim_user_id", "TEXT");
    addColumn(store, "spaces", "subdomain", "TEXT");
    addColumn(store, "unclaimed_spaces", "reason", "TEXT");
    addColumn(store, "projects", "space_path", "TEXT");
    addColumn(store, "portals", "space_path", "TEXT");
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS spaces_subdomain ON spaces(subdomain)");
    for (const sp of db.prepare("SELECT id, name, kind FROM spaces WHERE subdomain IS NULL").all() as Array<{ id: string; name: string; kind: string }>)
      db.prepare("UPDATE spaces SET subdomain = ? WHERE id = ?").run(this.freeSubdomain(sp.name), sp.id);
    for (const p of db.prepare("SELECT id FROM projects WHERE space_id IS NOT NULL AND space_path IS NULL").all() as Array<{ id: string }>) this.ensurePath("project", p.id);
    for (const p of db.prepare("SELECT id FROM portals WHERE space_path IS NULL").all() as Array<{ id: string }>) this.ensurePath("portal", p.id);
    // Once: shorten paths that were made from the whole name (ample-hydration-performance-dashboard -> ample).
    // The old path keeps working as a redirect.
    if (!db.prepare("SELECT 1 FROM meta WHERE key = 'short_paths_v1'").get()) {
      for (const kind of ["project", "portal"] as const) {
        const table = kind === "project" ? "projects" : "portals";
        for (const r of db.prepare(`SELECT id, name, space_id, space_path FROM ${table} WHERE space_id IS NOT NULL AND space_path IS NOT NULL`).all() as Array<{ id: string; name: string; space_id: string; space_path: string }>) {
          const full = slugify(r.name).slice(0, 48) || "page";
          if (r.space_path !== full && !(r.space_path.startsWith(full + "-") && /^\d+$/.test(r.space_path.slice(full.length + 1)))) continue; // someone chose it: leave it
          const next = this.pathCandidates(r.name).find(c => c.length < r.space_path.length && this.pathFree(r.space_id, c, r.id));
          if (next) this.movePath(kind, r.id, next);
        }
      }
      db.prepare("INSERT INTO meta (key, value) VALUES ('short_paths_v1', ?)").run(new Date().toISOString());
    }
    // Once: spaces nobody has claimed (made through the connector before expiry existed) get the 30-day window from now.
    if (!db.prepare("SELECT 1 FROM meta WHERE key = 'unclaimed_v1'").get()) {
      const until = Date.now() + UNCLAIMED_SPACE_DAYS * 86400_000;
      for (const r of db.prepare(`SELECT s.id FROM spaces s WHERE NOT EXISTS (SELECT 1 FROM unclaimed_spaces u WHERE u.space_id = s.id)
        AND EXISTS (SELECT 1 FROM memberships m WHERE m.space_id = s.id) AND NOT EXISTS (SELECT 1 FROM memberships m JOIN users x ON x.id = m.user_id WHERE m.space_id = s.id AND x.email IS NOT NULL)`).all() as Array<{ id: string }>)
        db.prepare("INSERT INTO unclaimed_spaces (space_id, expires_at, reason) VALUES (?, ?, 'connector')").run(r.id, until);
      db.prepare("INSERT INTO meta (key, value) VALUES ('unclaimed_v1', ?)").run(new Date().toISOString());
    }
    // Earlier access model -> visibility.
    db.exec("UPDATE projects SET visibility = CASE access WHEN 'signin' THEN 'people' ELSE 'public' END WHERE visibility IS NULL");
    // Earlier per-project viewers and domains -> grants and custom_domains.
    db.exec(`INSERT OR IGNORE INTO grants SELECT 'project', project_id, pattern, added_by, added_at FROM project_viewers`);
    // Domains now belong to a space and stand in for its herkness.com address. One made for a single
    // artifact or portal that isn't live yet becomes the space's domain (if the space has none).
    db.exec(`UPDATE custom_domains SET target_kind = 'space', target_id = space_id WHERE target_kind <> 'space' AND status <> 'active'
      AND NOT EXISTS (SELECT 1 FROM custom_domains o WHERE o.target_kind = 'space' AND o.target_id = custom_domains.space_id)
      AND hostname = (SELECT MIN(hostname) FROM custom_domains x WHERE x.space_id = custom_domains.space_id AND x.target_kind <> 'space' AND x.status <> 'active')`);
  }

  get db() { return this.store.db; }

  // ---------- users ----------
  getUser(userId: string): User | undefined { return this.db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as unknown as User | undefined; }
  userByEmail(email: string): User | undefined { return this.db.prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase()) as unknown as User | undefined; }

  /** A user with no email yet: what one-click Connect creates. Comes with a personal space. */
  createAnonymous(): { user: User; space: Space } {
    const uid = id("usr");
    this.db.prepare("INSERT INTO users (id, email, created_at) VALUES (?, NULL, ?)").run(uid, now());
    const space = this.createSpace(uid, "My space", "personal", `space-${randomBytes(3).toString("hex")}`);
    this.store.audit(uid, "user.created_anonymous", null, { spaceId: space.id });
    return { user: this.getUser(uid)!, space };
  }

  /** Find or create the user for an email. Product sign-ups get a personal space; viewers don't need one. */
  ensureUser(email: string, opts: { withSpace?: boolean } = {}): User {
    const e = email.toLowerCase();
    const existing = this.userByEmail(e);
    if (existing) return existing;
    const uid = id("usr");
    this.db.prepare("INSERT INTO users (id, email, created_at, claimed_at) VALUES (?, ?, ?, ?)").run(uid, e, now(), now());
    if (opts.withSpace !== false) this.createSpace(uid, `${e.split("@")[0]}'s space`, "personal", e.split("@")[0]);
    return this.getUser(uid)!;
  }

  /**
   * Attach an email to an anonymous user. If that email already has an account, the anonymous
   * user's spaces move into it (memberships transferred) and the existing user is returned.
   */
  claim(anonUserId: string, email: string): User {
    const e = email.toLowerCase();
    const anon = this.getUser(anonUserId);
    if (!anon) throw new Error("Unknown user.");
    if (anon.email) return anon;
    // Claimed: its links no longer expire.
    this.db.prepare("DELETE FROM unclaimed_spaces WHERE space_id IN (SELECT space_id FROM memberships WHERE user_id = ?)").run(anonUserId);
    const existing = this.userByEmail(e);
    this.db.exec("BEGIN");
    try {
      if (!existing) {
        this.db.prepare("UPDATE users SET email = ?, claimed_at = ? WHERE id = ?").run(e, now(), anonUserId);
      } else {
        const home = (this.db.prepare("SELECT s.id FROM spaces s JOIN memberships m ON m.space_id = s.id WHERE m.user_id = ? AND s.kind = 'personal' AND m.role = 'owner' ORDER BY s.created_at LIMIT 1").get(existing.id) as { id: string } | undefined)?.id;
        for (const m of this.db.prepare("SELECT space_id, role FROM memberships WHERE user_id = ?").all(anonUserId) as Array<{ space_id: string; role: string }>) {
          const sp = this.getSpace(m.space_id)!;
          const solo = (this.db.prepare("SELECT COUNT(*) n FROM memberships WHERE space_id = ?").get(m.space_id) as { n: number }).n === 1;
          if (home && sp.kind === "personal" && solo) {
            // Fold the anonymous personal space into the account's own space.
            // Paths are unique per space, so moved items get fresh ones in their new space.
            const movedP = (this.db.prepare("SELECT id FROM projects WHERE space_id = ?").all(m.space_id) as Array<{ id: string }>).map(r => r.id);
            const movedT = (this.db.prepare("SELECT id FROM portals WHERE space_id = ?").all(m.space_id) as Array<{ id: string }>).map(r => r.id);
            this.db.prepare("UPDATE projects SET space_id = ?, space_path = NULL WHERE space_id = ?").run(home, m.space_id);
            this.db.prepare("UPDATE portals SET space_id = ?, space_path = NULL WHERE space_id = ?").run(home, m.space_id);
            for (const x of movedP) this.ensurePath("project", x);
            for (const x of movedT) this.ensurePath("portal", x);
            this.db.prepare("UPDATE custom_domains SET space_id = ? WHERE space_id = ?").run(home, m.space_id);
            this.db.prepare("UPDATE usage SET space_id = ? WHERE space_id = ?").run(home, m.space_id);
            this.db.prepare("DELETE FROM memberships WHERE space_id = ?").run(m.space_id);
            this.db.prepare("DELETE FROM spaces WHERE id = ?").run(m.space_id);
          } else {
            this.db.prepare("INSERT OR IGNORE INTO memberships VALUES (?,?,?,?)").run(m.space_id, existing.id, m.role, now());
          }
        }
        this.db.prepare("DELETE FROM memberships WHERE user_id = ?").run(anonUserId);
        this.db.prepare("UPDATE oauth_tokens SET user_id = ? WHERE user_id = ?").run(existing.id, anonUserId);
        this.db.prepare("UPDATE claim_tokens SET user_id = ? WHERE user_id = ?").run(existing.id, anonUserId);
        this.db.prepare("UPDATE sessions SET user_id = ?, email = ? WHERE user_id = ?").run(existing.id, e, anonUserId);
        this.db.prepare("UPDATE projects SET created_by_user = ? WHERE created_by_user = ?").run(existing.id, anonUserId);
      }
      this.db.exec("COMMIT");
    } catch (err) { this.db.exec("ROLLBACK"); throw err; }
    const user = existing ?? this.getUser(anonUserId)!;
    this.store.audit(user.id, "user.claimed", null, { email: e, merged: Boolean(existing) });
    return user;
  }

  // ---------- spaces, roles, teams ----------
  createSpace(ownerUserId: string, name: string, kind: Space["kind"], subdomainHint?: string): Space {
    const sid = id("spc");
    this.db.prepare("INSERT INTO spaces (id, name, kind, created_at, created_by, subdomain) VALUES (?,?,?,?,?,?)").run(sid, name, kind, now(), ownerUserId, this.freeSubdomain(subdomainHint ?? name));
    this.db.prepare("INSERT INTO memberships VALUES (?,?,?,?)").run(sid, ownerUserId, "owner", now());
    return this.getSpace(sid)!;
  }
  // ---------- subdomains and paths ----------
  /** A free, valid subdomain based on a hint ("Nike, Inc." -> "nike", taken -> "nike-2"). */
  freeSubdomain(hint: string): string {
    // "jonny's space" -> "jonny", not "jonny-s-space".
    const cleaned = hint.replace(/[’']s\s+space$/i, "").replace(/\s+space$/i, "");
    let base = slugify(cleaned).replace(/^-+|-+$/g, "").slice(0, 28) || "space";
    if (base.length < 2 || RESERVED_SUBDOMAINS.has(base)) base = `${base}-space`;
    for (let i = 1; ; i++) {
      const c = i === 1 ? base : `${base}-${i}`;
      if (!this.db.prepare("SELECT 1 FROM spaces WHERE subdomain = ?").get(c)) return c;
    }
  }
  spaceBySubdomain(sub: string): Space | undefined { return this.db.prepare("SELECT * FROM spaces WHERE subdomain = ?").get(sub.toLowerCase()) as unknown as Space | undefined; }
  /** Change a space's subdomain. Returns an error message, or "" if done. */
  setSubdomain(spaceId: string, sub: string, by: string): string {
    const v = sub.trim().toLowerCase();
    if (!SUBDOMAIN_RE.test(v)) return "Use 2–32 letters, numbers or dashes.";
    if (RESERVED_SUBDOMAINS.has(v)) return "That name is reserved.";
    const taken = this.spaceBySubdomain(v);
    if (taken && taken.id !== spaceId) return "That name is taken.";
    this.db.prepare("UPDATE spaces SET subdomain = ? WHERE id = ?").run(v, spaceId);
    this.store.audit(by, "space.subdomain_changed", null, { spaceId, subdomain: v });
    return "";
  }
  /** Short, readable link names from a title: first word, then first two, three, then the whole name. */
  pathCandidates(name: string): string[] {
    const STOP = new Set(["the", "a", "an", "of", "for", "and", "to", "in", "on", "my", "our", "your", "with"]);
    const words = slugify(name).split("-").filter(w => w && !STOP.has(w));
    const out: string[] = [];
    for (let n = 1; n <= Math.min(3, words.length); n++) out.push(words.slice(0, n).join("-").slice(0, 48));
    out.push(slugify(name).slice(0, 48) || "page");
    return [...new Set(out)].filter(c => c.length >= 2 && !RESERVED_PATHS.has(c));
  }
  private spaceOf(kind: "project" | "portal", id: string): string | undefined {
    const r = this.db.prepare(`SELECT space_id FROM ${kind === "project" ? "projects" : "portals"} WHERE id = ?`).get(id) as { space_id: string | null } | undefined;
    return r?.space_id ?? undefined;
  }
  /** Free for this target: not another artifact's or portal's current path, nor another's old path. */
  pathFree(spaceId: string, path: string, targetId?: string): boolean {
    if (RESERVED_PATHS.has(path)) return false;
    const used = this.db.prepare("SELECT id FROM projects WHERE space_id = ? AND space_path = ? UNION SELECT id FROM portals WHERE space_id = ? AND space_path = ?").get(spaceId, path, spaceId, path) as { id: string } | undefined;
    if (used && used.id !== targetId) return false;
    const alias = this.db.prepare("SELECT target_id FROM path_aliases WHERE space_id = ? AND path = ?").get(spaceId, path) as { target_id: string } | undefined;
    return !alias || alias.target_id === targetId;
  }
  /** Change a path; the old one becomes a redirect to the new one. */
  private movePath(kind: "project" | "portal", id: string, next: string): void {
    const table = kind === "project" ? "projects" : "portals";
    const row = this.db.prepare(`SELECT space_id, space_path FROM ${table} WHERE id = ?`).get(id) as { space_id: string; space_path: string | null };
    this.db.prepare("DELETE FROM path_aliases WHERE space_id = ? AND path = ?").run(row.space_id, next);
    if (row.space_path && row.space_path !== next)
      this.db.prepare("INSERT OR REPLACE INTO path_aliases (space_id, path, kind, target_id, created_at) VALUES (?, ?, ?, ?, ?)").run(row.space_id, row.space_path, kind, id, new Date().toISOString());
    this.db.prepare(`UPDATE ${table} SET space_path = ? WHERE id = ?`).run(next, id);
  }
  /** Set the link name someone chose. Returns an error message, or "" when done. */
  setPath(kind: "project" | "portal", id: string, wanted: string, by: string): string {
    const v = slugify(wanted).slice(0, 48);
    if (v.length < 2) return "Use at least 2 letters or numbers.";
    const spaceId = this.spaceOf(kind, id);
    if (!spaceId) return "This isn't in a space yet.";
    if (!this.pathFree(spaceId, v, id)) return `"${v}" is already used in this space.`;
    this.movePath(kind, id, v);
    this.store.audit(by, "path.changed", kind === "project" ? id : null, { kind, id, path: v });
    return "";
  }
  /** An old path that now redirects: the target's current path. */
  pathRedirect(spaceId: string, path: string): string | undefined {
    const a = this.db.prepare("SELECT kind, target_id FROM path_aliases WHERE space_id = ? AND path = ?").get(spaceId, path) as { kind: string; target_id: string } | undefined;
    if (!a) return undefined;
    const r = this.db.prepare(`SELECT space_path FROM ${a.kind === "project" ? "projects" : "portals"} WHERE id = ? AND space_id = ?`).get(a.target_id, spaceId) as { space_path: string | null } | undefined;
    return r?.space_path ?? undefined;
  }
  /** Give an artifact or portal a readable path in its space, unique across both. Short by default. */
  ensurePath(kind: "project" | "portal", targetId: string): string {
    const table = kind === "project" ? "projects" : "portals";
    const row = this.db.prepare(`SELECT space_id, name, space_path FROM ${table} WHERE id = ?`).get(targetId) as { space_id: string | null; name: string; space_path: string | null } | undefined;
    if (!row || !row.space_id) return "";
    if (row.space_path) return row.space_path;
    const spaceId = row.space_id;
    const cands = this.pathCandidates(row.name);
    let c = cands.find(x => this.pathFree(spaceId, x, targetId));
    for (let i = 2; !c; i++) { const x = `${cands[0] ?? "page"}-${i}`; if (this.pathFree(spaceId, x, targetId)) c = x; }
    this.db.prepare(`UPDATE ${table} SET space_path = ? WHERE id = ?`).run(c, targetId);
    return c;
  }
  targetInSpace(spaceId: string, path: string): Target | undefined {
    const p = this.db.prepare("SELECT * FROM projects WHERE space_id = ? AND space_path = ?").get(spaceId, path) as unknown as ProjectRow | undefined;
    if (p) return { kind: "project", row: p };
    const pt = this.db.prepare("SELECT * FROM portals WHERE space_id = ? AND space_path = ?").get(spaceId, path) as unknown as Portal | undefined;
    return pt ? { kind: "portal", row: pt } : undefined;
  }

  getSpace(spaceId: string): Space | undefined { return this.db.prepare("SELECT * FROM spaces WHERE id = ?").get(spaceId) as unknown as Space | undefined; }
  spacesFor(userId: string): Array<Space & { role: Role }> {
    return this.db.prepare("SELECT s.*, m.role FROM spaces s JOIN memberships m ON m.space_id = s.id WHERE m.user_id = ? ORDER BY s.kind = 'personal' DESC, s.created_at").all(userId) as unknown as Array<Space & { role: Role }>;
  }
  /** The space new publishes from this user land in: their personal space. */
  homeSpace(userId: string): Space {
    const s = this.spacesFor(userId).find(x => x.kind === "personal" && x.role === "owner") ?? this.spacesFor(userId)[0];
    return s ?? this.createSpace(userId, "My space", "personal");
  }
  roleIn(spaceId: string, userId: string | undefined): Role | undefined {
    if (!userId) return undefined;
    return (this.db.prepare("SELECT role FROM memberships WHERE space_id = ? AND user_id = ?").get(spaceId, userId) as { role: Role } | undefined)?.role;
  }
  members(spaceId: string): Array<{ user_id: string; email: string | null; role: Role }> {
    return this.db.prepare("SELECT m.user_id, u.email, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.space_id = ? ORDER BY m.added_at").all(spaceId) as unknown as Array<{ user_id: string; email: string | null; role: Role }>;
  }
  addMember(spaceId: string, email: string, role: Role, by: string) {
    const u = this.ensureUser(email, { withSpace: false });
    this.db.prepare("INSERT INTO memberships VALUES (?,?,?,?) ON CONFLICT(space_id, user_id) DO UPDATE SET role = excluded.role").run(spaceId, u.id, role, now());
    this.store.audit(by, "space.member_added", null, { spaceId, email, role });
  }
  removeMember(spaceId: string, userId: string, by: string) {
    const owners = (this.db.prepare("SELECT COUNT(*) n FROM memberships WHERE space_id = ? AND role = 'owner' AND user_id <> ?").get(spaceId, userId) as { n: number }).n;
    if (this.roleIn(spaceId, userId) === "owner" && owners === 0) throw new Error("A space needs at least one owner.");
    this.db.prepare("DELETE FROM memberships WHERE space_id = ? AND user_id = ?").run(spaceId, userId);
    this.db.prepare("DELETE FROM team_members WHERE user_id = ? AND team_id IN (SELECT id FROM teams WHERE space_id = ?)").run(userId, spaceId);
    this.store.audit(by, "space.member_removed", null, { spaceId, userId });
  }
  updateSpace(spaceId: string, patch: { name?: string; kind?: Space["kind"]; email_domain?: string | null }, by: string) {
    const s = this.getSpace(spaceId)!;
    this.db.prepare("UPDATE spaces SET name = ?, kind = ?, email_domain = ? WHERE id = ?")
      .run(patch.name ?? s.name, patch.kind ?? s.kind, patch.email_domain === undefined ? s.email_domain : patch.email_domain, spaceId);
    this.store.audit(by, "space.updated", null, { spaceId, ...patch });
  }
  teams(spaceId: string): Array<{ id: string; name: string; members: number }> {
    return this.db.prepare("SELECT t.id, t.name, (SELECT COUNT(*) FROM team_members tm WHERE tm.team_id = t.id) members FROM teams t WHERE t.space_id = ? ORDER BY t.name").all(spaceId) as unknown as Array<{ id: string; name: string; members: number }>;
  }
  createTeam(spaceId: string, name: string, by: string): string {
    const tid = id("team");
    this.db.prepare("INSERT INTO teams VALUES (?,?,?,?)").run(tid, spaceId, name.trim(), now());
    this.store.audit(by, "team.created", null, { spaceId, teamId: tid, name });
    return tid;
  }
  setTeamMember(teamId: string, userId: string, on: boolean) {
    if (on) this.db.prepare("INSERT OR IGNORE INTO team_members VALUES (?,?)").run(teamId, userId);
    else this.db.prepare("DELETE FROM team_members WHERE team_id = ? AND user_id = ?").run(teamId, userId);
  }
  teamMemberIds(teamId: string): string[] {
    return (this.db.prepare("SELECT user_id FROM team_members WHERE team_id = ?").all(teamId) as Array<{ user_id: string }>).map(r => r.user_id);
  }
  inTeam(teamId: string, userId: string): boolean {
    return Boolean(this.db.prepare("SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?").get(teamId, userId));
  }

  // ---------- artifacts in spaces ----------
  projectsIn(spaceId: string): ProjectRow[] {
    return this.db.prepare("SELECT * FROM projects WHERE space_id = ? ORDER BY COALESCE(last_imported_at, created_at) DESC").all(spaceId) as unknown as ProjectRow[];
  }
  assignProject(projectId: string, spaceId: string, userId: string) {
    this.db.prepare("UPDATE projects SET space_id = ?, created_by_user = COALESCE(created_by_user, ?) WHERE id = ?").run(spaceId, userId, projectId);
    this.ensurePath("project", projectId);
  }
  setVisibility(kind: "project" | "portal", targetId: string, visibility: Visibility, teamId: string | null, by: string) {
    const table = kind === "project" ? "projects" : "portals";
    this.db.prepare(`UPDATE ${table} SET visibility = ?, team_id = ? WHERE id = ?`).run(visibility, visibility === "team" ? teamId : null, targetId);
    if (kind === "project") this.db.prepare("UPDATE projects SET access = ? WHERE id = ?").run(visibility === "public" ? "public" : "signin", targetId);
    this.store.audit(by, "visibility.changed", kind === "project" ? targetId : null, { kind, targetId, visibility, teamId });
  }
  rename(kind: "project" | "portal", targetId: string, name: string, by: string) {
    this.db.prepare(`UPDATE ${kind === "project" ? "projects" : "portals"} SET name = ? WHERE id = ?`).run(name.trim().slice(0, 120), targetId);
    this.store.audit(by, "renamed", kind === "project" ? targetId : null, { kind, targetId, name });
  }

  // ---------- grants (specific people) ----------
  grants(kind: "project" | "portal", targetId: string): string[] {
    return (this.db.prepare("SELECT pattern FROM grants WHERE target_kind = ? AND target_id = ? ORDER BY pattern").all(kind, targetId) as Array<{ pattern: string }>).map(r => r.pattern);
  }
  grant(kind: "project" | "portal", targetId: string, pattern: string, by: string) {
    this.db.prepare("INSERT OR IGNORE INTO grants VALUES (?,?,?,?,?)").run(kind, targetId, pattern.toLowerCase().trim(), by, now());
    this.store.audit(by, "access.granted", kind === "project" ? targetId : null, { kind, targetId, pattern });
  }
  revoke(kind: "project" | "portal", targetId: string, pattern: string, by: string) {
    this.db.prepare("DELETE FROM grants WHERE target_kind = ? AND target_id = ? AND pattern = ?").run(kind, targetId, pattern);
    this.store.audit(by, "access.revoked", kind === "project" ? targetId : null, { kind, targetId, pattern });
  }

  // ---------- the access rule ----------
  /**
   * Can this viewer open this artifact or portal? `viewer` is a signed-in user (possibly
   * anonymous) or undefined. Space owners and admins can always open everything in their space.
   */
  canView(target: { space_id: string | null; visibility: string | null; team_id: string | null; created_by_user?: string | null; created_by?: string }, kind: "project" | "portal", targetId: string, viewer: User | undefined): boolean {
    const vis = (target.visibility ?? "private") as Visibility;
    if (vis === "public") return true;
    if (!viewer) return false;
    const spaceId = target.space_id;
    if (!spaceId) return false;
    const role = this.roleIn(spaceId, viewer.id);
    if (role === "owner" || role === "admin") return true;
    const creator = kind === "project" ? target.created_by_user : target.created_by;
    if (creator && creator === viewer.id) return true;
    switch (vis) {
      case "private": return false;
      case "people": return Boolean(role) || emailMatches(this.grants(kind, targetId), viewer.email);
      case "team": return Boolean(target.team_id && this.inTeam(target.team_id, viewer.id));
      case "company": {
        if (role) return true;
        const d = this.getSpace(spaceId)?.email_domain;
        return Boolean(d && viewer.email && viewer.email.toLowerCase().endsWith("@" + d.replace(/^@/, "")));
      }
    }
    return false;
  }
  canEdit(spaceId: string | null, userId: string | undefined): boolean {
    if (!spaceId) return false;
    const r = this.roleIn(spaceId, userId);
    return r === "owner" || r === "admin" || r === "editor";
  }
  canAdmin(spaceId: string | null, userId: string | undefined): boolean {
    if (!spaceId) return false;
    const r = this.roleIn(spaceId, userId);
    return r === "owner" || r === "admin";
  }

  // ---------- portals ----------
  createPortal(spaceId: string, name: string, projectIds: string[], by: string): Portal {
    const pid = id("ptl");
    const slug = `${slugify(name)}-${pid.slice(4, 8)}`;
    const layout = { style: "tabs", tiles: projectIds.map(p => ({ project: p })) };
    this.db.prepare(`INSERT INTO portals (id, space_id, name, slug, public_path, visibility, team_id, layout_json, branding_json, created_by, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(pid, spaceId, name.trim() || "Portal", slug, publicPath(slug), "private", null, JSON.stringify(layout), JSON.stringify({}), by, now(), now());
    this.store.audit(by, "portal.created", null, { portalId: pid, spaceId });
    this.ensurePath("portal", pid);
    return this.getPortal(pid)!;
  }
  getPortal(idOrSlug: string): Portal | undefined { return this.db.prepare("SELECT * FROM portals WHERE id = ? OR slug = ?").get(idOrSlug, idOrSlug) as unknown as Portal | undefined; }
  portalByPublicPath(p: string): Portal | undefined { return this.db.prepare("SELECT * FROM portals WHERE public_path = ?").get(p) as unknown as Portal | undefined; }
  portalsIn(spaceId: string): Portal[] { return this.db.prepare("SELECT * FROM portals WHERE space_id = ? ORDER BY updated_at DESC").all(spaceId) as unknown as Portal[]; }
  updatePortal(portalId: string, patch: { layout?: unknown; branding?: unknown }, by: string) {
    const p = this.getPortal(portalId)!;
    this.db.prepare("UPDATE portals SET layout_json = ?, branding_json = ?, updated_at = ? WHERE id = ?")
      .run(patch.layout ? JSON.stringify(patch.layout) : p.layout_json, patch.branding ? JSON.stringify(patch.branding) : p.branding_json, now(), portalId);
    this.store.audit(by, "portal.updated", null, { portalId });
  }
  deletePortal(portalId: string, by: string) {
    this.db.prepare("DELETE FROM portals WHERE id = ?").run(portalId);
    this.db.prepare("DELETE FROM grants WHERE target_kind = 'portal' AND target_id = ?").run(portalId);
    this.db.prepare("DELETE FROM custom_domains WHERE target_kind = 'portal' AND target_id = ?").run(portalId);
    this.store.audit(by, "portal.deleted", null, { portalId });
  }
  portalsContaining(projectId: string): Portal[] {
    return (this.db.prepare("SELECT * FROM portals").all() as unknown as Portal[]).filter(p => JSON.parse(p.layout_json).tiles.some((t: any) => t.project === projectId));
  }

  // ---------- custom domains ----------
  domainFor(host: string): CustomDomain | undefined { return this.db.prepare("SELECT * FROM custom_domains WHERE hostname = ?").get(host.toLowerCase()) as unknown as CustomDomain | undefined; }
  domainsFor(kind: "project" | "portal" | "space", targetId: string): CustomDomain[] {
    return this.db.prepare("SELECT * FROM custom_domains WHERE target_kind = ? AND target_id = ?").all(kind, targetId) as unknown as CustomDomain[];
  }
  domainsInSpace(spaceId: string): CustomDomain[] { return this.db.prepare("SELECT * FROM custom_domains WHERE space_id = ? ORDER BY created_at").all(spaceId) as unknown as CustomDomain[]; }
  addCustomDomain(hostname: string, kind: "project" | "portal" | "space", targetId: string, spaceId: string, by: string): CustomDomain {
    this.db.prepare("INSERT INTO custom_domains (hostname, target_kind, target_id, space_id, status, created_at) VALUES (?,?,?,?,?,?)")
      .run(hostname.toLowerCase(), kind, targetId, spaceId, "pending", now());
    this.store.audit(by, "domain.added", kind === "project" ? targetId : null, { hostname, kind, targetId });
    return this.domainFor(hostname)!;
  }
  setDomainStatus(hostname: string, status: CustomDomain["status"], detail: unknown) {
    this.db.prepare("UPDATE custom_domains SET status = ?, detail_json = ?, verified_at = CASE WHEN ? = 'active' THEN COALESCE(verified_at, ?) ELSE verified_at END WHERE hostname = ?")
      .run(status, JSON.stringify(detail ?? null), status, now(), hostname);
  }
  removeCustomDomain(hostname: string, by: string) {
    this.db.prepare("DELETE FROM custom_domains WHERE hostname = ?").run(hostname);
    this.store.audit(by, "domain.removed", null, { hostname });
  }
  /** A space's own domain stands in for <sub>.herkness.com: same paths, same artifacts. */
  spaceForHost(host: string): Space | undefined {
    const d = this.domainFor(host);
    return d?.target_kind === "space" ? this.getSpace(d.target_id) : undefined;
  }
  spaceDomain(spaceId: string): CustomDomain | undefined {
    return this.db.prepare("SELECT * FROM custom_domains WHERE target_kind = 'space' AND target_id = ? ORDER BY created_at LIMIT 1").get(spaceId) as unknown as CustomDomain | undefined;
  }
  targetForHost(host: string): Target | undefined {
    const d = this.domainFor(host);
    if (!d || d.target_kind === "space") return undefined;
    if (d.target_kind === "project") { const row = this.store.getProject(d.target_id); return row ? { kind: "project", row } : undefined; }
    const row = this.getPortal(d.target_id); return row ? { kind: "portal", row } : undefined;
  }

  // ---------- claim links (the "your space" link in a publish reply) ----------
  /** Spaces made by publishing without an account (web or agent): links stop working at expiresAt unless claimed. */
  markUnclaimed(spaceId: string, expiresAt: number, reason: "publish" | "connector" = "publish"): void {
    this.db.prepare("INSERT OR REPLACE INTO unclaimed_spaces (space_id, expires_at, reason) VALUES (?, ?, ?)").run(spaceId, expiresAt, reason);
  }
  unclaimedInfo(spaceId: string | null | undefined): { until: number; reason: "publish" | "connector" } | undefined {
    if (!spaceId) return undefined;
    const r = this.db.prepare("SELECT expires_at, reason FROM unclaimed_spaces WHERE space_id = ?").get(spaceId) as { expires_at: number; reason: string | null } | undefined;
    return r ? { until: r.expires_at, reason: r.reason === "connector" ? "connector" : "publish" } : undefined;
  }
  unclaimedUntil(spaceId: string | null | undefined): number | undefined {
    if (!spaceId) return undefined;
    return (this.db.prepare("SELECT expires_at FROM unclaimed_spaces WHERE space_id = ?").get(spaceId) as { expires_at: number } | undefined)?.expires_at;
  }
  createClaimToken(userId: string, ttlMs = 30 * 24 * 3600 * 1000): string {
    const t = newToken();
    this.db.prepare("INSERT INTO claim_tokens VALUES (?,?,?,?)").run(hashToken(t), userId, Date.now(), Date.now() + ttlMs);
    return t;
  }
  userForClaimToken(t: string): User | undefined {
    const r = this.db.prepare("SELECT user_id, expires_at FROM claim_tokens WHERE token_hash = ?").get(hashToken(t)) as { user_id: string; expires_at: number } | undefined;
    return r && r.expires_at > Date.now() ? this.getUser(r.user_id) : undefined;
  }

  // ---------- sessions by user ----------
  createSession(tokenHash: string, user: User, host: string, ttlMs: number) {
    this.db.prepare("INSERT INTO sessions (token_hash, email, host, created_at, expires_at, user_id) VALUES (?,?,?,?,?,?)")
      .run(tokenHash, user.email ?? "", host, Date.now(), Date.now() + ttlMs, user.id);
  }
  sessionUser(tokenHash: string, host: string): User | undefined {
    const r = this.db.prepare("SELECT user_id, email, host, expires_at FROM sessions WHERE token_hash = ?").get(tokenHash) as { user_id: string | null; email: string; host: string; expires_at: number } | undefined;
    if (!r || r.host !== host || r.expires_at < Date.now()) return undefined;
    if (r.user_id) return this.getUser(r.user_id);
    return r.email ? this.ensureUser(r.email) : undefined;
  }

  // ---------- OAuth (connector sign-in) ----------
  registerClient(name: string | undefined, redirectUris: string[]): string {
    const cid = id("cli");
    this.db.prepare("INSERT INTO oauth_clients VALUES (?,?,?,?)").run(cid, name ?? null, JSON.stringify(redirectUris), now());
    return cid;
  }
  getClient(clientId: string): { id: string; name: string | null; redirect_uris: string[] } | undefined {
    const r = this.db.prepare("SELECT * FROM oauth_clients WHERE id = ?").get(clientId) as { id: string; name: string | null; redirect_uris_json: string } | undefined;
    return r && { id: r.id, name: r.name, redirect_uris: JSON.parse(r.redirect_uris_json) };
  }
  createCode(clientId: string, userId: string, redirectUri: string, codeChallenge: string, scope: string | null): string {
    const code = newToken();
    this.db.prepare("INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, scope, expires_at) VALUES (?,?,?,?,?,?,?)")
      .run(hashToken(code), clientId, userId, redirectUri, codeChallenge, scope, Date.now() + 5 * 60 * 1000);
    return code;
  }
  consumeCode(code: string): { client_id: string; user_id: string; redirect_uri: string; code_challenge: string } | undefined {
    const h = hashToken(code);
    const r = this.db.prepare("SELECT * FROM oauth_codes WHERE code_hash = ?").get(h) as any;
    if (!r || r.used_at || r.expires_at < Date.now()) return undefined;
    const u = this.db.prepare("UPDATE oauth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL").run(Date.now(), h);
    return u.changes === 1 ? r : undefined;
  }
  issueTokens(clientId: string, userId: string): { access_token: string; refresh_token: string; expires_in: number } {
    const access = newToken(), refresh = newToken(), ttl = 3600;
    this.db.prepare("INSERT INTO oauth_tokens VALUES (?,?,?,?,?,NULL)").run(hashToken(access), "access", clientId, userId, Date.now() + ttl * 1000);
    this.db.prepare("INSERT INTO oauth_tokens VALUES (?,?,?,?,?,NULL)").run(hashToken(refresh), "refresh", clientId, userId, Date.now() + 365 * 24 * 3600 * 1000);
    return { access_token: access, refresh_token: refresh, expires_in: ttl };
  }
  tokenUser(token: string, kind: "access" | "refresh"): { user: User; client_id: string } | undefined {
    const r = this.db.prepare("SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = ?").get(hashToken(token), kind) as any;
    if (!r || r.revoked_at || r.expires_at < Date.now()) return undefined;
    const user = this.getUser(r.user_id);
    return user && { user, client_id: r.client_id };
  }
  revokeToken(token: string) { this.db.prepare("UPDATE oauth_tokens SET revoked_at = ? WHERE token_hash = ?").run(Date.now(), hashToken(token)); }

  // ---------- usage (for plans later) ----------
  recordUsage(spaceId: string, kind: string, qty = 1, detail?: unknown) {
    this.db.prepare("INSERT INTO usage VALUES (?,?,?,?,?,?)").run(id("use"), spaceId, kind, qty, now(), detail ? JSON.stringify(detail) : null);
  }

  // ---------- bootstrap ----------
  /** The configured owner gets a user and space; any project without a space joins it. */
  bootstrapOwner(email: string, opts: { subdomain?: string; spaceName?: string } = {}): { user: User; space: Space } {
    const user = this.ensureUser(email);
    // The configured name and address are applied once (and again only if the configuration changes), to the
    // space set up the first time; renaming it in Settings afterwards sticks across restarts.
    const metaGet = (k: string) => (this.db.prepare("SELECT value FROM meta WHERE key = ?").get(k) as { value: string } | undefined)?.value;
    const metaSet = (k: string, v: string) => this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run(k, v);
    const known = metaGet("owner_space_id");
    let space = known && this.getSpace(known) && this.roleIn(known, user.id) ? this.getSpace(known)! : this.homeSpace(user.id);
    // A space made just now takes the configuration. On the first start with this code, an existing space keeps
    // the name and address it has (earlier code reapplied them on every start).
    const isNew = Date.now() - Date.parse(space.created_at) < 60_000;
    metaSet("owner_space_id", space.id);
    const lastName = metaGet("owner_space_name"), lastSub = metaGet("owner_space_subdomain");
    if (opts.spaceName && lastName !== opts.spaceName) {
      if ((lastName !== undefined || isNew) && space.name !== opts.spaceName) this.updateSpace(space.id, { name: opts.spaceName, kind: "company" }, user.id);
      metaSet("owner_space_name", opts.spaceName);
    }
    if (opts.subdomain && lastSub !== opts.subdomain) {
      if ((lastSub !== undefined || isNew) && space.subdomain !== opts.subdomain) {
        const err = this.setSubdomain(space.id, opts.subdomain, user.id);
        if (err) console.warn(`[bootstrap] couldn't set subdomain "${opts.subdomain}": ${err}`);
      }
      metaSet("owner_space_subdomain", opts.subdomain);
    }
    space = this.getSpace(space.id)!;
    for (const p of this.db.prepare("SELECT id FROM projects WHERE space_id IS NULL").all() as Array<{ id: string }>) this.assignProject(p.id, space.id, user.id);
    for (const d of this.db.prepare("SELECT hostname, project_id, created_at FROM domains").all() as Array<{ hostname: string; project_id: string; created_at: string }>) {
      this.db.prepare("INSERT OR IGNORE INTO custom_domains (hostname, target_kind, target_id, space_id, status, created_at) VALUES (?,?,?,?,?,?)")
        .run(d.hostname, "project", d.project_id, space.id, "active", d.created_at);
    }
    return { user, space };
  }
}

function addColumn(store: Store, table: string, col: string, type: string) {
  const cols = store.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some(c => c.name === col)) store.db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}
