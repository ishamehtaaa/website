"use client";
import { createContext, useContext, type ReactNode } from "react";
import { flash } from "./Flash";
import { copyText } from "./ShareLink";

// The friend link's path, set in the root layout: null for everyone but me.
const LinkContext = createContext<string | null>(null);
export function FriendLinkProvider({ link, children }: { link: string | null; children: ReactNode }) {
  return <LinkContext value={link}>{children}</LinkContext>;
}

// Friends can't open the pages for changing things, so from one of those the
// link goes to the page it belongs to.
const forFriends = (path: string) => (path === "/login" ? "/" : path.replace(/\/(settings|edit|new|paste|ingredients)$/, "") || "/");

// Hands out the friend link to this page: the share sheet on a phone or
// tablet, copied anywhere else.
export function FriendLinkButton() {
  const link = useContext(LinkContext);
  if (!link) return null;

  async function share() {
    const { origin, pathname } = window.location;
    const url = `${origin}${link}?next=${encodeURIComponent(forFriends(pathname))}`;
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        return await navigator.share({ url });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return; // closed the sheet
      }
    }
    flash((await copyText(url)) ? "friend link copied" : "couldn't copy the friend link");
  }

  return (
    <button type="button" className="btn" onClick={share} title="share this page with a friend">
      friend link
    </button>
  );
}
