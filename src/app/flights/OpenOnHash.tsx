"use client";
import { useEffect } from "react";

// Calendar days link to #w-<date>; open that trip's card when they're clicked
// (a closed <details> doesn't open itself on navigation), and the section
// it's folded into, if it is.
// `trips` is every trip's id: once one's been added or moved, look again.
export function OpenOnHash({ trips }: { trips: string }) {
  useEffect(() => {
    const open = () => {
      const el = location.hash && document.getElementById(location.hash.slice(1));
      if (!(el instanceof HTMLDetailsElement)) return;
      for (let d: Element | null | undefined = el; d; d = d.parentElement?.closest("details")) (d as HTMLDetailsElement).open = true;
      el.scrollIntoView({ block: "start", behavior: "smooth" });
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [trips]);
  return null;
}
