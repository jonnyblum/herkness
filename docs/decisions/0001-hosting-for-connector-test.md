# 0001 — Host the control plane on Railway

Status: accepted. (First draft said Render; switched to Railway at the owner's request.)

Railway builds this repo's Dockerfile straight from GitHub, so no platform token has to come into a
build session, and it has the pieces the milestone needs on the same account: Postgres, volumes,
separate worker services, custom domains with automatic TLS.

Config: `railway.json` (Dockerfile builder, health check on /healthz). Railway injects `PORT` and
`RAILWAY_PUBLIC_DOMAIN`; the server uses the latter as its public URL unless `AL_PUBLIC_BASE_URL` is set.

What stays swappable: the app is one Docker image configured by env vars. Moving platforms means a new
config file, not code changes.

Test-stage limits: without a volume mounted at /data, SQLite and blobs reset on each deploy. Add a volume
(or move to Railway Postgres + object storage, as planned for the milestone) before anything real is stored.
