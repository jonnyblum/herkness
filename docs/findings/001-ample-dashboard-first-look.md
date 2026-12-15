# 001 — Ample Hydration dashboard: first look

Source: public Claude artifact (artifacts server, contract 0.0.0), read via the artifacts MCP `read_artifact`.

What it actually is (vs. what we assumed):

- **Plain HTML document, not a React artifact.** One `index.html`, 1,702 lines. Inline `<style>` and (inline) script.
  No recharts, no Tailwind, no shadcn. Charts are hand-drawn `svg.chart` elements.
  → The "Claude compat runtime" (pinned React/recharts/Tailwind) is not needed for this artifact at all.
    Library pinning still matters for React artifacts; it moves out of the critical path for milestone 1.
- **Logos are base64 WebP data URIs** (New Edition agency bar, Ample lockup). No external image hosts.
- **Font stack names "Inter" but nothing loads it**, so it falls back to system fonts (-apple-system / Segoe / Roboto / Arial).
  The original therefore renders *differently per viewer OS*. To be "identical" we must pick and pin a font set
  for both baseline and deployed capture, otherwise perceptual diffs fail on font substitution.
- **Animations/transitions exist** (`.filters` transition, tooltip opacity). Capture must disable them.
- **Sticky tab bar + sticky filter bar** with an IntersectionObserver-style "stuck" class; full-page screenshots must
  account for sticky elements.
- **An "admin refresh" section** (`.admin`, drag-and-drop `.drop` zone, `.banner`) hidden unless `.enabled`. It looks
  like the author's in-artifact mechanism for replacing the baked data by dropping a file in. This is the clearest
  signal of where the data binding belongs. Needs a full read of the script to confirm.

Capture from the public link:

- `claude.ai/artifact/<id>` is fronted by a Cloudflare bot challenge (Turnstile) for headless browsers.
  Headless Chromium gets "Just a moment..." instead of the app. We do not try to defeat bot protection.
- The artifact itself runs in `<uuid>.frame.claudeusercontent.com`, which only serves `/_warmup`; the document is
  delivered to the frame by the parent page, so it cannot be fetched directly.
- The sanctioned path to the bytes is the artifacts API (MCP `read_artifact` / `read_file`), which returns the exact
  document. For HTML artifacts the document *is* what the browser receives, so the "serve the compiled bytes" fallback
  is the default path for this class of artifact.
