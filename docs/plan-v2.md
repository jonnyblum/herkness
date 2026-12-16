# assignlink — plan v2: from "it works" to the product

Status: proposal, 2026-12-16. Builds on what's proven: one MCP call from Claude publishes an
artifact to a public link we host, render-checked against the original, updated in place on re-send.

## The experience we're building

> In Claude: "publish this to assignlink." Seconds later: a link. Open it, it's your thing, looking
> exactly like it did in Claude, now at a real address. Claim it with one tap to keep it, add more,
> choose who sees each one, stack them into a portal, put it on your own domain.

The first publish needs no account, no settings, no setup. Everything else comes after
you've already seen it working.

## Principles (unchanged, now proven)

- **Wrap, don't modify.** Artifact bytes are stored and served untouched; everything we add is a
  recorded layer (fonts, shims, hides) that replays on every re-import.
- **Agents at import time, never in the serving path.** Analysis and fixes happen once and are written
  down; serving and re-imports are deterministic.
- **Verify, don't infer.** Every version is rendered headless and compared before it goes live.
- **Evolve tools compatibly.** Claude clients cache a connector's tool list at connect, so new tools don't
  reach existing users. We fix the tool surface once (Phase 1, while we have no outside users) and only
  make backward-compatible changes after that.

---

## Phase 1 — Perfect the MCP

Goal: any Claude user, with any artifact, gets a correct live link from one message, with zero setup.

### 1.1 Zero-touch upload (no allowed-domain setting)
The connector call reaches us from Anthropic's side; only the sandbox's `curl` upload is limited to its
allowed domains. Options, in order of preference:
1. **Presigned upload URLs on a storage host already on Claude's default allowlist** (S3, GCS or R2,
   whichever is there). The sandbox PUTs straight to storage; we pull from there and verify the hash.
   Needs: the default list (Settings → Capabilities), a bucket on that provider.
2. **Our own domain on the allowlist** once, at connect time (what works today), presented as a
   single, explained step in the connect flow.
3. **No shell available** (claude.ai without code execution): contents-in-the-call fallback for files
   under ~20 KB; above that, the reply gives a one-tap web upload link instead of failing.
4. Ask Anthropic whether directory-listed connectors can declare upload hosts. Worth one email.

### 1.2 Pull everything we need, the first time
Today we take files + hashes. The v2 tool takes, from the user's own Claude (which can read them):
- every file of the artifact (multi-file), its **assets** (images, fonts, data files);
- its **declaration**: capabilities (storage, uploads, connectors, Claude calls), runtime-contract version;
- its **stored data** if it declares a database (system of record: must be migrated, not re-derived);
- **where the data came from**, in Claude's words (e.g. "Meta Ads export, 9/10–11/13, columns …"):
  the seed for the data binding that ends frozen data;
- the artifact type (HTML page, React component, doc, sheet, deck) and the link/slug/version.
The server's reply tells Claude exactly which of these it still needs, so a missed item is fixed in
the same conversation instead of discovered later.

### 1.3 Tool surface v2 (frozen at the end of Phase 1)
| Tool | Purpose |
|---|---|
| `publish` | Declare an artifact (files+hashes, declaration, context). Returns upload targets or, when complete, the live link + report. Idempotent; call again to finish. |
| `my_links` | Your artifacts and portals, with links, visibility and last-updated. |
| `update_settings` | Visibility, portal membership, domain, all in plain fields (lets Claude do management by voice). |
`import_artifact` stays as an alias forever for clients that cached it.
Every result carries the same content in `content` (text) and `structuredContent` (some clients show
only one). The first line of every success is the link.

### 1.4 The words
Report rewritten for a non-technical owner: link first; one sentence on what happened; anything we
changed around the artifact, in plain words; anything that needs them, as a question. No ids, hashes
or deployment names unless asked. Same voice in email, console and replies.

### 1.5 Identity without friction
Claude custom connectors support OAuth. Connecting assignlink opens a page with one button,
**Connect**, that creates an anonymous space immediately: no email, no password. Every publish from
that Claude account lands in that space. **Claiming** = adding an email (magic link) or Google, any time
later; unclaimed spaces keep working for 30 days, then pause (never silently deleted).
This replaces the connector key in the URL.

Exit criteria: a fresh Claude account with nothing configured publishes a React artifact, an HTML
artifact and a multi-file artifact, each live and verified, in one message each.

---

## Phase 2 — Fidelity engine: match from the start, learn from every miss

Goal: hosted copies are indistinguishable from what the author saw in Claude, and each new kind of
artifact we meet makes the next one free.

### 2.1 Runtime catalog
A versioned manifest of what Claude's artifact runtimes provide: for React artifacts (React, Tailwind
build, shadcn/ui, lucide, recharts, d3, lodash, papaparse, SheetJS, mathjs, three, chart.js, plotly,
tone …) and for HTML pages (allowed CDN libraries). Pinned to the exact versions Claude serves, with a
weekly drift check. Lead to investigate: the artifact emulator tooling available in Claude sessions
may expose the runtime's real versions.

### 2.2 Fidelity registry (grows with use)
Content-addressed, vendored, licence-checked:
- **Fonts**: the ~100 most used open-licence families up front; commercial names (SF, Segoe, Helvetica)
  mapped to a named substitute and said so.
