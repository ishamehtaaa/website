import { kmBetween } from "./places.ts";
import { EXTRAS, type BestBy, type Feature, type Found, type HomeSettings } from "./types.ts";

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

type Place = { price: number | null; beds: number | null; lat: number; lon: number; prints?: string[] | null };

// How many of two photo fingerprints' 64 spots differ.
function apart(a: string, b: string): number {
  let n = 0;
  for (let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`); x; x &= x - 1n) n++;
  return n;
}
const samePhoto = (a: Place, b: Place) => !!a.prints?.some(p => b.prints?.some(q => apart(p, q) <= 6));

// The same home posted twice (or on two sites): as many beds, and either the
// same rent a couple of blocks apart at most, or a photo in common with about
// the same rent and area. Sites blur the address, some by a kilometre.
function sameHome(a: Place, b: Place): boolean {
  if (a.beds !== b.beds || a.price === null || b.price === null) return false;
  const km = kmBetween(a, b);
  if (a.price === b.price && km < 0.2) return true;
  return km < 1.5 && Math.abs(a.price - b.price) <= 0.1 * Math.max(a.price, b.price) && samePhoto(a, b);
}

// The first in the list leads its group.
export function groupSame<T extends Place>(list: T[]): T[][] {
  const groups: T[][] = [];
  for (const l of list) {
    const same = groups.find(g => g.some(o => sameHome(o, l)));
    if (same) same.push(l);
    else groups.push([l]);
  }
  return groups;
}

const share = (n: number) => Math.min(1, Math.max(0, n));

// How good a home is on each thing that can make it a best pick, from 0 to 1,
// and the average of the ones I said matter. A size the posting leaves out
// counts a little under the middle.
export function rate(
  h: { price: number; km: number; sqft: number | null; features: Feature[] },
  s: Pick<HomeSettings, "minRent" | "maxRent" | "radiusKm" | "bestBy">,
): { score: number; on: Record<BestBy, number> } {
  const on: Record<BestBy, number> = {
    rent: share((s.maxRent - h.price) / Math.max(1, s.maxRent - s.minRent)),
    close: share(1 - h.km / s.radiusKm),
    space: h.sqft && h.sqft > 0 ? share((h.sqft - 800) / 1700) : 0.4,
    extras: EXTRAS.filter(f => h.features.includes(f)).length / EXTRAS.length,
  };
  return { score: s.bestBy.length ? s.bestBy.reduce((sum, b) => sum + on[b], 0) / s.bestBy.length : 0, on };
}
