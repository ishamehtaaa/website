// A search with someone's own changes on top: they live in the page's address,
// so they change nothing for anyone else.
import { findPlace, kmBetween } from "./places.ts";
import type { HomeSearch } from "./types.ts";
import type { Search } from "./view.ts";

export const VANCOUVER = { lat: 49.2827, lon: -123.1207 };
export const FARTHEST = 50; // km from there

// Where a place is, if I know it and it's around here.
export function placeAt(place: string): { lat: number; lon: number } | null {
  const at = findPlace(place);
  return at && kmBetween(at, VANCOUVER) <= FARTHEST ? at : null;
}

// a pasted map link is too long to read, and numbers say little
export const PIN = "my pin";
export const placeName = (place: string) => (/^(https?:|[\d-])/i.test(place) ? PIN : place);

export function withSearch<S extends HomeSearch>(s: S, { place, ...rest }: Search): S {
  const at = place ? placeAt(place) : null;
  const next = { ...s, ...rest, ...(at && { place, ...at }) };
  return { ...next, minRent: Math.min(next.minRent, next.maxRent) };
}

// What's different from how it was kept.
export const changesFrom = (kept: HomeSearch, search: Search): Search =>
  Object.fromEntries(Object.entries(search).filter(([k, v]) => v !== kept[k as keyof Search]));

// Everything `b` could show is already looked for by `a`.
export const covers = (a: HomeSearch, b: HomeSearch) =>
  b.minBeds >= a.minBeds &&
  b.minBaths >= a.minBaths &&
  b.minRent >= a.minRent &&
  b.maxRent <= a.maxRent &&
  (!a.moveIn || (!!b.moveIn && b.moveIn <= a.moveIn)) &&
  kmBetween(a, b) + b.radiusKm <= a.radiusKm + 0.01;
