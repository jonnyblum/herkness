// /terms and /privacy: plain, general terms for Herkness (Partner Client, LLC).

import { escapeHtml as e } from "./auth.ts";
import { themed, THEME_BOOT, SITE_LIGHT, SITE_DARK } from "./theme.ts";

const COMPANY = "Partner Client, LLC";
const ENTITY = `${COMPANY}, a Delaware limited liability company doing business as “Herkness”`;
const ADDRESS = ["Partner Client, LLC", "651 N Broad Street, Suite 201", "Middletown, DE 19709"];
const EMAIL = "jonny@hey.com";
const EFFECTIVE = "December 17, 2026";

const face = (family: string, id: string, file: string) =>
  `@font-face{font-family:"${family}";font-style:normal;font-weight:100 900;font-display:swap;src:url(/static/fonts/${id}/${file}) format("woff2")}`;

const CSS = `
${face("Geist", "geist", "geist-latin-wght-normal.woff2")}
${themed(SITE_LIGHT, SITE_DARK)}
*{box-sizing:border-box}html{-webkit-font-smoothing:antialiased}
body{margin:0;background:var(--page);color:var(--ink);font:15.5px/1.65 Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
nav{max-width:760px;margin:0 auto;padding:0 20px;height:60px;display:flex;align-items:center;justify-content:space-between}
nav a{color:var(--ink2);font-size:13px}nav .links{display:flex;gap:20px}
.logo{font-weight:700;font-size:20px;letter-spacing:-.055em;line-height:1;color:var(--ink)}.logo span{color:var(--logo-dot);margin-left:.04em}.logo:hover{text-decoration:none}
main{max-width:760px;margin:0 auto;padding:28px 20px 72px}
h1{font-size:clamp(30px,5vw,40px);font-weight:600;letter-spacing:-.04em;line-height:1.1;margin:0}
.meta{color:var(--muted);font-size:13.5px;margin:10px 0 0}
.intro{margin:28px 0 0;color:var(--ink2)}
h2{font-size:17px;font-weight:600;letter-spacing:-.015em;margin:36px 0 0}
p,li{color:var(--ink2)}p{margin:10px 0 0}ul{margin:10px 0 0;padding-left:20px}li{margin:4px 0}
address{font-style:normal;margin:10px 0 0;color:var(--ink2)}
footer{max-width:760px;margin:0 auto;padding:24px 20px 40px;border-top:1px solid var(--line);display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;font-size:13px;color:var(--muted)}
footer a{color:var(--muted)}
`;

function shell(path: string, title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${e(title)} · Herkness</title>
<link rel="canonical" href="https://herkness.com${path}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23ffffff'/%3E%3Ccircle cx='16' cy='16' r='7' fill='%234a87ec'/%3E%3C/svg%3E">
<style>${CSS}</style>${THEME_BOOT}</head><body>
<nav><a class="logo" href="/">Herkness<span>.</span></a><div class="links"><a href="/start">Get started</a><a href="/login">Sign in</a></div></nav>
<main>${body}
<h2>Contact</h2>
<p>Questions about this page: <a href="mailto:${EMAIL}">${EMAIL}</a></p>
<address>${ADDRESS.map(e).join("<br>")}</address>
</main>
<footer><span>© ${new Date().getFullYear()} ${e(COMPANY)}</span><span>${legalLinks()}</span></footer>
</body></html>`;
}

/** The two links every footer carries. */
export function legalLinks(): string {
  return `<a href="/terms">Terms of Service</a> · <a href="/privacy">Privacy Policy</a>`;
}

export function termsHtml(): string {
  return shell("/terms", "Terms of Service", `<h1>Terms of Service</h1>
<p class="meta">Effective ${EFFECTIVE}</p>
<p class="intro">These terms are an agreement between you and ${e(ENTITY)} (“Herkness”, “we”, “us”). They cover herkness.com, its subdomains, the Herkness connector and any custom domain we serve for you (together, the “Service”). By using the Service you agree to them. If you use it for an organization, you agree on its behalf.</p>

<h2>1. What Herkness does</h2>
<p>Herkness takes things you build with AI tools, such as Claude artifacts, and hosts them at a link, with sign-in, access controls and optional custom domains.</p>

<h2>2. Accounts and unclaimed publishes</h2>
<p>You can publish without an account. What you publish that way lives in an unclaimed space: pages published directly (for example by an agent or a file drop) stop working after 7 days, and spaces created by connecting an AI assistant pause after 30 days, unless you claim the space with your email. We may delete unclaimed content after that. Keep your sign-in links and claim links private: anyone who has them can act as you.</p>

<h2>3. Your content</h2>
<p>You keep all rights to what you publish. You give us a limited license to store, copy, render, check and serve it, only as needed to run the Service for you and the people you share it with. You confirm you have the rights to publish it and that it complies with these terms and the law. You decide who can open each link; a link set to “anyone with the link” can be opened by anyone who has it.</p>

<h2>4. Acceptable use</h2>
<p>Don't use the Service to:</p>
<ul>
<li>break the law, or infringe anyone's intellectual property or privacy;</li>
<li>phish, collect passwords or payment details under false pretenses, or impersonate a person or organization;</li>
<li>distribute malware, or attack, probe or overload the Service or anyone else;</li>
<li>host spam, harassment, or sexual content involving minors;</li>
<li>get around limits, access controls or rate limits.</li>
</ul>
<p>We may remove content or suspend access that breaks these rules, with or without notice. Report abuse to <a href="mailto:${EMAIL}">${EMAIL}</a>.</p>

<h2>5. Third-party services</h2>
<p>The Service works with tools from other companies, such as Claude by Anthropic. Herkness is independent and isn't affiliated with or endorsed by them. Your use of their tools is governed by their own terms.</p>

<h2>6. Fees</h2>
<p>The Service is currently free. If we introduce paid plans, we'll show prices before you're charged, and you can choose not to upgrade.</p>

<h2>7. Changes and availability</h2>
<p>We're improving the Service all the time, so features may change or be removed. We aim to keep it available but don't promise it will be uninterrupted or error-free. Keep your own copies of anything important.</p>

<h2>8. Ending use</h2>
<p>You can stop using the Service at any time and ask us to delete your account and content. We may suspend or end access if you break these terms or if we have to for legal reasons.</p>

<h2>9. Disclaimers</h2>
<p>The Service is provided “as is” and “as available”, without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose and non-infringement, to the fullest extent the law allows.</p>

<h2>10. Limitation of liability</h2>
<p>To the fullest extent the law allows, Herkness won't be liable for indirect, incidental, special, consequential or punitive damages, or for lost profits, data or goodwill. Our total liability for any claim about the Service is limited to the greater of the amount you paid us in the 12 months before the claim or US$100.</p>

<h2>11. Indemnity</h2>
<p>You'll defend and indemnify Herkness against claims arising from your content or your breach of these terms.</p>

<h2>12. Governing law</h2>
<p>These terms are governed by the laws of the State of Delaware, without regard to its conflict-of-law rules. Disputes will be heard in the state or federal courts located in Delaware.</p>

<h2>13. Changes to these terms</h2>
<p>We may update these terms. When we make material changes, we'll update the date above and, where reasonable, let you know. Continuing to use the Service means you accept the updated terms.</p>`);
}

