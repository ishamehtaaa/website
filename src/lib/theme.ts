import { SITE } from "@/lib/site";

// Light or dark: "auto" follows the device; "light" and "dark" pin it.
//
// A pinned choice lives in a `theme` cookie on the whole domain (so deals. and
// utils. share it) and shows as data-theme on <html>, which sets color-scheme
// (globals.css). THEME_SCRIPT applies it from the <head> before the first
// paint; the picker in the menu changes it.
export type Theme = "auto" | "light" | "dark";
export const THEMES: Theme[] = ["auto", "light", "dark"];

// the browser bar's colour, the same as --bg
export const THEME_COLOR = { light: "#fbfbf9", dark: "#0f0f0f" } as const;

const COOKIE = "theme";

// Sets data-theme and the browser bar colour. The layout renders one
// theme-color meta per scheme (by media query); a pinned theme gives both its
// colour, auto gives each its own back.
function apply(t: Theme) {
  const root = document.documentElement;
  if (t === "auto") delete root.dataset.theme;
  else root.dataset.theme = t;
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach(m => {
    m.content = THEME_COLOR[t === "auto" ? (m.media.includes("dark") ? "dark" : "light") : t];
  });
}

export function readTheme(): Theme {
  const v = document.cookie.match(/(?:^|; )theme=(light|dark)(?:;|$)/)?.[1];
  return v === "light" || v === "dark" ? v : "auto";
}

export function setTheme(t: Theme) {
  const domain = location.hostname.endsWith(SITE) ? `; domain=${SITE}` : "";
  const value = t === "auto" ? "; max-age=0" : `${t}; max-age=31536000`;
  document.cookie = `${COOKIE}=${value}; path=/; SameSite=Lax${domain}`;
  apply(t);
  listeners.forEach(l => l());
}

// React dev's Strict Mode remount resets <html>'s attributes; this puts the
// theme back (a no-op in production).
export const reapplyTheme = () => apply(readTheme());

const listeners = new Set<() => void>();
export function subscribeTheme(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

// The same as reapplyTheme, as an inline script for the <head>. The
// theme-color metas may come after it in the document, so it applies again
// once the document is parsed.
export const THEME_SCRIPT = `(function(){try{
var C=${JSON.stringify(THEME_COLOR)};
var m=document.cookie.match(/(?:^|; )${COOKIE}=(light|dark)(?:;|$)/),t=m?m[1]:"auto";
function a(){if(t!=="auto")document.documentElement.dataset.theme=t;
document.querySelectorAll('meta[name="theme-color"]').forEach(function(e){e.content=C[t==="auto"?(e.media.indexOf("dark")>=0?"dark":"light"):t]})}
a();document.addEventListener("DOMContentLoaded",a);
}catch(e){}})()`;
