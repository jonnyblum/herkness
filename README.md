# Herkness

**Headless hosting for anything built with AI.** Your artifacts to production, on your own domain, in seconds.

People now build real software in a chat: dashboards, client portals, internal tools. Most of it never leaves the chat. Herkness is the missing last step. No repo, no deploy, no server to configure. You ask your AI to publish, and seconds later it's a production-grade app at a real link, with sign-in, access control and your brand.

[herkness.com](https://herkness.com)

## How it works

1. **Connect once.** Add `herkness.com/mcp` to Claude, ChatGPT or any agent that speaks MCP. Setup is a paste: [herkness.com/start.md](https://herkness.com/start.md).
2. **Ask to publish.** The agent sends the artifact's files byte for byte. Herkness builds it, renders it in a real browser, and checks it looks exactly like the original before it goes live.
3. **It's live.** You get a link like `acme.herkness.com/q4-review`. From the same chat you can decide who can open it, group artifacts into a portal, or move everything onto `reports.yourcompany.com`.

Every new version is checked before it replaces the live one, so a bad publish never reaches the people you shared with.

## What you get

- **Your domain.** Add one DNS record and the whole space moves onto it, with certificates handled for you.
- **Access control.** Anyone with the link, only you, named people, or everyone at your company.
- **Portals.** Several artifacts on one branded page, as tabs or a grid. Each viewer sees only what they're allowed to open.
- **Fidelity.** HTML and React artifacts, fonts included, rendered the way they looked where they were built.

## Inside

A TypeScript monorepo on Node 22. No build step.

| Path | What it is |
|---|---|
| `apps/control` | The web app, the MCP server, and the server that hosts every space and custom domain |
| `packages/core` | Data model: users, spaces, versions, access, portals, domains |
| `packages/builder` | Turns an artifact into a self-contained, hostable app |
| `packages/verify` | Renders each version and compares it to the original |
| `packages/sources` | Reads artifacts from where they were built |
| `deploy/cloudflare` | The Worker that brings customer domains in through Cloudflare for SaaS |

## Run it locally

```bash
pnpm install
```

```bash
pnpm test
```

```bash
node --no-warnings=ExperimentalWarning apps/control/src/server.ts
```

The app runs on `http://localhost:8080`, with data in `.data/`.