- **Libraries**: every catalog version, served from our origin (no third-party CDN at runtime).
- **Components and icon sets**.
- **Shims**: Claude runtime APIs (`window.storage`, `window.claude.complete`, uploads, downloads) backed
  by our services.

### 2.3 The fixing agent (import time only)
When the render check differs or the analyzer finds a gap, an agent reads the capture, diff and
signature, explains it in a sentence, and applies safe fixes on its own (fetch a font, add a library
version, add a shim), re-running the check until it converges. Every fix is a recorded layer the owner
can see and undo. Anything new it had to fetch is added to the registry for everyone after.

### 2.4 Verification upgrades
Mobile + desktop captures; interaction checks (click each tab, hover a chart); a thumbnail per version
(feeds the UI). Baseline per artifact; data refreshes judged on structure, not pixels.

Exit criteria: a corpus of 50 real artifacts (Claude HTML + React) all pass on first publish with no
human help; every miss on the way produced a registry entry or shim.

---

## Phase 3 — Spaces: many artifacts, real access

Goal: a company manages all its hosted artifacts in one place, with the right people seeing the right ones.

### Model
- **Space** (a person or a company) → **members** with roles (owner, admin, editor, viewer) → **teams**.
- **Artifact** (today's "project"): source, versions, live deployment, layers, link.
- **Visibility per artifact or portal**: only me · specific people · a team · the whole company
  (by email domain or membership) · anyone with the link.
- Every action audited; every artifact shows owner, last updated, what it touches.

### Platform changes this needs (do before inviting anyone)
- SQLite → **Postgres** (Railway), blobs → **object storage** (the same bucket as 1.1).
- **User-content isolation**: each artifact served from its own subdomain on a separate user-content
  domain, so one artifact's code can never read another's data or a viewer's session elsewhere.
- Email sending (Resend), Google sign-in alongside magic links.

---

## Phase 4 — Portals

A portal is a page made of artifacts, the way a dashboard is made of sheets: tabs, a grid or a
sidebar, each tile a live artifact with its own versions and checks. Portals have their own link,
visibility and branding (logo, colours, favicon). Portal access never widens an artifact's own access:
a viewer sees only the tiles they're allowed to see. Built in the UI by dragging thumbnails; also
buildable from Claude ("put these three on one page").

## Phase 5 — Your own domains

Any artifact or portal can be put on the owner's domain (`reports.client.com`, `client.com/ample`).
Self-serve: type the domain, add one DNS record we show, we verify and issue TLS automatically.
At scale this moves custom hostnames to Cloudflare for SaaS in front of Railway (Railway's
per-service domain limit won't stretch to thousands); our own app and user-content domains stay fixed.

## Phase 6 — Plans (later, design for it now)

Free + credits, Pro + credits. Nothing to build yet. To avoid painting into a corner, Phase 3 adds a
`plan` field per space and a usage ledger (publishes, verifications, storage, views) from day one, so
pricing later is a configuration, not a migration.

---

## The UI

**Feel:** WeTransfer-calm. One thing on screen at a time, full-bleed imagery behind a single quiet
card, flat colour, one typeface, no chrome, no menus to learn. Every action is one or two clicks.

**Screens (that's all of them):**
1. **The link moment**: what a publish opens to. Your artifact, big, live; above it the link with a copy
   button; one line: "Claim it to keep it."
2. **Claim**: email or Google. One field.
3. **Your space**: a grid of live thumbnails (from the verification captures). Each card: name, link,
   a visibility pill you click to change, "updated 2 hours ago".
4. **Artifact**: large preview; link; visibility; version timeline as thumbnails, click to roll back.
5. **Portal builder**: drag thumbnails into tabs or a grid, live preview, publish.
6. **Domain**: type it, see the one DNS record, done.
Sign-in and onboarding never stand between someone and their link.

---

## Decisions to make now (hard to reverse later)

| Decision | Proposal | Why now |
|---|---|---|
| Domains | One app domain (`assignlink.com`-style) for the product, a **separate user-content domain** for hosted artifacts (`*.assignlink.site`-style) | Security isolation depends on it; links get shared and must never change |
| Tool surface | Freeze v2 (1.3) before the first outside user | Cached tool lists |
| Identity | Our own accounts (magic link + Google), OAuth server for the connector | Anonymous-first + claim needs control of the account model |
| Storage | Postgres + object storage before multi-user | Single SQLite file can't be shared or scaled |
| Upload host | Whichever storage provider Claude's sandbox allows by default | Decides the bucket provider |

## Order and size (rough)

1. **Phase 1**: ~2 weeks. Highest leverage: removes all setup.
2. **Phase 3 platform changes** (Postgres, object storage, isolation, email): ~1 week, overlaps Phase 1.
3. **UI v1**: link moment, claim, space grid, artifact page: ~2 weeks.
4. **Phase 2**: ongoing from week 2; corpus-driven.
5. **Phase 4 portals**: ~2 weeks after spaces.
6. **Phase 5 domains**: ~1 week; Cloudflare for SaaS when volume needs it.

## Housekeeping before Phase 1
Rotate the connector key · Resend key + sender domain · delete stale GitHub branches · buy the two domains.
