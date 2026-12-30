import { BEST_BY, EXTRAS, type BestBy, type Feature } from "@/homes/types";
import { cx } from "@/lib/text";
import type { HomeView } from "@/server/homes";
import { dollars } from "./say";

export type Counts = { bestBy: BestBy[]; maxRent: number };

export const SCORE_NAMES: Record<BestBy, string> = { rent: "rent", close: "distance", space: "size", extras: "extras" };
const SHORT: Partial<Record<Feature, string>> = { laundry: "laundry", parking: "parking", ac: "ac" };
const points = (n: number) => Math.round(n * 100);

function fact(h: HomeView, by: BestBy, maxRent: number): string {
  if (by === "rent") return h.price < maxRent ? `${dollars(maxRent - h.price)} under max` : h.price > maxRent ? "over max" : "right at max";
  if (by === "close") return `${h.km.toFixed(1)} km away`;
  if (by === "space") return h.sqft && h.sqft > 0 ? `${h.sqft.toLocaleString("en-US")} sq ft` : "size not given";
  return EXTRAS.filter(f => h.features.includes(f)).map(f => SHORT[f]).join(", ") || "none listed";
}

// A little house, filled as high as the home's score out of 100.
export function ScoreHouse({ home: h }: { home: HomeView }) {
  return (
    <span className="hm-house" role="img" aria-label={`scores ${points(h.score)} out of 100`} title="score out of 100" style={{ "--n": `${points(h.score)}%` } as React.CSSProperties}>
      {points(h.score)}
    </span>
  );
}

// Where the score comes from: the same four facts in the same order on every
// home, with a bar for how well it does. Ones that don't count have no bar.
export function Scores({ home: h, counts }: { home: HomeView; counts: Counts }) {
  return (
    <ul className="hm-scores">
      {BEST_BY.map(by => {
        const on = counts.bestBy.includes(by);
        return (
          <li key={by} className={cx(on && h.on[by] >= 0.6 && "good")}>
            <span className="hm-by">{SCORE_NAMES[by]}</span>
            {on ? <meter className="hm-meter" min={0} max={100} value={points(h.on[by])} aria-label={`${SCORE_NAMES[by]} score`} /> : <span className="hint">not counted</span>}
            <span>{fact(h, by, counts.maxRent)}</span>
          </li>
        );
      })}
    </ul>
  );
}
