// herkness.com/guides: one short, practical guide per question people ask (and ask their assistants).
// Each guide is written once, in a small Markdown subset, and served two ways:
// as a page for people (/guides/<slug>) and as plain Markdown for agents (/guides/<slug>.md).

import { escapeHtml as e } from "./auth.ts";
import { themed, THEME_BOOT, SITE_LIGHT, SITE_DARK } from "./theme.ts";

export const SITE = "https://herkness.com";
const UPDATED = "2026-12-18";
const PROMPT = "Use herkness.com/mcp to publish this artifact and reply with the live link.";
const CURL = `curl -s ${SITE}/publish \\
  -H "content-type: text/html" \\
  --data-binary @index.html`;
const CURL_FILES = `curl -s ${SITE}/publish \\
  -F "file=@index.html" \\
  -F "file=@app.js" \\
  -F "file=@style.css"`;
const AGENT_PROMPT = "Publish this with Herkness so I can open it on my phone and share it. Instructions: herkness.com/start.md. Reply with the live link.";

export type Guide = {
  slug: string;
  group: "tools" | "share" | "compare";
  title: string;        // the page's h1: the question, in the words people use
  seo: string;          // <title>, under ~60 characters
  description: string;  // meta description and the line under the title
  answer: string;       // the short answer, first thing on the page (and what answer engines quote)
  body: string;         // Markdown subset: ##, ###, paragraphs, - and 1. lists, ``` fences, `code`, **bold**, [links](/x)
  faqs: Array<[string, string]>;
  related: string[];
  agent?: boolean;      // written for coding agents: the closing box offers the agent prompt
};

