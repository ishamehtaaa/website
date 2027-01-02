// What the homes page is showing, kept in its address so refresh, back and a
// link all come back to the same thing.
import type { HomeView } from "../server/homes.ts";
import { longest, sumOf, WITHIN } from "./trips.ts";
import { FEATURES, type Feature, type HomeSearch } from "./types.ts";

export const TABS = ["best", "all", "sheet", "saved", "been", "hidden"] as const;
export type Tab = (typeof TABS)[number];
export const SORTS = ["best first", "move-in", "newest", "cheapest", "closest", "shortest trips", "biggest"] as const;
export type Sort = (typeof SORTS)[number];

// The parts of a search anyone can change for themselves. What's missing is
// as it was kept.
export type Search = Partial<Omit<HomeSearch, "lat" | "lon">>;

export type Filters = Pick<View, "free" | "area" | "has" | "fresh" | "within">;

// A search I've kept, and what it's set to.
export type Kept = { id: number; name: string; search: HomeSearch; filters: Filters };
export const NAME_LENGTH = 30;

export type View = {
  kept: number | null; // the kept search this started from. null: the first
  search: Search;
  tab: Tab;
  sort: Sort;
  free: string[]; // when it's free: "now", months like "2027-01", "unsaid". Any of them will do
  area: string | null;
  has: Feature[]; // it needs all of these
  fresh: boolean; // first seen in the last day
  within: number | null; // minutes, the longest anyone's trip can be
  map: boolean; // phones show the list or the map. Wider screens show both
  home: number | null; // the one that's open
};

const oneOf = <T extends string>(list: readonly T[], v: string | null) => list.find(x => x === v) ?? list[0];
// now, then the months in order, then the ones that don't say
const place = (f: string) => (f === "now" ? "0" : f === "unsaid" ? "9999" : f);
export const byFree = (a: string, b: string) => place(a).localeCompare(place(b));

// Which move-in choice a home falls under.
export const freeWhen = (h: Pick<HomeView, "availableOn">, today: string) =>
  !h.availableOn ? "unsaid" : h.availableOn <= today ? "now" : h.availableOn.slice(0, 7);

const count = (v: string | null) => (v && /^\d+$/.test(v) ? Number(v) : null);

const NUMBERS = [
  ["beds", "minBeds", 0, 10],
  ["baths", "minBaths", 0, 10],
  ["min", "minRent", 0, 100_000],
  ["max", "maxRent", 1, 100_000],
  ["km", "radiusKm", 0.5, 50],
] as const;

export function readSearch(q: { get(key: string): string | null }): Search {
  const search: Search = {};
  for (const [key, field, low, high] of NUMBERS) {
    const v = q.get(key);
    if (v && /^\d+(\.\d+)?$/.test(v)) search[field] = Math.min(high, Math.max(low, Number(v)));
  }
  const by = q.get("by");
  if (by === "any") search.moveIn = null;
  else if (by && /^\d{4}-\d\d-\d\d$/.test(by) && !Number.isNaN(Date.parse(by))) search.moveIn = by;
  const near = q.get("near")?.trim();
  if (near && near.length <= 1000) search.place = near;
  return search;
}

function addSearch(q: URLSearchParams, s: Search) {
  for (const [key, field] of NUMBERS) if (s[field] !== undefined) q.set(key, String(s[field]));
  if (s.moveIn !== undefined) q.set("by", s.moveIn ?? "any");
  if (s.place !== undefined) q.set("near", s.place);
}

// A whole search, for looking it up again.
export function searchQuery(s: HomeSearch): string {
  const q = new URLSearchParams();
  addSearch(q, s);
  return q.toString();
}

export function readView(q: { get(key: string): string | null }): View {
  return {
    kept: count(q.get("search")),
    search: readSearch(q),
    tab: oneOf(TABS, q.get("tab")),
    sort: oneOf(SORTS, q.get("sort")),
    free: [...new Set((q.get("free") ?? "").split(",").filter(f => /^(now|unsaid|\d{4}-\d\d)$/.test(f)))].sort(byFree),
    area: q.get("area") || null,
    has: FEATURES.filter(f => q.get("has")?.split(",").includes(f)),
    fresh: q.get("new") !== null,
    within: WITHIN.find(m => m === count(q.get("trip"))) ?? null,
    map: q.get("map") !== null,
    home: count(q.get("home")),
  };
}

