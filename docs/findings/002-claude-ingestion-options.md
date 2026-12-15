# 002 — How can we legitimately get a Claude artifact's bytes?

Tested 2026-12-15 against the Ample Hydration dashboard
(`claude.ai/artifact/LQe8PHBJASm3FeurFTzudP`, slug `9d2a9f2c-4122-4653-b7e5-11d7acaf6616`, version `1794603023-0132`).

Ground rule for every test: plain, undisguised automation only. No proxies, stealth plugins,
fingerprint spoofing or CAPTCHA solving, now or later.

## Results

| # | Option | Result | Usable for assignlink? |
|---|--------|--------|------------------------|
| 1 | Anonymous headless load of `claude.ai/artifact/<id>` | Cloudflare challenge ("Just a moment...") before any app code runs. | No. |
| 2 | Anonymous headless load of `claude.ai/public/artifacts/<id>` | Same challenge. | No. |
| 3 | "Publish to web" domain `claude.site/artifacts/<id>` | `308` redirect to `claude.ai/public/artifacts/<id>`, which hits the challenge in (2). No separately protected origin. | No. |
| 4 | Plain HTTP GET of `claude.ai/public/artifacts/<id>` | `200`, but it's the claude.ai app shell (~480 KB of JS bootstrap). The artifact isn't in it; it arrives client-side. | No. |
| 5 | Artifact origin `<slug>.frame.claudeusercontent.com` | Serves only `/_warmup`. `/` and `/index.html` return `404`, because the parent page sends the document in. | No. |
| 6 | **Artifacts MCP server, authenticated as the artifact's owner** (`list_files`, `read_file`) | **Works.** Exact bytes saved to disk. `index.html`, 215,574 bytes, sha256 `a47e1a14…d57d`, matching the server's own hash. | **Yes, inside Claude.** See below. |
| 7 | Compliance API (`/v1/compliance/apps/...artifacts...`) | Documented and official. Needs an org Compliance API key and is described as for "compliance purposes". Addressed by artifact/version IDs; the docs give no mapping from a public link. | Only for Enterprise orgs whose admin opts in, and the stated purpose is compliance, not hosting. Don't build on it. |
| 8 | Logged-in user's browser cookies, replayed by our server | Not tested. The challenge fires at `api/challenge_redirect` before any session is looked at, so being logged in isn't what it checks. Holding a user's claude.ai session cookie on our server isn't an offered integration, and doing it headless is exactly the "bot pretending to be a person" case. | No. |
| 9 | Artifact "Download" | The current Claude Code artifact docs document no whole-artifact export. "Downloads" there means files the *page* generates (CSV, PNG). Docs and design canvases export to Word/PDF/MD/PNG. Legacy chat artifacts had download/copy controls in the panel, reported by secondary sources and not verified here. Nothing documented gives a stable download URL. | Manual only: the user downloads and gives us the file. |
| 10 | Legacy "Get embed code" (legacy chat artifacts, Free/Pro/Max) | Embeds Claude's hosted copy into another site with an allowed-domains list. It's still served by Claude, so we get no bytes, login, audit or persistence. | No (doesn't meet the output requirement). |

## What option 6 actually is

The tool I called "Claude's artifacts API" earlier is the **artifacts MCP server that Claude's own apps
attach to a session** (Claude Code here). It's authenticated as the signed-in user, so this was
an authenticated request made by the user's own assistant, and it worked.

What the docs say and don't say:
- The Claude Code artifacts docs describe the Artifact tool working *inside Claude Code for the signed-in user*.
- They document **no public endpoint, OAuth client or third-party connector** for reading artifacts.
  Connectors go the other way: artifacts call the user's claude.ai connectors.
- I couldn't see how this session's MCP connection is wired (process inspection was blocked), and I won't
  reuse a session's internal credentials from our servers anyway.

So the authenticated, legitimate path exists, but **only from inside a Claude session**. Our server
can't call it directly. Our server *can* be called from it.

## Recommended Claude ingestion paths

1. **MCP push (primary).** Ship an assignlink MCP server. The user adds it to Claude as a connector, then says
   "publish this artifact to assignlink". Claude reads the artifact with its own artifacts tools (as the
   user) and calls our `import_artifact` tool with the files, the slug/version and the hashes. It's the user's own
   request, through their own assistant, with nothing disguised. This is also the "MCP call" input from the brief.
   - Open question: claude.ai (web) passing ~210 KB through a tool argument. Claude Code can save the file
     and upload it through our CLI or HTTP endpoint instead. Needs a test from claude.ai.
2. **File / paste (always available).** The user downloads or copies the source. Same pipeline, `channel: "file"`.
3. **Link (convenience only).** We accept the claude.ai link to *identify* the artifact (slug → project
   mapping, change detection and the "last imported" display), but the bytes come from (1) or (2).

The Claude adapter therefore has `link: false` for fetching and `mcpPush: true`. Refetching ("resend") is
user-initiated from Claude, which matches the round trip in the milestone (change it in Claude, resend it).

## Baseline capture consequence

We can't screenshot the claude.ai-rendered artifact headlessly. For HTML artifacts we don't need to:
- the claude.ai viewer runs the document unchanged in a sandboxed iframe, and
- the exact bytes render completely on their own: 2 SVG charts, 2 tables, 23 body rows, 4 tabs,
  **0 console errors, 0 network requests**, page height 3072 px at 1280 wide.

Baseline = the exact bytes rendered in pinned Chromium with pinned fonts, animations off, fixed locale/timezone.
Every deployment is then compared perceptually against that.
What this doesn't capture is anything Claude's frame injects around the document (for capabilities such as storage
or connectors). This artifact declares none (contract `0.0.0`). Artifacts that do declare them need their
capabilities shimmed, and the analyzer flags them.

## Not resolved by documentation

- Whether a third-party OAuth path to the artifacts MCP server will be offered.
  Worth asking Anthropic directly. It would turn MCP push into a server-side refetch.
- Compliance API eligibility by plan and its terms beyond "compliance purposes".

## Sources

- Claude Code artifacts docs: https://code.claude.com/docs/en/artifacts
- Share artifacts (support): https://support.claude.com/en/articles/9547008-share-artifacts
- Compliance API, artifacts: https://platform.claude.com/docs/en/api/compliance/apps/artifacts
- Compliance API, artifact content download: https://platform.claude.com/docs/en/api/compliance/apps/artifacts/download