export const GUIDES: Guide[] = [
  {
    slug: "claude-artifact-to-website",
    group: "tools",
    title: "How to turn a Claude artifact into a real website",
    seo: "Turn a Claude artifact into a real website",
    description: "Publish a Claude artifact at a real link with sign-in, privacy and your own domain, without rebuilding it or setting up hosting.",
    answer: "Add Herkness to Claude as a connector (herkness.com/mcp), then ask Claude to publish the artifact. Claude replies with a live link in seconds. It looks exactly like the artifact, and you choose who can open it.",
    body: `## Why not just share the artifact?

Claude's own share link works for a quick look, but it lives on Claude's site, everyone sees the same thing, and there's no way to restrict it to your team or a client. Herkness gives the same artifact a home of its own: a real address, a sign-in when you want one, and your own domain when you're ready.

## Steps

1. In Claude, open **Settings → Connectors** and choose **Add custom connector**.
2. Name it Herkness and paste \`herkness.com/mcp\`. Click **Connect**, then **Connect** again on the Herkness page. No sign-up.
3. In the chat where you built the artifact, send:

\`\`\`
${PROMPT}
\`\`\`

Claude replies with the live link, plus a link to claim your space with your email so the link stays yours.

## What you get

- **The same artifact.** Herkness hosts the code Claude wrote without changing it, then checks the hosted page renders the same as the original before it goes live.
- **A real address.** On a Herkness subdomain right away, and on your own domain (like reports.yourcompany.com) whenever you want.
- **Control over who sees it.** Just you, specific people, your team, the whole company, or anyone with the link.
- **Updates at the same link.** Ask Claude to update it and the new version replaces the old one. The previous version is kept so you can roll back.

## No connector? Upload the file

Download the artifact as an HTML file and drop it on [herkness.com/start](/start). You get the same live link.`,
    faqs: [
      ["Does Herkness change my artifact?", "No. It serves the files Claude made as they are, and adds hosting, sign-in and access control around them."],
      ["Is it free?", "Publishing a public link is free, with no account needed. Claim the link with your email (no password) to keep it."],
      ["Can I use my company's Claude account?", "Yes. On Team and Enterprise plans an admin usually adds the connector once, and then everyone in the workspace can use it."],
      ["What kinds of artifacts work?", "HTML pages, React components and multi-file apps: dashboards, calculators, reports, prototypes and small tools."],
    ],
    related: ["custom-domain-for-ai-apps", "private-ai-app-links", "chatgpt-canvas-to-website"],
  },
  {
    slug: "custom-domain-for-ai-apps",
    group: "share",
    title: "How to put a Claude or ChatGPT app on your own domain",
    seo: "Put a Claude or ChatGPT app on your own domain",
    description: "Serve what you built with Claude, ChatGPT or a coding agent at your own address, like reports.yourcompany.com, with HTTPS and sign-in included.",
    answer: "Publish it with Herkness, then add your domain under Settings → Domains and create the one DNS record it shows you. HTTPS is set up for you, and every page you publish can live under that domain.",
    body: `## Steps

1. **Publish the app.** From Claude or ChatGPT, use the Herkness connector (\`herkness.com/mcp\`). From a coding agent, one command does it (see [the coding agent guide](/guides/coding-agent-live-link)).
2. **Claim your space** with your email from the link in the reply. No password.
3. Open **Settings → Domains** and enter the address you want, for example \`reports.yourcompany.com\`.
4. **Add the DNS record** Herkness shows you (a CNAME) wherever your domain is managed: Cloudflare, GoDaddy, Namecheap, Google, Squarespace and so on.
5. Wait for the check to turn green, usually a few minutes. HTTPS certificates are issued and renewed automatically.

Your pages are now at addresses like \`reports.yourcompany.com/q4-review\`.

## Use a subdomain, not your main site

A subdomain such as reports., clients. or apps. keeps your main website untouched, and it reads clearly to the people you share it with.

## Before you have a domain

Every space gets a name on Herkness right away, like \`yourcompany.herkness.com\`. When you add your own domain, your pages keep the same paths.

## Put several apps under one address

Stack related apps into one portal with your logo and tabs across the top, such as a monthly report, a pipeline tracker and an onboarding checklist. Each viewer only sees the tabs they're allowed to open.`,
    faqs: [
      ["Do I need to move my website?", "No. You point one subdomain at Herkness. Your main site, email and everything else stay where they are."],
      ["Does it work with Cloudflare?", "Yes. Add the CNAME record in Cloudflare's DNS settings, like any other provider."],
      ["Is HTTPS included?", "Yes. Certificates are issued and renewed automatically."],
      ["Can each client get their own domain?", "Yes. Give each client their own space, and each space can have its own domain and branding."],
    ],
    related: ["send-prototype-to-clients", "client-proposals-as-live-pages", "private-ai-app-links"],
  },
  {
    slug: "send-prototype-to-clients",
    group: "share",
    title: "How to send a client a prototype on your own domain",
    seo: "Send clients a prototype on your own domain",
    description: "Share a prototype built with Claude, ChatGPT or a coding agent as a live, branded link your client can open on any device.",
    answer: "Publish the prototype with Herkness, put it on your domain (like clients.yourstudio.com), and share it only with the client's email addresses. They open a real, working page on their phone or laptop: no screenshots, no setup on their side.",
    body: `## Why a live link beats screenshots

A prototype is meant to be clicked. A live link lets the client try it on their own device, share it internally and come back to it later. When it's on your domain, it looks like your work, not a tool's.

## Steps

1. **Publish the prototype.** In Claude or ChatGPT, ask to publish it with \`herkness.com/mcp\`. From a coding agent, send \`index.html\` (or the whole build folder) to Herkness in one command.
2. **Choose who can open it.** Set it to specific people and add the client's emails, or a whole domain like \`@clientco.com\`. They sign in with a one-time email link, no password.
3. **Use your domain.** Add \`clients.yourstudio.com\` once under **Settings → Domains**. Every prototype after that lives under it.
4. **Send the link.** Paste it into an email, Slack or a text. Public links show a preview with the title and a picture of the page.

## Iterate without new links

When the client asks for changes, make them with your assistant or agent and publish again. The same link shows the new version, and the old one is kept if you need to roll back.

## Keep each client separate

Give each client their own space. Their prototypes, people and domain stay apart from everyone else's.`,
    faqs: [
      ["Does my client need an account?", "No. If the link is public they just open it. If it's private they enter their email and click the link we send. No password, nothing to install."],
      ["Will it work on their phone?", "Yes. If the prototype works on a phone, the hosted version does too."],
      ["Can I take it down later?", "Yes. Make it private or delete it in your space at any time."],
    ],
    related: ["custom-domain-for-ai-apps", "client-proposals-as-live-pages", "private-ai-app-links"],
  },
  {
    slug: "coding-agent-live-link",
    agent: true,
    group: "tools",
    title: "How to get a live link from any coding agent",
    seo: "Get a live public link from any coding agent",
    description: "Claude Code, Codex, Cursor and other agents can publish a page to a real public link with one command. No account, API key or deploy config.",
    answer: "Have the agent POST the file to herkness.com/publish. One command, no account or key: the reply's first line is the live link. Use it to show what the agent built on a real URL instead of localhost.",
    body: `## The command

\`\`\`
${CURL}
\`\`\`

The reply starts with \`LIVE: https://…\`, followed by a link to claim it with an email. For a built app with several files:

\`\`\`
${CURL_FILES}
\`\`\`

## Or just tell your agent

Paste this into Claude Code, Codex, Cursor or any agent that can run commands:

\`\`\`
${AGENT_PROMPT}
\`\`\`

The agent reads the plain-text instructions at \`herkness.com/start.md\` and does the rest.

## Why agents use it

- **No setup.** No account, project, API key, build settings or payment. The first publish works.
- **Seconds, not minutes.** One request returns a link; there's no build queue.
- **Built for people to look at.** Send the link to a teammate or a client, or open it on your phone. It's production, not localhost.
- **Free for public links.** Claim with an email to keep them; links published without an account last 7 days.

## Good to know

- Limits without an account: 5 MB and 100 files per publish, 10 publishes an hour from one address.
- Ask for JSON with \`-H "accept: application/json"\` to get \`link\`, \`claim_url\` and \`expires_at\` as fields.
- Static front-ends only: HTML, CSS, JavaScript, images, and React components. For a backend or database, use a hosting platform ([how they compare](/guides/herkness-vs-hosting-platforms)).`,
    faqs: [
      ["Do I need an API key?", "No. Publishing a public link needs no key or account. Claim it with an email to keep it and manage who can open it."],
      ["Which agents does it work with?", "Any agent that can run a shell command or make an HTTP request: Claude Code, Codex, Cursor, Windsurf, Gemini CLI, Aider and your own scripts."],
      ["Can I make the link private?", "Yes, after claiming it: only you, specific people, your team or company, or a password."],
      ["What does the agent need to send?", "The built files. A single index.html works; for a build folder, send each file with its path."],
    ],
    related: ["claude-code-publish", "codex-publish", "herkness-vs-hosting-platforms"],
  },
  {
    slug: "claude-code-publish",
    agent: true,
    group: "tools",
    title: "How to publish from Claude Code in one command",
    seo: "Publish from Claude Code in one command",
    description: "Get a live link for what Claude Code built: a prototype, a report, a dashboard. One command, no account or deploy setup.",
    answer: "Ask Claude Code to publish with Herkness, or add herkness.com/mcp as an MCP server so it's always available. Claude Code sends the files and replies with a live link you can open anywhere and share.",
    body: `## Fastest: just ask

In your Claude Code session, say:

\`\`\`
${AGENT_PROMPT}
\`\`\`

Claude Code builds if needed, sends the files to Herkness and gives you the link.

## Always available: add the MCP server

\`\`\`
claude mcp add --transport http herkness https://herkness.com/mcp
\`\`\`

Then run \`/mcp\` in Claude Code and connect Herkness. After that, "publish this to Herkness" works in any project, and links land in your own space.

## What to publish

Point it at what a person should open: a single HTML file, or the output folder of a front-end build (for example \`dist/\` or \`build/\`). Herkness serves the files as they are.

## Updating

Publish again from the same project and the same link updates. The previous version is kept for rollback.

## Share it properly

Once claimed, choose who can open it (just you, specific people, your team, or anyone with the link) and put it on your own domain if you like.`,
    faqs: [
      ["Do I need to set anything up?", "No. Asking Claude Code to publish works with no account. The MCP server is optional and keeps your links in one place."],
      ["Can it publish a Vite or Next.js build?", "Yes, for static output: run the build and publish the output folder. Server-side features need a hosting platform."],
      ["Where do my links live?", "In your Herkness space. Claim it with your email to manage them."],
    ],
    related: ["coding-agent-live-link", "codex-publish", "claude-artifact-to-website"],
  },
  {
    slug: "codex-publish",
    agent: true,
    group: "tools",
    title: "How to publish from OpenAI Codex",
    seo: "Publish from OpenAI Codex to a live link",
    description: "Turn what Codex built into a live public link with one command: no account, no API key and no deploy configuration.",
    answer: "Ask Codex to publish with Herkness. It runs one command that sends the files to herkness.com/publish and returns a live link. You can also add herkness.com/mcp as an MCP server so publishing is one step from any project.",
    body: `## Ask Codex

\`\`\`
${AGENT_PROMPT}
\`\`\`

Codex reads the instructions at \`herkness.com/start.md\`, sends the files and replies with the link.

## The command Codex runs

\`\`\`
${CURL}
\`\`\`

For several files, send each one:

\`\`\`
${CURL_FILES}
\`\`\`

## Add it as an MCP server (optional)

Add \`https://herkness.com/mcp\` as a streamable HTTP MCP server in Codex's configuration. Codex then has publish, my_links and update_settings tools, and your links are kept together in one space.

## In Codex cloud tasks

Cloud sandboxes often limit network access. If the publish command is blocked, allow \`herkness.com\` in the environment's network settings, or download the files and drop them on [herkness.com/start](/start).`,
    faqs: [
      ["Does Codex need an API key for Herkness?", "No. Public links need no key or account."],
      ["Can I publish a whole build folder?", "Yes. Send each file with its path, up to 100 files and 5 MB per publish."],
      ["How do I keep the link?", "Open the claim link in the reply and enter your email. No password."],
    ],
    related: ["coding-agent-live-link", "claude-code-publish", "herkness-vs-hosting-platforms"],
  },
  {
    slug: "chatgpt-canvas-to-website",
    group: "tools",
    title: "How to publish a ChatGPT canvas as a live website",
    seo: "Publish a ChatGPT canvas as a live website",
    description: "Take a page, dashboard or tool you made in ChatGPT and put it at a real link, with privacy controls and your own domain.",
    answer: "Add Herkness to ChatGPT as a connector (herkness.com/mcp) and ask ChatGPT to publish what it made, or download the HTML and drop it on herkness.com. Either way you get a live link in seconds.",
    body: `## With the connector

1. In ChatGPT, open **Settings → Apps & Connectors** and add a custom connector.
2. Name it Herkness and use \`https://herkness.com/mcp\`. Connect. No sign-up.
3. In the chat, send:

\`\`\`
${PROMPT}
\`\`\`

ChatGPT replies with the live link and a link to claim it with your email.

## Without the connector

1. Ask ChatGPT for the page as a single HTML file, then download it (or copy it into a file called \`index.html\`).
2. Drop the file on [herkness.com/start](/start).
3. You land on your new page with its link, ready to share.

## Then make it yours

- Choose who can open it: just you, specific people, your team, or anyone with the link.
- Put it on your own domain, like \`tools.yourcompany.com\`.
- Publish again to update it at the same link.`,
    faqs: [
      ["Which ChatGPT plans can add connectors?", "Custom connectors depend on your plan and workspace settings. If you can't add one, use the file upload, which works with any plan."],
      ["Does it work with Codex too?", "Yes. See the Codex guide for the one-command version."],
      ["Is it free?", "Public links are free. Claim them with your email to keep them."],
    ],
    related: ["claude-artifact-to-website", "custom-domain-for-ai-apps", "codex-publish"],
  },
  {
    slug: "grok-publish",
    group: "tools",
    title: "How to publish what you build with Grok",
    seo: "Publish a page you built with Grok",
    description: "Put an HTML page, dashboard or prototype made with Grok at a live link you can share, with no hosting setup.",
    answer: "Ask Grok for the page as one HTML file, save it, and drop it on herkness.com. You get a live link in seconds. If you're using Grok through an agent that can run commands, it can publish in one command instead.",
    body: `## Steps

1. Ask Grok: "Give me this as a single, self-contained HTML file."
2. Save the result as \`index.html\`.
3. Drop it on [herkness.com/start](/start). Your page opens at its new link.
4. Claim the link with your email to keep it, change who can open it, or put it on your own domain.

## From an agent or script

If Grok is running inside a tool that can run commands, have it publish directly:

\`\`\`
${CURL}
\`\`\`

## Tips for a page that publishes cleanly

- Ask for one file with the CSS and JavaScript inside it.
- Images can be links to images online, or embedded.
- Data can be written into the page. For live data, keep the page calling a public API.`,
    faqs: [
      ["Do I need an account?", "No. Drop the file and you get a link. Claim it with your email to keep it."],
      ["Can I update the page later?", "Yes. Once claimed, publish the new version to the same link from your space."],
    ],
    related: ["coding-agent-live-link", "chatgpt-canvas-to-website", "custom-domain-for-ai-apps"],
  },
  {
    slug: "client-proposals-as-live-pages",
    group: "share",
    title: "How to send client proposals as live, private pages",
    seo: "Send client proposals as live, private pages",
    description: "Turn a proposal built with Claude or ChatGPT into a branded web page only your client can open, on your own domain.",
    answer: "Build the proposal as a page with your assistant, publish it with Herkness, share it only with the client's emails, and put it on your domain. The client opens a polished page instead of an attachment, and you can update it without sending a new file.",
    body: `## Why a page instead of a PDF

A page can include live pricing tables, timelines, interactive estimates and embedded prototypes. It reads well on a phone, and the link never goes stale: change the scope and the client sees the latest version at the same address.

## Steps

1. **Build it.** Ask Claude or ChatGPT for a one-page proposal: summary, scope, timeline, pricing and next steps. Give it your brand colors and logo.
2. **Publish it** with \`herkness.com/mcp\`, or drop the HTML file on [herkness.com/start](/start).
3. **Make it private.** Set it to specific people and add the client's emails. They sign in with a one-time email link.
4. **Use your domain.** Proposals live at addresses like \`proposals.yourstudio.com/acme\`.

## Keep proposals organized

- One space per client keeps proposals, prototypes and reports together and apart from other clients.
- A portal can collect everything for one client on one page, with tabs.
- Your space lists every proposal with who can open it and when it changed.`,
    faqs: [
      ["Can I protect it with a password instead of emails?", "Yes. Choose a password when you share it, and send the password separately."],
      ["Can the client forward it?", "Only if you allow it. Private links ask each person to sign in with an email you've approved."],
      ["Can I reuse a proposal as a template?", "Yes. Ask your assistant to copy it for the next client and publish it as a new page."],
    ],
    related: ["send-prototype-to-clients", "private-ai-app-links", "custom-domain-for-ai-apps"],
  },
  {
    slug: "private-ai-app-links",
    group: "share",
    title: "How to make an AI-built app private: password, email or SSO",
    seo: "Make an AI-built app private: password, email or SSO",
    description: "Control who can open what you built with Claude, ChatGPT or a coding agent: only you, specific people, your team, your company via SSO, or a password.",
    answer: "Publish it with Herkness, then pick who can open it: only you, specific people by email, a team, your whole company through single sign-on, a password, or anyone with the link. You can change it at any time without changing the link.",
    body: `## The options

- **Only me.** Nobody else can open it, even with the link.
- **Specific people.** Add emails or a whole domain (\`@clientco.com\`). They sign in with a one-time email link, no password.
- **A team.** Everyone on the team, and new members automatically.
- **The company.** Everyone signed in through your company's single sign-on (Google Workspace, Microsoft Entra ID, Okta).
- **Password.** Anyone with the link and the password.
- **Anyone with the link.** Public, with a proper link preview.

## How to set it

In your space, open the page and choose **Who can open it**. From Claude or ChatGPT you can also say, for example, "make my Q4 dashboard visible only to people at acme.com".

## What's protected

The sign-in happens before any of the app loads, and each app runs sealed off from every other app on Herkness. Link previews are only shown for public links, so a private page never leaks a picture of itself into a chat.`,
    faqs: [
      ["Can I change who can open it later?", "Yes, at any time, and the link stays the same."],
      ["Do viewers need a Herkness account?", "No. They sign in with their email, your company's single sign-on, or a password, depending on what you chose."],
      ["Is it safe for internal company data?", "Each app is isolated, and access is checked on every visit. For regulated data, check with your IT team, who can review how it's set up."],
    ],
    related: ["send-prototype-to-clients", "client-proposals-as-live-pages", "custom-domain-for-ai-apps"],
  },
  {
    slug: "herkness-vs-hosting-platforms",
    group: "compare",
    title: "Herkness vs. Vercel, Netlify and Railway for agent-built apps",
    seo: "Herkness vs. Vercel, Netlify and Railway",
    description: "When to publish an AI-built page with Herkness and when to deploy it to a hosting platform: setup, speed, sign-in, domains and price.",
    answer: "Use Herkness when an assistant or agent built something people should see now: one command, no account, a live link in seconds, with sign-in and your domain included. Use a hosting platform when you're running a full application with a backend, database or build pipeline.",
    body: `## Side by side

- **Setup.** Herkness: none, the first publish works. Hosting platforms: an account, a project, often a Git repository and build settings.
- **Time to a link.** Herkness: seconds, one request. Hosting platforms: a build and deploy, usually minutes.
- **What it hosts.** Herkness: front-ends, so HTML, CSS, JavaScript, React components and their assets. Hosting platforms: full applications, including servers, functions and databases.
- **Sign-in and sharing.** Herkness: built in, from specific emails to company single sign-on. Hosting platforms: usually something you build or add.
- **Custom domain.** Both. On Herkness, one DNS record per domain, with HTTPS included.
- **Price.** Herkness: public links are free. Hosting platforms: free tiers with limits, then paid plans.

## Why agents use Herkness

An agent that has just built something needs to show it to a person. Setting up a hosting project means credentials, configuration and a deploy, and it stops to ask. Publishing to Herkness is one request the agent can always make, and the reply is the link.

## Using both

A common path: prototype on Herkness, then move the app to a hosting platform when it grows a backend. Herkness serves your files as they are, so nothing needs undoing when you move.`,
    faqs: [
      ["Can Herkness run my API or database?", "No. Herkness hosts front-ends. Pages can call APIs hosted elsewhere."],
      ["Is Herkness free?", "Publishing public links is free, with no account needed. Claim them with an email to keep them."],
      ["Can I move a page to a hosting platform later?", "Yes. Your files are served unchanged, so the same files deploy anywhere."],
    ],
    related: ["coding-agent-live-link", "claude-code-publish", "custom-domain-for-ai-apps"],
  },
];

