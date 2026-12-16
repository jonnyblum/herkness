# Backlog: noted for later, not scheduled

## Font library (done 2026-12-16: 103 families vendored, served automatically)
Keep the ~100 most common web fonts (open-licence: Inter, Roboto, Open Sans, Lato, Montserrat,
Poppins, Source Sans, Noto, IBM Plex, JetBrains Mono, …) vendored and versioned in the builder, so any
artifact that names a font but never loads it gets the real face served with the app, offline,
pinned in captures. Today only Inter is vendored (`packages/builder/assets/fonts`).
Licence check per font; commercial fonts (SF, Segoe, Helvetica Neue) can't be served: map them to a
named open substitute and say so in the report.

## Import agent that fixes differences
When the render check finds differences, an agent (at import time, never in the serving path) looks
at the capture, diff image and signature, explains what's different, and offers fixes, or applies
them on its own when they're safe and reversible: fetch a missing font, vendor a component or library
an artifact assumes, add a shim for a missing runtime API, re-run the check until it converges. Every
fix lands as a recorded hosting layer (never an edit to the artifact's own code), so re-imports
replay it deterministically and the owner can see and undo each one.
