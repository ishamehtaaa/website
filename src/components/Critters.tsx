"use client";
import { useEffect } from "react";

// The sea under the buttons (see .btn in globals.css), set up from here:
//   data-wave     which of the four waves an everyday button gets, dealt out
//                 in turn so neighbours differ
//   data-critter  who turns up on it, picked from its label so the same
//                 button always gets the same one
//   data-splash   a wave breaks on it: "tap" right after a tap, "tide" on
//                 phones, which have no hover, where it comes in by itself
// Main buttons (.primary, .good) only get the last one.
const KINDS = ["crab", "fish", "turtle", "octopus", "whale", "gull"];
const WAVES = 4;
const LASTS = { tap: 1500, tide: 3000 }; // how long each wave takes, the same as --roll
const BETWEEN = 4200; // from one tide to the next

function pick(label: string) {
  let h = 0;
  for (const c of label) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return KINDS[h % KINDS.length];
}

export function Critters() {
  useEffect(() => {
    // set up the buttons on the page now, then any that turn up later
    let dealt = 0;
    const setUp = (root: Element) => {
      for (const b of root.parentElement!.querySelectorAll<HTMLElement>(".btn:not(.primary, .good, [data-wave])")) {
        b.dataset.wave = String((dealt++ % WAVES) + 1);
        b.dataset.critter = pick((b.textContent || b.getAttribute("aria-label") || "").trim());
      }
    };
    setUp(document.body);
    const added = new MutationObserver(changes => {
      for (const c of changes) for (const n of c.addedNodes) if (n instanceof Element && n.isConnected) setUp(n);
    });
    added.observe(document.body, { childList: true, subtree: true });

    const timers = new Map<Element, number>();
    function splash(b: Element, kind: keyof typeof LASTS) {
      clearTimeout(timers.get(b));
      b.setAttribute("data-splash", kind);
      const done = () => {
        b.removeAttribute("data-splash");
        timers.delete(b);
      };
      timers.set(b, window.setTimeout(done, LASTS[kind]));
    }

    const tap = (e: PointerEvent) => {
      const b = (e.target as Element | null)?.closest?.(".btn:not(:disabled)");
      if (b) splash(b, "tap");
    };
    document.addEventListener("pointerdown", tap);

    // The tide: one button on screen after another, down the page and round
    // again. One at a time keeps a page of buttons from draining the battery.
    let turn = 0;
    const tide = () => {
      if (document.hidden) return;
      const here = [...document.querySelectorAll(".btn:not(:disabled, .armed)")].filter(b => {
        const { top, bottom, width } = b.getBoundingClientRect();
        return width > 0 && top >= 0 && bottom <= window.innerHeight;
      });
      const next = here[turn++ % here.length];
      if (next && !timers.has(next)) splash(next, "tide");
    };
    const onPhone = window.matchMedia("(hover: none) and (prefers-reduced-motion: no-preference)").matches;
    if (onPhone) tide();
    const tides = onPhone ? window.setInterval(tide, BETWEEN) : undefined;

    return () => {
      added.disconnect();
      clearInterval(tides);
      document.removeEventListener("pointerdown", tap);
      timers.forEach(clearTimeout);
    };
  }, []);
  return null;
}
