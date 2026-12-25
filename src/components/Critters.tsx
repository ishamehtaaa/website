"use client";
import { useEffect } from "react";

// The sea under the buttons (see .btn in globals.css), set up from here:
//   data-wave     which of the four waves an everyday button gets, dealt out
//                 in turn so neighbours differ
//   data-critter  who turns up on it, picked from its label so the same
//                 button always gets the same one
//   data-afloat   it's on screen. Phones have no hover, so there the waves
//                 roll in on their own, but only where you can see them
//   data-splash   just tapped: a wave breaks right away
// Surfboards (.primary, .good) only get the last two.
const KINDS = ["crab", "fish", "turtle", "octopus", "whale", "gull"];
const WAVES = 4;
const SPLASH_MS = 1500;

function pick(label: string) {
  let h = 0;
  for (const c of label) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return KINDS[h % KINDS.length];
}

export function Critters() {
  useEffect(() => {
    let dealt = 0;
    const onScreen = new IntersectionObserver(entries => {
      for (const e of entries) e.target.toggleAttribute("data-afloat", e.isIntersecting);
    });
    // set up the buttons in what's on the page now, then in whatever gets added
    const known = new WeakSet<Element>();
    const tag = (root: Element) => {
      const found = [...root.querySelectorAll<HTMLElement>(".btn")];
      if (root.matches(".btn")) found.push(root as HTMLElement);
      for (const b of found) {
        if (known.has(b)) continue;
        known.add(b);
        onScreen.observe(b);
        if (b.matches(".primary, .good")) continue;
        b.dataset.wave = String((dealt++ % WAVES) + 1);
        b.dataset.critter = pick((b.textContent || b.getAttribute("aria-label") || "").trim());
      }
    };
    tag(document.body);
    const seen = new MutationObserver(changes => {
      for (const c of changes) for (const n of c.addedNodes) if (n instanceof Element) tag(n);
    });
    seen.observe(document.body, { childList: true, subtree: true });

    const timers = new Map<Element, number>();
    const splash = (e: PointerEvent) => {
      const b = (e.target as Element | null)?.closest?.(".btn:not(:disabled)");
      if (!b) return;
      clearTimeout(timers.get(b));
      b.setAttribute("data-splash", "");
      timers.set(
        b,
        window.setTimeout(() => {
          b.removeAttribute("data-splash");
          timers.delete(b);
        }, SPLASH_MS),
      );
    };
    document.addEventListener("pointerdown", splash);
    return () => {
      seen.disconnect();
      onScreen.disconnect();
      document.removeEventListener("pointerdown", splash);
      timers.forEach(clearTimeout);
    };
  }, []);
  return null;
}
