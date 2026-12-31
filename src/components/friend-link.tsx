"use client";
import { createContext, useContext, type ReactNode } from "react";
import { flash } from "./flash";
import { copyText } from "./share-link";

// The friend link's path, set in the root layout: null for everyone but me.
const LinkContext = createContext<string | null>(null);
export function FriendLinkProvider({ link, children }: { link: string | null; children: ReactNode }) {
  return <LinkContext value={link}>{children}</LinkContext>;
}

// Hands out a link to a path on this site: the share sheet on a phone or
// tablet, copied anywhere else. Mine is the friend link, so it lets them in.
// Anyone else's is the plain address.
export function useShare() {
  const link = useContext(LinkContext);
  return async (path: string) => {
    const url = window.location.origin + (link ? `${link}?next=${encodeURIComponent(path)}` : path);
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        return await navigator.share({ url });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return; // closed the sheet
      }
    }
    const what = link ? "friend link" : "link";
    flash((await copyText(url)) ? `${what} copied` : `couldn't copy the ${what}`);
  };
}

// The friend link to this page as it is now (its search and filters too), for
// me to hand out.
export function FriendLinkButton({ path }: { path?: string }) {
  const share = useShare();
  if (!useContext(LinkContext)) return null;

  return (
    <button type="button" className="btn" onClick={() => share(path ?? window.location.pathname + window.location.search)} title="share this page with a friend">
      friend link
    </button>
  );
}
