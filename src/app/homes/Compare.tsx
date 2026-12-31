import { BEST_BY, EXTRAS, type BestBy, type Feature } from "@/homes/types";
import { cx } from "@/lib/text";
import type { HomeView } from "@/server/homes";
import { dollars } from "./say";

// what earns each tick, for the line over the best picks
export const TICK_FOR: Record<BestBy, string> = {
  rent: "rent well under the usual",
  close: "being closer than most",
  space: "being bigger than most",
  extras: "having two of laundry, parking and ac",
};
const SHORT: Partial<Record<Feature, string>> = { laundry: "laundry", parking: "parking", ac: "ac" };

function fact(h: HomeView, by: BestBy): string {
  const better = h.ticks.includes(by);
  if (by === "rent") {
    if (h.usual === null) return h.beds === null ? "bedrooms not given, so no usual rent" : `too few ${h.beds} beds to say what's usual`;
    const off = h.price - h.usual;
    if (Math.abs(off) < h.usual * 0.1) return `about the usual rent for ${h.beds} beds`;
    return `${dollars(Math.abs(off))} ${off < 0 ? "under" : "over"} the usual for ${h.beds} beds`;
  }
  if (by === "close") return `${h.km.toFixed(1)} km away${better ? ", closer than most" : ""}`;
  if (by === "space") return h.sqft && h.sqft > 0 ? `${h.sqft.toLocaleString("en-US")} sq ft${better ? ", bigger than most" : ""}` : "size not given";
  return EXTRAS.filter(f => h.features.includes(f)).map(f => SHORT[f]).join(", ") || "no laundry, parking or ac listed";
}

// How a home does next to the others: the same four lines in the same order
// every time, with a tick on the ones where it beats most of them.
export function Compare({ home: h }: { home: HomeView }) {
  return (
    <ul className="hm-compare">
      {BEST_BY.map(by => (
        <li key={by} className={cx(h.ticks.includes(by) && "good")}>
          {fact(h, by)}
        </li>
      ))}
    </ul>
  );
}
