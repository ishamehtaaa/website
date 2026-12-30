// What the homes page is showing, kept in its address so refresh, back and a
// link all come back to the same thing.
import type { HomeView } from "../server/homes.ts";

export const TABS = ["best", "all", "saved", "hidden"] as const;
export type Tab = (typeof TABS)[number];
export const SORTS = ["recommended", "newest", "cheapest", "closest", "biggest"] as const;
export type Sort = (typeof SORTS)[number];

export type View = {
  tab: Tab;
  sort: Sort;
  rent: number | null; // at most
  beds: number | null; // at least
  area: string | null;
  fresh: boolean; // first seen in the last day
  map: boolean; // phones show the list or the map. Wider screens show both
  home: number | null; // the one that's open
};

const oneOf = <T extends string>(list: readonly T[], v: string | null) => list.find(x => x === v) ?? list[0];
const count = (v: string | null) => (v && /^\d+$/.test(v) ? Number(v) : null);

export function readView(q: { get(key: string): string | null }): View {
  return {
    tab: oneOf(TABS, q.get("tab")),
    sort: oneOf(SORTS, q.get("sort")),
    rent: count(q.get("rent")),
    beds: count(q.get("beds")),
    area: q.get("area") || null,
    fresh: q.get("new") !== null,
    map: q.get("map") !== null,
    home: count(q.get("home")),
  };
}

// Only what isn't the usual goes in the address.
export function viewQuery(v: View): string {
  const q = new URLSearchParams();
  if (v.tab !== TABS[0]) q.set("tab", v.tab);
  if (v.sort !== SORTS[0]) q.set("sort", v.sort);
  if (v.rent) q.set("rent", String(v.rent));
  if (v.beds) q.set("beds", String(v.beds));
  if (v.area) q.set("area", v.area);
  if (v.fresh) q.set("new", "1");
  if (v.map) q.set("map", "1");
  if (v.home) q.set("home", String(v.home));
  return q.size ? `?${q}` : "";
}

export const filtered = (v: View) => v.rent !== null || v.beds !== null || v.area !== null || v.fresh;

const IN_TAB: Record<Tab, (h: HomeView) => boolean> = {
  best: h => h.best,
  all: h => h.mark !== "hidden",
  saved: h => h.mark === "saved",
  hidden: h => h.mark === "hidden",
};
const ORDER: Record<Sort, (a: HomeView, b: HomeView) => number> = {
  recommended: (a, b) => b.score - a.score,
  newest: (a, b) => b.firstSeen.localeCompare(a.firstSeen),
  cheapest: (a, b) => a.price - b.price,
  closest: (a, b) => a.km - b.km,
  biggest: (a, b) => (b.sqft ?? 0) - (a.sqft ?? 0),
};

export function homesIn(homes: HomeView[], v: View, tab: Tab = v.tab): HomeView[] {
  return homes
    .filter(IN_TAB[tab])
    .filter(h => v.rent === null || h.price <= v.rent)
    .filter(h => v.beds === null || (h.beds ?? 0) >= v.beds)
    .filter(h => v.area === null || h.hood === v.area)
    .filter(h => !v.fresh || h.isNew)
    .sort(ORDER[v.sort]);
}
