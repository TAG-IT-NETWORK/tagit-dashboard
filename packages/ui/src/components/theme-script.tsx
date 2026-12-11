/**
 * Light / dark theme (ADMIN-UX-2), part 1 of 2: a tiny script in <head> that
 * sets the theme class before the page paints, so a dark-mode user never sees
 * a white flash. Part 2 is the switch (theme-switch.tsx).
 *
 * No "use client": the root layouts (server components) render it directly.
 * The script reads only this site's own saved choice and the system setting.
 */

export const THEME_STORAGE_KEY = "tagit-theme";

export type ThemeChoice = "light" | "dark" | "system";

const SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});var d=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light";}catch(_){}})();`;

export function ThemeScript() {
  return <script id="tagit-theme" dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}
