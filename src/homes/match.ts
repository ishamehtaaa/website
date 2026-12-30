import { kmBetween } from "./places.ts";
import { FEATURE_NAMES, type BestBy, type Feature, type Found, type HomeSettings } from "./types.ts";

// Is this listing what I asked for, going by what it says? Something it
// doesn't say never counts against it, except a must-have.
export function fits(l: Omit<Found, "source" | "sourceId" | "url" | "photos" | "complete">, s: HomeSettings): boolean {
  if (l.price === null || l.price < s.minRent || l.price > s.maxRent) return false;
  if (l.beds !== null && l.beds < s.minBeds) return false;
  if (l.baths !== null && l.baths < s.minBaths) return false;
  if (kmBetween(l, s) > s.radiusKm) return false;
  if (s.moveIn && l.availableOn && l.availableOn > s.moveIn) return false;
  if (s.avoid.some(f => l.features.includes(f))) return false;
  const words = `${l.title} ${l.body}`.toLowerCase();
  return !s.hideWords.some(w => words.includes(w.toLowerCase()));
}

export const hasMusts = (l: Pick<Found, "features">, s: HomeSettings) => s.must.every(f => l.features.includes(f));

type Place = { price: number | null; beds: number | null; lat: number; lon: number };

// The same home posted twice (or on two sites): same rent and beds, a couple
// of blocks apart at most (sites blur the address). The first in the list
// leads its group.
export function groupSame<T extends Place>(list: T[]): T[][] {
  const groups: T[][] = [];
  for (const l of list) {
    const same = groups.find(([g]) => g.price === l.price && g.beds === l.beds && kmBetween(g, l) < 0.2);
    if (same) same.push(l);
    else groups.push([l]);
  }
  return groups;
}

const share = (n: number) => Math.min(1, Math.max(0, n));
const EXTRAS: Feature[] = ["laundry", "parking", "ac"];

// How good a home is on each thing that matters, from 0 to 1, then the
// average. `why` is what it does well on. A size the posting leaves out counts
// a little under the middle.
export function rate(
  h: { price: number; km: number; sqft: number | null; features: Feature[] },
  s: Pick<HomeSettings, "minRent" | "maxRent" | "radiusKm" | "bestBy">,
): { score: number; why: string[] } {
  const size = h.sqft && h.sqft > 0 ? h.sqft : null;
  const extras = EXTRAS.filter(f => h.features.includes(f));
  const on: Record<BestBy, { score: number; why: string }> = {
    rent: { score: share((s.maxRent - h.price) / Math.max(1, s.maxRent - s.minRent)), why: "lower rent" },
    close: { score: share(1 - h.km / s.radiusKm), why: "close" },
    space: { score: size ? share((size - 800) / 1700) : 0.4, why: "lots of space" },
    extras: { score: extras.length / EXTRAS.length, why: extras.map(f => FEATURE_NAMES[f]).join(", ") },
  };
  const parts = s.bestBy.map(b => on[b]);
  return {
    score: parts.length ? parts.reduce((sum, p) => sum + p.score, 0) / parts.length : 0,
    why: parts.filter(p => p.score >= 0.5).map(p => p.why),
  };
}
