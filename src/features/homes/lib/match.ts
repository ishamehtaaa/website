import { kmBetween } from "./places.ts";
import { isRough } from "./sheet.ts";
import { BEST_BY, EXTRAS, type Avoid, type BestBy, type Feature, type Found, type From, type HomeSettings } from "./types.ts";

// Is this listing what I asked for, going by what it says? Something it
// doesn't say never counts against it. `is` is what its words say about it, by
// rule: nothing Claude reads can hide a home.
export function fits(l: Omit<Found, "source" | "sourceId" | "url" | "photos" | "complete" | "form"> & { is?: Avoid[] }, s: HomeSettings): boolean {
  if (l.price === null || l.price < s.minRent || l.price > s.maxRent) return false;
  if (l.beds !== null && l.beds < s.minBeds) return false;
  if (l.baths !== null && l.baths < s.minBaths) return false;
  if (kmBetween(l, s) > s.radiusKm) return false;
  if (s.moveIn && l.availableOn && l.availableOn > s.moveIn) return false;
  if (s.avoid.some(f => l.features.includes(f as Feature) || l.is?.includes(f))) return false;
  const words = `${l.title} ${l.body}`.toLowerCase();
  return !s.hideWords.some(w => words.includes(w.toLowerCase()));
}

type Place = { source: From; url: string; price: number | null; beds: number | null; lat: number; lon: number; prints?: string[] | null };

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
// A row of the sheet is also the posting it links to.
function sameHome(a: Place, b: Place): boolean {
  const row = [a, b].find(p => p.source === "sheet");
  if (row?.url && a.url === b.url) return true;
  if (row && isRough(row)) return false;
  if (a.beds !== b.beds || a.price === null || b.price === null) return false;
  const km = kmBetween(a, b);
  if (a.price === b.price && km < 0.2) return true;
  return km < 1.5 && Math.abs(a.price - b.price) <= 0.1 * Math.max(a.price, b.price) && samePhoto(a, b);
}

// The first in the list leads its group.
export function groupSame<T extends Place>(list: T[]): T[][] {
  const groups: T[][] = [];
  for (const l of list) {
    // each row of the sheet is its own home
    const row = l.source === "sheet";
    const same = groups.find(g => !(row && g.some(o => o.source === "sheet")) && g.some(o => sameHome(o, l)));
    if (same) same.push(l);
    else groups.push([l]);
  }
  return groups;
}

export type Compared = {
  usual: number | null; // the middle rent of homes with as many bedrooms. null: too few to say
  ticks: BestBy[]; // what it does better on than most
};
// far: minutes for whoever has the longest trip, or just km when there are no places to get to
type Facts = { price: number; beds: number | null; far: number; sqft: number | null; features: Feature[] };

const ENOUGH = 4; // homes of one size, to say what's usual for it
const inOrder = (list: number[]) => list.sort((a, b) => a - b);
const at = (sorted: number[], part: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))];
function middle(list: number[]): number {
  const s = inOrder(list);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

// What makes a home a best pick: a tick for each thing I said matters that it
// does better on than most of the others. Rent is a tenth or more under the
// usual for its bedrooms, distance and size are in the best third, and extras
// means two or more.
export function comparer(others: Facts[], bestBy: BestBy[]): (h: Facts) => Compared {
  const near = at(inOrder(others.map(o => o.far)), 1 / 3) ?? -1;
  const big = at(inOrder(others.flatMap(o => (o.sqft && o.sqft > 0 ? [o.sqft] : []))), 2 / 3) ?? Infinity;
  return h => {
    const sameSize = h.beds === null ? [] : others.filter(o => o.beds === h.beds);
    const usual = h.price > 0 && sameSize.length >= ENOUGH ? Math.round(middle(sameSize.map(o => o.price))) : null;
    const good: Record<BestBy, boolean> = {
      rent: usual !== null && h.price <= usual * 0.9,
      close: h.far < near,
      space: (h.sqft ?? 0) > big,
      extras: EXTRAS.filter(f => h.features.includes(f)).length >= 2,
    };
    return { usual, ticks: BEST_BY.filter(b => bestBy.includes(b) && good[b]) };
  };
}