export function privacyHtml(): string {
  return shell("/privacy", "Privacy Policy", `<h1>Privacy Policy</h1>
<p class="meta">Effective ${EFFECTIVE}</p>
<p class="intro">This policy explains how ${e(ENTITY)} (“Herkness”, “we”, “us”) handles information when you use herkness.com, its subdomains, the Herkness connector and custom domains we serve (the “Service”).</p>

<h2>What we collect</h2>
<ul>
<li><b>Account details:</b> your email address, if you sign in or claim a space.</li>
<li><b>What you publish:</b> the files you or your AI assistant send us, with titles, settings, who it's shared with, and the check results and screenshots we make when publishing.</li>
<li><b>Connector requests:</b> when you use Herkness through an AI assistant, the information the assistant sends to our tools.</li>
<li><b>Usage and device data:</b> IP address, browser type, pages requested and timestamps, kept in server logs for security and reliability.</li>
<li><b>Cookies:</b> one cookie that keeps you signed in. We don't use advertising or cross-site tracking cookies.</li>
</ul>

<h2>How we use it</h2>
<ul>
<li>to host and serve what you publish, and enforce who can open it;</li>
<li>to sign you in and send sign-in emails;</li>
<li>to check that published pages render correctly;</li>
<li>to prevent abuse, keep the Service secure, and fix problems;</li>
<li>to contact you about your account or changes to the Service.</li>
</ul>
<p>We don't sell your personal information, and we don't use what you publish to train AI models.</p>

<h2>Who can see what you publish</h2>
<p>You choose who can open each link. Anything set to “anyone with the link” can be opened, and link previews shown, by anyone who has the link.</p>

<h2>Who we share it with</h2>
<p>Service providers that help us run Herkness, under contracts that limit their use of it: hosting (Railway) and email delivery. We may also share information if the law requires it, to protect people or the Service, or as part of a merger or sale of the business.</p>

<h2>How long we keep it</h2>
<p>We keep your account and content while your account is active, and delete them when you ask. Unclaimed pages stop working after 7 days, and unclaimed spaces created through an AI assistant pause after 30 days; either may be deleted after that. Server logs are kept for a limited time.</p>

<h2>Security</h2>
<p>We use encryption in transit, sign-in links that work once, and pages that run sealed off from each other. No service is perfectly secure, so please don't publish anything you couldn't afford to have exposed.</p>

<h2>Your choices and rights</h2>
<p>You can ask to access, correct, export or delete your information by emailing <a href="mailto:${EMAIL}">${EMAIL}</a>. Depending on where you live (for example under GDPR or California law), you may have further rights; we'll honor them as the law requires.</p>

<h2>Children</h2>
<p>The Service isn't meant for children under 13, and we don't knowingly collect their information.</p>

<h2>International use</h2>
<p>We're based in the United States, and information is processed there.</p>

<h2>Changes</h2>
<p>We may update this policy. When we make material changes, we'll update the date above and, where reasonable, let you know.</p>`);
}
