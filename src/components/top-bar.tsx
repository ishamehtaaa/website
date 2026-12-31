import type { ReactNode } from "react";
import { FriendLinkButton } from "./friend-link";
import { MenuButton } from "./side-nav-drawer";

// Every page's top line: ☰, the page's title (after its parent, if it has
// one: "utils / speed"), then the page's own actions on the right,
// and the friend link for me (`friends={false}` where friends can't come in).
export function TopBar({
  title,
  parent,
  friends = true,
  children,
}: {
  title?: string;
  parent?: { href: string; label: string };
  // Editors can share the readable parent instead of their own URL.
  friends?: boolean | "parent";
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
      <div className="topbar-end">
        {children}
        {friends && <FriendLinkButton path={friends === "parent" ? parent?.href : undefined} />}
      </div>
    </header>
  );
}
