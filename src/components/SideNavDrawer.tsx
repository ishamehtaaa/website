"use client";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { readTheme, reapplyTheme, setTheme, subscribeTheme, THEMES } from "@/lib/theme";
import type { Viewer } from "@/server/auth";
import { flash } from "./Flash";

// key doubles as the label
export type NavLink = { key: string; path: string; href: string };

const ID = "sidenav";

// The site menu: a panel that slides in from the left (a native <dialog>, so
// Escape, focus and the backdrop come for free). A press on the backdrop is a
// press on the dialog itself, which closes it.
export function SideNavDrawer({ main, more, who, sub }: { main: NavLink[]; more: NavLink[]; who: Viewer; sub: string | null }) {
  const pathname = usePathname();
  const current = (l: NavLink) =>
    sub ? sub === l.key : l.path === "/" ? pathname === "/" : pathname === l.path || pathname.startsWith(`${l.path}/`);

  const list = (links: NavLink[]) => (
    <ul>
      {links.map(l => (
        <li key={l.key}>
          <a href={l.href} aria-current={current(l) ? "page" : undefined}>
            {l.key}
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <dialog
      id={ID}
      className="sidenav"
      aria-label="site menu"
      onClick={e => e.target === e.currentTarget && e.currentTarget.close()}
    >
      <nav className="sidenav-panel">
        <span className="sidenav-name">isha&apos;s house</span>
        {list(main)}
        {more.length > 0 && (
          <>
            <span className="sidenav-label">{who === "owner" ? "private" : "for friends"}</span>
            {list(more)}
          </>
        )}
        <div className="sidenav-foot">
          <ThemePicker />
          {who === "friend" && <span>you&apos;re in as a friend</span>}
          {who === "owner" ? (
            <button type="button" className="textlink" onClick={logout}>
              log out
            </button>
          ) : (
            <LoginLink className="textlink" />
          )}
        </div>
      </nav>
    </dialog>
  );
}

// auto / light / dark. The server can't see the cookie's choice, so it (and
// hydration) render "auto"; the menu is closed then, so nothing flickers.
function ThemePicker() {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "auto");
  useLayoutEffect(reapplyTheme, []);
  return (
    <div className="tabs sidenav-theme" role="group" aria-label="theme">
      {THEMES.map(t => (
        <button
          key={t}
          type="button"
          className={t === theme ? "tab active" : "tab"}
          aria-pressed={t === theme}
          onClick={() => setTheme(t)}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

// "log in", coming back to this page afterwards
export function LoginLink({ className }: { className: string }) {
  const here = usePathname() || "/";
  return (
    <a className={className} href={`/login?next=${encodeURIComponent(here)}`}>
      log in
    </a>
  );
}

// Reloading shows the page as a visitor sees it (or the log-in form or a 404,
// for pages visitors can't see).
export async function logout() {
  try {
    await api("/api/session", { method: "DELETE" });
    window.location.reload();
  } catch {
    flash("couldn't log out, try again");
  }
}

// The ☰ button that opens the menu.
export function MenuButton() {
  return (
    <button
      type="button"
      className="menu-btn"
      aria-label="menu"
      aria-haspopup="dialog"
      aria-controls={ID}
      onClick={() => (document.getElementById(ID) as HTMLDialogElement | null)?.showModal()}
    >
      <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
        <path d="M2 4.5h14M2 9h14M2 13.5h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </button>
  );
}