// Only what's been changed goes in the address.
export function viewQuery(v: View): string {
  const q = new URLSearchParams();
  if (v.kept) q.set("search", String(v.kept));
  addSearch(q, v.search);
  if (v.tab !== TABS[0]) q.set("tab", v.tab);
  if (v.sort !== SORTS[0]) q.set("sort", v.sort);
  if (v.free.length) q.set("free", v.free.join(","));
  if (v.area) q.set("area", v.area);
  if (v.has.length) q.set("has", v.has.join(","));
  if (v.fresh) q.set("new", "1");
  if (v.within) q.set("trip", String(v.within));
  if (v.map) q.set("map", "1");
  if (v.home) q.set("home", String(v.home));
  return q.size ? `?${q}`.replaceAll("%2C", ",") : "";
}

export const NO_FILTERS: Filters = { free: [], area: null, has: [], fresh: false, within: null };
export const filtersOf = ({ free, area, has, fresh, within }: Filters): Filters => ({ free, area, has, fresh, within });
export const sameFilters = (a: Filters, b: Filters) => JSON.stringify(filtersOf(a)) === JSON.stringify(filtersOf(b));
export const filtered = (v: View) => v.free.length > 0 || v.has.length > 0 || v.area !== null || v.fresh || v.within !== null;

const IN_TAB: Record<Tab, (h: HomeView) => boolean> = {
  best: h => h.inSearch && h.mark !== "hidden" && !h.gone && !h.passed,
  all: h => h.inSearch && h.mark !== "hidden" && !h.passed,
  sheet: h => h.sheet !== null && h.mark !== "hidden",
  saved: h => h.mark === "saved",
  been: h => h.been && h.mark !== "hidden",
  hidden: h => h.mark === "hidden",
};
const rent = (h: HomeView) => h.price || 1e9; // no rent given goes last
const far = (h: HomeView) => Math.min(longest(h.trips) ?? 9999, 9999);
const ORDER: Record<Sort, (a: HomeView, b: HomeView) => number> = {
  "best first": (a, b) => b.ticks.length - a.ticks.length || rent(a) - rent(b) || a.id - b.id,
  "move-in": (a, b) => (a.availableOn ?? "9999").localeCompare(b.availableOn ?? "9999"),
  newest: (a, b) => b.firstSeen.localeCompare(a.firstSeen),
  cheapest: (a, b) => rent(a) - rent(b),
  closest: (a, b) => a.km - b.km,
  // by whoever has it worst, then everyone together
  "shortest trips": (a, b) => far(a) - far(b) || sumOf(a.trips) - sumOf(b.trips),
  biggest: (a, b) => (b.sqft ?? 0) - (a.sqft ?? 0),
};

type Now = { today: string; picks: number };

// Everything in a tab that gets through the filters.
export function matching(homes: HomeView[], v: View, today: string, tab: Tab = v.tab): HomeView[] {
  return homes
    .filter(IN_TAB[tab])
    .filter(h => !v.free.length || v.free.includes(freeWhen(h, today)))
    .filter(h => v.area === null || h.hood === v.area)
    .filter(h => v.has.every(f => h.features.includes(f)))
    .filter(h => !v.fresh || h.isNew)
    // a home with no trips worked out isn't left out for it
    .filter(h => v.within === null || (longest(h.trips) ?? 0) <= v.within);
}

// What a tab lists. The best have the most ticks, then the lowest rent,
// of what's left after the filters, so narrowing it down never empties the list of picks.
export function homesIn(homes: HomeView[], v: View, { today, picks }: Now, tab: Tab = v.tab): HomeView[] {
  const list = matching(homes, v, today, tab);
  const kept = tab === "best" ? list.sort(ORDER["best first"]).slice(0, picks) : list;
  // ones crossed off in the sheet go last
  return kept.sort((a, b) => Number(a.passed) - Number(b.passed) || ORDER[v.sort](a, b));
}
