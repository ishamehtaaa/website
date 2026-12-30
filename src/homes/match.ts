import { kmBetween } from "./places.ts";
import type { Found, HomeSettings } from "./types.ts";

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