const GROUPS: Array<[Guide["group"], string]> = [["tools", "Publish from your tool"], ["share", "Share with clients and teams"], ["compare", "Compare"]];
const bySlug = new Map(GUIDES.map(g => [g.slug, g]));
export const guide = (slug: string) => bySlug.get(slug);

// ---------- Markdown subset → HTML ----------

const COPY_ICON = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.6"/><path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/></svg>`;

function inline(s: string): string {
  return e(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, href) => `<a href="${href}">${t}</a>`);
}

export function mdToHtml(md: string): string {
  const out: string[] = [];
  const lines = md.split("\n");
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (l.startsWith("```")) {
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) code.push(lines[i]);
      i++;
      const text = code.join("\n");
      out.push(`<div class="code"><pre>${e(text)}</pre><button type="button" data-copy="${e(text)}" aria-label="Copy" title="Copy">${COPY_ICON}</button></div>`);
      continue;
    }
    const h = /^(#{2,3}) (.*)$/.exec(l);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    const list = /^(- |\d+\. )/.exec(l);
    if (list) {
      const ordered = list[1] !== "- ";
      const items: string[] = [];
      while (i < lines.length && /^(- |\d+\. )/.test(lines[i])) { items.push(lines[i].replace(/^(- |\d+\. )/, "")); i++; }
      out.push(`<${ordered ? "ol" : "ul"}>${items.map(t => `<li>${inline(t)}</li>`).join("")}</${ordered ? "ol" : "ul"}>`);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(```|#{2,3} |- |\d+\. )/.test(lines[i])) { para.push(lines[i]); i++; }
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  return out.join("\n");
}

// ---------- Pages ----------

const face = (family: string, id: string, file: string) =>
  `@font-face{font-family:"${family}";font-style:normal;font-weight:100 900;font-display:swap;src:url(/static/fonts/${id}/${file}) format("woff2")}`;

const CSS = `
${face("Geist", "geist", "geist-latin-wght-normal.woff2")}
${face("Geist Mono", "geist-mono", "geist-mono-latin-wght-normal.woff2")}
${themed(SITE_LIGHT, SITE_DARK)}
*{box-sizing:border-box}html{-webkit-font-smoothing:antialiased;text-size-adjust:100%}
body{margin:0;background:var(--page);color:var(--ink);font:16px/1.65 Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
nav{max-width:720px;margin:0 auto;padding:0 20px;height:60px;display:flex;align-items:center;justify-content:space-between}
nav .links{display:flex;gap:20px;font-size:13px}nav .links a{color:var(--ink2)}
.logo{font-weight:700;font-size:20px;letter-spacing:-.055em;line-height:1;color:var(--ink)}.logo span{color:var(--logo-dot);margin-left:.04em}.logo:hover{text-decoration:none}
main{max-width:720px;margin:0 auto;padding:24px 20px 72px}
.crumb{font:500 12px "Geist Mono",monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}.crumb a{color:var(--muted)}
h1{font-size:clamp(28px,4.6vw,38px);font-weight:600;letter-spacing:-.035em;line-height:1.12;margin:12px 0 0;text-wrap:balance}
.lead{font-size:17px;color:var(--ink2);margin:12px 0 0}
.answer{margin:28px 0 0;padding:18px 20px;border-radius:14px;background:var(--surface);border:1px solid var(--line)}
.answer b{display:block;font:500 12px "Geist Mono",monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:0 0 6px}
.answer p{margin:0;color:var(--ink)}
article h2{font-size:21px;font-weight:600;letter-spacing:-.02em;line-height:1.3;margin:40px 0 0}
article h3{font-size:17px;font-weight:600;margin:28px 0 0}
article p,article li{color:var(--ink2)}article p{margin:12px 0 0}
article ul,article ol{margin:12px 0 0;padding-left:22px}article li{margin:6px 0;padding-left:2px}
article b{color:var(--ink);font-weight:600}
code{font:.88em "Geist Mono",ui-monospace,monospace;background:var(--silver);box-shadow:inset 0 0 0 1px var(--line);border-radius:5px;padding:1px 5px;color:var(--ink);overflow-wrap:anywhere}
.code{position:relative;margin:14px 0 0;border:1px solid var(--line);border-radius:12px;background:var(--surface)}
.code pre{margin:0;padding:14px 48px 14px 16px;font:13.5px/1.6 "Geist Mono",ui-monospace,monospace;color:var(--ink);white-space:pre-wrap;overflow-wrap:normal;word-break:normal;overflow-x:auto}
.code button{position:absolute;top:8px;right:8px;display:grid;place-items:center;width:30px;height:30px;border:0;border-radius:8px;background:transparent;color:var(--muted);cursor:pointer}
.code button:hover{background:var(--silver);color:var(--ink)}.code button.ok{color:#16a34a}.code svg{width:15px;height:15px}
.faq{margin:44px 0 0}.faq h2{margin:0}
.faq details{border-top:1px solid var(--line);padding:14px 0}.faq details:last-child{border-bottom:1px solid var(--line)}
.faq summary{cursor:pointer;font-weight:600;color:var(--ink);list-style:none;display:flex;justify-content:space-between;gap:16px}
.faq summary::-webkit-details-marker{display:none}.faq summary::after{content:"+";color:var(--muted);font-weight:400}.faq details[open] summary::after{content:"–"}
.faq details p{margin:8px 0 0;color:var(--ink2)}
.cta{margin:44px 0 0;padding:22px;border-radius:16px;background:var(--surface);border:1px solid var(--line)}
.cta h2{margin:0;font-size:18px}.cta p{margin:6px 0 0;color:var(--ink2)}
.cta .row{display:flex;gap:10px;flex-wrap:wrap;margin:14px 0 0}
.btn{display:inline-flex;align-items:center;height:38px;padding:0 16px;border-radius:10px;background:var(--ink);color:var(--on-ink);font:500 14px Geist,sans-serif;border:0;cursor:pointer}
.btn:hover{background:var(--ink-hover);text-decoration:none}.btn.light{background:var(--page);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line2)}
.more{margin:40px 0 0}.more h2{font-size:13px;font:500 12px "Geist Mono",monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:0}
.list{list-style:none;margin:12px 0 0;padding:0}
.list li{border-top:1px solid var(--line)}.list li:last-child{border-bottom:1px solid var(--line)}
.list a{display:block;padding:14px 0;color:var(--ink)}.list a:hover{text-decoration:none}.list a:hover b{text-decoration:underline}
.list b{font-weight:600}.list span{display:block;color:var(--ink2);font-size:14.5px;margin-top:2px}
.group{margin:40px 0 0}.group h2{font:500 12px "Geist Mono",monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:0}
.updated{margin:32px 0 0;font-size:13px;color:var(--muted)}
footer{max-width:720px;margin:0 auto;padding:24px 20px 40px;border-top:1px solid var(--line);display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;font-size:13px;color:var(--muted)}
footer a{color:var(--muted)}
@media (max-width:560px){nav{padding:0 16px}main{padding:16px 16px 56px}.lead{font-size:16px}.answer{padding:16px}.cta{padding:18px}article h2{font-size:19px;margin-top:34px}.code pre{font-size:12.5px}}
`;


const COPY_JS = `<script>document.addEventListener("click",function(ev){var b=ev.target.closest("[data-copy]");if(!b||b.dataset.busy)return;navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function(){var o=b.innerHTML;b.dataset.busy="1";b.classList.add("ok");if(b.classList.contains("btn")){var w=b.getBoundingClientRect().width;b.style.width=w+"px";b.style.justifyContent="center";b.textContent="Copied ✓"}else b.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>';setTimeout(function(){b.innerHTML=o;b.classList.remove("ok");b.style.width="";delete b.dataset.busy},1600)})});</script>`;

const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

function shell(o: { title: string; description: string; path: string; head?: string; body: string }): string {
  const url = SITE + o.path;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${e(o.title)}</title>
<meta name="description" content="${e(o.description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article"><meta property="og:site_name" content="Herkness"><meta property="og:title" content="${e(o.title)}"><meta property="og:description" content="${e(o.description)}"><meta property="og:url" content="${url}"><meta property="og:image" content="https://herkness.com/og.jpg"><meta property="og:image:width" content="2400"><meta property="og:image:height" content="1260"><meta property="og:image:alt" content="Push to prod"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="https://herkness.com/og.jpg">
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">${o.head ?? ""}
<style>${CSS}</style>${THEME_BOOT}</head><body>
<nav><a class="logo" href="/">Herkness<span>.</span></a><div class="links"><a href="/guides">Guides</a><a href="/start">Get started</a></div></nav>
<main>${o.body}</main>
<footer><span>Herkness · <a href="/guides">Guides</a> · <a href="/start">Get started</a></span><span><a href="/terms">Terms of Service</a> · <a href="/privacy">Privacy Policy</a></span></footer>
${COPY_JS}</body></html>`;
}

const cta = (agent = false) => {
  const [lead, text] = agent ? ["Paste this into your coding agent. No account needed.", AGENT_PROMPT] : ["Paste this into the chat where you built it. No account needed.", PROMPT];
  return `<div class="cta"><h2>Publish your first link</h2><p>${lead}</p>
<div class="code"><pre>${e(text)}</pre><button type="button" data-copy="${e(text)}" aria-label="Copy" title="Copy">${COPY_ICON}</button></div>
<div class="row"><a class="btn" href="/start">Set up in a minute</a><a class="btn light" href="/guides">All guides</a></div></div>`;
};

const fmtDate = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export function guideHtml(g: Guide): string {
  const path = `/guides/${g.slug}`;
  const related = g.related.map(s => bySlug.get(s)).filter((x): x is Guide => Boolean(x));
  const data = [
    { "@context": "https://schema.org", "@type": "Article", headline: g.title, description: g.description, dateModified: UPDATED, datePublished: UPDATED, mainEntityOfPage: SITE + path,
      author: { "@type": "Organization", name: "Herkness", url: SITE }, publisher: { "@type": "Organization", name: "Herkness", url: SITE } },
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: [[g.title, g.answer] as [string, string], ...g.faqs].map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Guides", item: `${SITE}/guides` }, { "@type": "ListItem", position: 2, name: g.title, item: SITE + path }] },
  ];
  return shell({
    title: `${g.seo} · Herkness`, description: g.description, path,
    head: `<link rel="alternate" type="text/markdown" href="${path}.md">${data.map(ld).join("")}`,
    body: `<div class="crumb"><a href="/guides">Guides</a></div>
<h1>${e(g.title)}</h1>
<p class="lead">${e(g.description)}</p>
<div class="answer"><b>Short answer</b><p>${inline(g.answer)}</p></div>
<article>${mdToHtml(g.body)}</article>
<div class="faq"><h2>Questions</h2>${g.faqs.map(([q, a]) => `<details><summary>${e(q)}</summary><p>${inline(a)}</p></details>`).join("")}</div>
${cta(g.agent)}
<div class="more"><h2>Related guides</h2><ul class="list">${related.map(r => `<li><a href="/guides/${r.slug}"><b>${e(r.title)}</b><span>${e(r.description)}</span></a></li>`).join("")}</ul></div>
<p class="updated">Updated ${fmtDate(UPDATED)} · <a href="${path}.md">Plain text for AI agents</a></p>`,
  });
}

export function guidesIndexHtml(): string {
  const data = { "@context": "https://schema.org", "@type": "CollectionPage", name: "Herkness guides", url: `${SITE}/guides`,
    hasPart: GUIDES.map(g => ({ "@type": "Article", headline: g.title, url: `${SITE}/guides/${g.slug}` })) };
  return shell({
    title: "Guides: publish and share what you build with AI · Herkness",
    description: "Short, practical guides to publishing what you build with Claude, ChatGPT, Codex, Claude Code and other agents: live links, your own domain, private sharing and client work.",
    path: "/guides",
    head: `<link rel="alternate" type="text/markdown" href="/guides.md">${ld(data)}`,
    body: `<h1>Guides</h1>
<p class="lead">How to publish what you build with Claude, ChatGPT and coding agents, put it on your own domain and share it with the right people.</p>
${GROUPS.map(([k, label]) => `<div class="group"><h2>${label}</h2><ul class="list">${GUIDES.filter(g => g.group === k).map(g => `<li><a href="/guides/${g.slug}"><b>${e(g.title)}</b><span>${e(g.description)}</span></a></li>`).join("")}</ul></div>`).join("\n")}
${cta()}`,
  });
}

// ---------- Plain text for agents ----------

export function guideMarkdown(g: Guide): string {
  return `# ${g.title}

${g.description}

**Short answer:** ${g.answer}

${g.body}

## Questions

${g.faqs.map(([q, a]) => `### ${q}\n${a}`).join("\n\n")}

## Related

${g.related.map(s => bySlug.get(s)).filter((x): x is Guide => Boolean(x)).map(r => `- [${r.title}](${SITE}/guides/${r.slug}.md)`).join("\n")}

Setup guide: ${SITE}/start.md · Human version of this page: ${SITE}/guides/${g.slug}
`;
}

export function guidesMarkdown(): string {
  return `# Herkness guides

${GROUPS.map(([k, label]) => `## ${label}\n\n${GUIDES.filter(g => g.group === k).map(g => `- [${g.title}](${SITE}/guides/${g.slug}.md): ${g.description}`).join("\n")}`).join("\n\n")}

Setup guide: ${SITE}/start.md
`;
}

// ---------- Crawlers ----------

/** Pages search engines may index on herkness.com; everything else on the control host is noindex. */
export const INDEXABLE = new Set(["/", "/start", "/start.md", "/guides", "/guides.md", "/terms", "/privacy", "/llms.txt", "/favicon.ico", "/favicon.svg", "/apple-touch-icon.png", "/icon-192.png", "/og.jpg", ...GUIDES.flatMap(g => [`/guides/${g.slug}`, `/guides/${g.slug}.md`])]);

export function sitemapXml(): string {
  const urls = ["/", "/start", "/guides", ...GUIDES.map(g => `/guides/${g.slug}`), "/terms", "/privacy"];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `<url><loc>${SITE}${u}</loc><lastmod>${UPDATED}</lastmod></url>`).join("\n")}
</urlset>
`;
}

export const ROBOTS_CONTROL = `User-agent: *
Allow: /
Disallow: /s
Disallow: /l/
Disallow: /claim
Disallow: /login
Disallow: /oauth
Disallow: /upload
Disallow: /api/
Disallow: /publish
Disallow: /mcp

Sitemap: ${SITE}/sitemap.xml
`;
