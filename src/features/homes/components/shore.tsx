"use client";
import type { CSSProperties } from "react";
import { dollars, rentOf, rooms } from "@/features/homes/lib/say";
import type { HomeView } from "@/features/homes/server/homes";
import { cx } from "@/lib/text";
import { Slide } from "./slide";

const STEP = 250; // dollars to a stack of houses
const TALL = 62; // px the tallest stack can be
const ROOFS = ["#e8664f", "#6688a6", "#f0a43a", "#5d9b62", "#b56aa8"];

// What there is, by rent: a little house for each home, along the water. The
// two boats are the lowest and highest rent, and what's past them fades.
export function Shore({ homes, min, max, hot, onPick, onOpen, onHover }: { homes: HomeView[]; min: number; max: number; hot: number | null; onPick: (min: number, max: number) => void; onOpen: (id: number) => void; onHover: (id: number | null) => void }) {
  const end = Math.max(8000, max + 1000); // always a bit of open water to sail to
  const stacks = new Map<number, HomeView[]>();
  for (const h of homes) {
    if (!h.price) continue;
    const at = Math.min(end - STEP, Math.floor(h.price / STEP) * STEP);
    stacks.set(at, [...(stacks.get(at) ?? []), h]);
  }
  const rise = Math.min(14, TALL / Math.max(1, ...[...stacks.values()].map(s => s.length)));
  return (
    <div className="hm-shore">
      <i className="hm-sun" aria-hidden="true" />
      <Slide
        names={["lowest rent", "highest rent"]}
        show={([low, high]) => `${dollars(low)} to ${dollars(high)}`}
        tag={dollars}
        value={[min, max]}
        max={end}
        step={STEP}
        gap={500}
        onPick={([low, high]) => onPick(low, high)}
        behind={([low, high]) => (
          // each one is in the list too, so this is only for pointing at
          <div className="hm-houses" aria-hidden="true">
            {[...stacks].flatMap(([at, here]) =>
              here.map((h, i) => (
                <button
                  key={h.id}
                  type="button"
                  tabIndex={-1}
                  className={cx("hm-house", (h.price < low || h.price > high) && "out", h.id === hot && "hot")}
                  style={{ "--p": (at + STEP / 2) / end, "--up": `${i * rise}px`, "--roof": ROOFS[h.id % ROOFS.length], zIndex: 50 - i } as CSSProperties}
                  title={`${rentOf(h)}, ${rooms({ ...h, sqft: null })}, ${h.hood}`}
                  onClick={() => onOpen(h.id)}
                  onPointerEnter={e => e.pointerType === "mouse" && onHover(h.id)}
                  onPointerLeave={() => onHover(null)}
                >
                  <House />
                </button>
              )),
            )}
          </div>
        )}
      >
        <Boat />
      </Slide>
    </div>
  );
}

const House = () => (
  <svg viewBox="0 0 16 16">
    <path className="wall" d="M2.5 7h11v8.5h-11Z" />
    <path className="roof" d="M.6 8 8 1.2 15.4 8Z" />
    <path className="lit" d="M6.4 10h3.2v3H6.4Z" />
  </svg>
);

const Boat = () => (
  <svg viewBox="0 0 30 30" width="30" height="30">
    <path d="M14 3v18" stroke="#8a6a44" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M15.5 4.5C21 8 23.5 12.5 24 18H15.5Z" fill="#e8664f" />
    <path d="M12.5 7.5C9 10.5 7 14 6.5 18h6Z" fill="#f4b17c" />
    <path d="M3 20.5h24c-1 4-3.5 6.5-7 6.5H9.5C6 27 4 24.5 3 20.5Z" fill="#fff" stroke="#46616f" strokeWidth="1" strokeLinejoin="round" />
  </svg>
);
