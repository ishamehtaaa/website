// One person's own version of the search, on top of my settings: it lives in
// the page's address, so it changes nothing for anyone else.
import { findPlace, kmBetween } from "./places.ts";
import type { HomeSettings } from "./types.ts";
import type { Search } from "./view.ts";

export const VANCOUVER = { lat: 49.2827, lon: -123.1207 };
export const FARTHEST = 50; // km from there

export function withSearch(s: HomeSettings, { place, ...rest }: Search): HomeSettings {
  const found = place ? findPlace(place) : null;
  const at = found && kmBetween(found, VANCOUVER) <= FARTHEST ? { place: place!, ...found } : {};
  const next = { ...s, ...rest, ...at };
  return { ...next, minRent: Math.min(next.minRent, next.maxRent) };
}

// Everything `b` could show is already looked for by `a`.
export const covers = (a: HomeSettings, b: HomeSettings) =>
  b.minBeds >= a.minBeds &&
  b.minBaths >= a.minBaths &&
  b.minRent >= a.minRent &&
  b.maxRent <= a.maxRent &&
  (!a.moveIn || (!!b.moveIn && b.moveIn <= a.moveIn)) &&
  kmBetween(a, b) + b.radiusKm <= a.radiusKm + 0.01;
