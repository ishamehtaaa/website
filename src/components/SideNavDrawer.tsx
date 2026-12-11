"use client";
import { usePathname } from "next/navigation";
import type { Viewer } from "@/server/auth";

export type NavLink = { key: string; label: string; path: string; href: string };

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
            {l.label}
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
        {who === "friend" && <span className="sidenav-foot">you&apos;re in as a friend</span>}
      </nav>
    </dialog>
  );
}

// The ☰ button that opens the menu. Sits where each page's nav used to.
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
