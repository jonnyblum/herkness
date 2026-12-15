# 0001 — Host the control plane on Render for the connector test

Status: accepted for the test stage; revisit before the milestone deploy.

The plan named Fly.io. For the first deployment the requirement is narrower: Claude on the web must reach
our MCP endpoint over public HTTPS. Render deploys straight from this GitHub repo with a Dockerfile, so
nobody pastes a platform token into a session and no CLI has to work through the sandbox proxy.

What stays swappable: the app is one Docker image reading env vars. Moving to Fly, Railway or anything
that runs a container means writing that platform's config file, nothing else.

Known limits at this stage: free plan has no disk (SQLite and blobs reset on restart), cold starts after
idle. The milestone needs Postgres (Neon) + object storage (R2) anyway, which removes the disk question.
Custom domains with automatic TLS are supported by Render; that's re-checked at the milestone step.
