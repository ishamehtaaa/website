import type { ReactNode } from "react";
import { MenuButton } from "./SideNavDrawer";

// Every page's top line: ☰, the page's title (after its parent, if it has
// one: "utils / speed"), then the page's own actions on the right.
export function TopBar({
  title,
  parent,
  children,
}: {
  title?: string;
  parent?: { href: string; label: string };
  children?: ReactNode;
}) {
  return (
    <header className="topbar">
      <MenuButton />
      {title && (
        <h1 className="title">
          {parent && (
            <>
              <a href={parent.href} className="crumb">
                {parent.label}
              </a>{" "}
              /{" "}
            </>
          )}
          {title}
        </h1>
      )}
      {children && <div className="topbar-end">{children}</div>}
    </header>
  );
}
