"use client";
import { useEffect } from "react";

// Who turns up when you point at an everyday button (see .btn in
// globals.css). Picked from the button's label, so the same button always
// gets the same one. Surfboards (.primary, .good) don't get one.
const KINDS = ["crab", "fish", "turtle", "octopus", "whale", "gull"];
const QUIET = ".btn:not(.primary, .good, [data-critter])";

function pick(label: string) {
  let h = 0;
  for (const c of label) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return KINDS[h % KINDS.length];
}

export function Critters() {
  useEffect(() => {
    // tag the buttons in what's on the page now, then in whatever gets added
    const tag = (root: Element) => {
      const found = [...root.querySelectorAll<HTMLElement>(QUIET)];
      if (root.matches(QUIET)) found.push(root as HTMLElement);
      for (const b of found) b.dataset.critter = pick((b.textContent || b.getAttribute("aria-label") || "").trim());
    };
    tag(document.body);
    const seen = new MutationObserver(changes => {
      for (const c of changes) for (const n of c.addedNodes) if (n instanceof Element) tag(n);
    });
    seen.observe(document.body, { childList: true, subtree: true });
    return () => seen.disconnect();
  }, []);
  return null;
}
