"use client";
import { createContext, useContext, type ReactNode } from "react";
import { flash } from "./flash";
import { copyText } from "./share-link";

// The friend link's path, set in the root layout: null for everyone but me.
const LinkContext = createContext<string | null>(null);
export function FriendLinkProvider({ link, children }: { link: string | null; children: ReactNode }) {
  return <LinkContext value={link}>{children}</LinkContext>;
}

// Hands out the friend link to this page: the share sheet on a phone or
// tablet, copied anywhere else.
export function FriendLinkButton({ path }: { path?: string }) {
  const link = useContext(LinkContext);
  if (!link) return null;

  async function share() {
    const { origin, pathname } = window.location;
    const url = `${origin}${link}?next=${encodeURIComponent(path ?? pathname)}`;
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
