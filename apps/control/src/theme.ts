// Light and dark. Every page follows the device's setting unless the person picked one in
// Settings → Appearance (a cookie, read before first paint so there's no flash).
// Pages define their colours as CSS variables; `themed(light, dark)` emits both sets.

export const THEME_COOKIE = "hk_theme";
export type ThemeChoice = "system" | "light" | "dark";

/** Both palettes, plus the rules that pick one: the manual choice wins over the device setting. */
export function themed(light: string, dark: string): string {
  return `:root{color-scheme:light dark;${light}}
html[data-theme=light]{color-scheme:light}
html[data-theme=dark]{color-scheme:dark;${dark}}
@media (prefers-color-scheme:dark){html:not([data-theme=light]){${dark}}}`;
}

/** First thing in <head>: apply a saved choice before anything paints. */
export const THEME_BOOT = `<script>try{var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark)/);if(m)document.documentElement.setAttribute("data-theme",m[1])}catch(e){}</script>`;

export function themeChoice(cookieHeader: string | undefined): ThemeChoice {
  const m = (cookieHeader ?? "").match(new RegExp(`(?:^|; )${THEME_COOKIE}=(light|dark)`));
  return (m?.[1] as ThemeChoice) ?? "system";
}

export function themeCookie(choice: ThemeChoice): string {
  return choice === "system"
    ? `${THEME_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; Secure`
    : `${THEME_COOKIE}=${choice}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`;
}

/** The palette the guide, legal and app pages share. */
export const SITE_LIGHT = "--ink:#0b0b0c;--ink2:#3a3a3f;--muted:#86868b;--faint:#a1a1a8;--line:#e8e8ed;--line2:#d9d9de;--line3:#b9b9c0;--silver:#f3f3f5;--page:#fafafa;--surface:#fff;--on-ink:#fff;--ink-hover:#2a2a2e;--accent:#3b5bfd;--link:#2f56e8;--logo-dot:#4a87ec;--drop-on:#f4f6ff;--hover:rgba(0,0,0,.04)";
export const SITE_DARK = "--ink:#ededf0;--ink2:#b9b9c0;--muted:#8d8d95;--faint:#6f6f77;--line:#27272c;--line2:#36363c;--line3:#4c4c54;--silver:#1e1e22;--page:#0d0d0f;--surface:#161619;--on-ink:#0d0d0f;--ink-hover:#d4d4d9;--accent:#6f8cff;--link:#7c98ff;--logo-dot:#5b94f0;--drop-on:#1a2240;--hover:rgba(255,255,255,.07)";
