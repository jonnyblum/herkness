# 003 — First import through the assignlink connector

2026-12-15. Ample dashboard imported from a Claude session into project
`ample-hydration-performance-dashboard-336e`: 1 file, 215,574 bytes, sha256 matches the
artifacts server's own (`a47e1a14…d57d`). Report came back as designed.

## What we learned

1. **A model can't carry file bytes in a tool call.** The dashboard holds a 71,271-character base64
   block. Claude tested reproducing a 2,000-character slice: right length, 2 characters wrong
   (≈0.1%). Across the file that is dozens of errors; the hash check would reject it every time.
   → Bytes must move disk → HTTP. Contents-in-the-call stays only as a fallback for tiny files.

2. **Clients cache a connector's tool list from first connect.** We deployed `begin_import` /
   `finish_import`; the connected Claude never saw them, and Railway's request log showed its
   "refreshes" never asked our server for a new list.
   → Never rely on adding tools to reach existing users. Evolve existing tools in a backward-
   compatible way. The upload flow now lives inside `import_artifact`: send paths + sha256 with no
   content → get single-use upload commands → call again identically to finish.
   Claude found and used this from the cached tool list with no instructions from the user.

3. **Claude's code sandbox has its own outbound allowlist.** MCP calls go through Anthropic's side and
   reach us; the sandbox's `curl` to our host was refused (`CONNECT tunnel failed, 403`). For this
   run the owner's other session uploaded the verified bytes to the link.
   → Zero-touch needs either (a) our host added once to the user's allowed domains, or (b) upload
   links on a storage host that Claude's default allowlist already includes. Pending: the default list.

4. **Tool permissions default to "Needs approval"** in Claude for a custom connector. Fine for publishing.

## Open decisions raised by the import

- **Inter font**: page requests it, never loads it. Proposed: serve Inter from our side (no change to
  the artifact), pin it in baseline and deployment captures.
- **`#update` CSV panel**: local-only file drop that changes the numbers on that viewer's screen.
  Harmless to data, possibly confusing for clients. Keep, hide in the hosted copy, or owner-only.
- **Data is frozen**: refresh is still new CSV → republish artifact → re-import, until the Meta binding.

## Housekeeping

- The connector key appeared in a screenshot in chat; rotate it after testing.
- The service has no volume: every deploy wipes projects. Add a volume at `/data` before relying on state.
