import "server-only";
import { and, desc, eq, gte, inArray, isNull, lt, lte, or } from "drizzle-orm";
import { getDb, t } from "@/db";
import { fits, groupSame, hasMusts, comparer, type Compared } from "@/features/homes/lib/match";
import { reachIn, type Reach } from "@/features/homes/lib/contact";
import { addressIn, findPlace, kmBetween, neighbourhood, wayFrom } from "@/features/homes/lib/places";
import { craigslistSearch, kijijiSearches, readCraigslistListing, readCraigslistSearch, readKijiji, readZumper, zumperSearches } from "@/features/homes/lib/read";
import { isRough, passedOn, readSheet, roughly, sheetCsv, streetIn, type SheetNotes } from "@/features/homes/lib/sheet";
import { BEST_BY, DEFAULTS, FEATURES, SOURCES, type Feature, type Found, type From, type HomeSettings, type Source } from "@/features/homes/lib/types";
import { covers, FARTHEST, VANCOUVER, withSearch } from "@/features/homes/lib/search";
import { filtersOf, NAME_LENGTH, readSearch, readView, searchQuery, viewQuery, type Kept, type Search } from "@/features/homes/lib/view";
import { freeFrom, shortTerm } from "@/features/homes/lib/words";
import { photoPrints } from "./home-photos";
import { HttpError, numberIn, optionalText, requiredText } from "@/server/http";

// The home finder: every so often, look at each listing site for homes that
// fit my settings, read the new ones, and pick out the best. Goes gently: one
// page at a time with a pause between, only new listings are
// opened, and a site that says no is left alone for hours.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OPEN_PER_CHECK = 30; // listings' own pages read in one check
const MAX_TRIES = 3; // at opening a listing
const LEAVE_ALONE = 6 * HOUR; // after a site turns us away
const SOONEST = 2 * 60_000; // between checks, however often I press the button
const REMEMBER = 3 * DAY; // a search nobody has open any more
const OTHER_SEARCHES = 4; // besides mine, in one check
const MOST_KEPT = 8; // each one is more pages to ask the sites for
const PRINTS_PER_CHECK = 60; // homes whose photos get fingerprinted
const ZUMPER_PAGES = 4; // per number of bedrooms
// Kijiji's pages only hold its newest, so an older listing drops off them
// while it's still up. The other two show everything that fits.
const KEEP: Record<From, number> = { craigslist: 0, zumper: 0, kijiji: 7 * DAY, sheet: 0 };
const SHEET_EVERY = 5 * 60_000;

type Listing = typeof t.homeListings.$inferSelect;

// ---- settings ----

export function loadHomeSettings(): HomeSettings {
  const row = getDb().select().from(t.homeSettings).get();
  return { ...DEFAULTS, ...row?.body };
}

function listOf<T extends string>(value: unknown, allowed: readonly T[]): T[] {
  if (!Array.isArray(value)) throw new HttpError(400, "expected a list");
  return allowed.filter(a => value.includes(a));
}

// Whatever isn't sent stays as it was.
export function saveHomeSettings(changes: Record<string, unknown>): HomeSettings {
  const old = loadHomeSettings();
  const input: Record<string, unknown> = { ...old, ...changes };
  const place = requiredText(input.place, 1000, "a place");
  const at = place === old.place ? old : findPlace(place);
  if (!at) throw new HttpError(400, "I don't know that place. Pick one from the list, or paste a Google Maps link or a point like 49.27, -123.12");
  if (kmBetween(at, VANCOUVER) > FARTHEST) throw new HttpError(400, "that's outside Greater Vancouver, which is all this looks at");
  const moveIn = optionalText(input.moveIn, 10);
  if (moveIn && (!/^\d{4}-\d\d-\d\d$/.test(moveIn) || Number.isNaN(Date.parse(moveIn)))) throw new HttpError(400, "that move-in date isn't a date");
  const sheet = optionalText(input.sheet, 1000);
  if (sheet && !sheetCsv(sheet)) throw new HttpError(400, "that isn't a Google Sheets link");
  const words = Array.isArray(input.hideWords) ? input.hideWords : [];
  const next: HomeSettings = {
    place,
    lat: at.lat,
    lon: at.lon,
    radiusKm: numberIn(input.radiusKm, 0.5, 50, "the radius"),
    minRent: Math.round(numberIn(input.minRent, 0, 100_000, "the lowest rent")),
    maxRent: Math.round(numberIn(input.maxRent, 1, 100_000, "the highest rent")),
    minBeds: Math.round(numberIn(input.minBeds, 0, 10, "bedrooms")),
    minBaths: numberIn(input.minBaths, 0, 10, "bathrooms"),
    moveIn,
    must: listOf(input.must, FEATURES),
    avoid: listOf(input.avoid, FEATURES),
    hideWords: [...new Set(words.map(w => optionalText(w, 60)).filter(w => w !== null))].slice(0, 50),
    minPhotos: Math.round(numberIn(input.minPhotos, 1, 20, "photos")),
    sources: listOf(input.sources, SOURCES),
    everyMinutes: Math.round(numberIn(input.everyMinutes, 15, 1440, "minutes between checks")),
    bestBy: listOf(input.bestBy, BEST_BY),
    picks: Math.round(numberIn(input.picks, 1, 100, "best picks")),
    paused: input.paused === true,
    sheet,
  };
  if (next.minRent > next.maxRent) throw new HttpError(400, "the lowest rent is more than the highest");
  if (!next.bestBy.length) throw new HttpError(400, "pick at least one thing that makes a home a best pick");
  const both = next.must.find(f => next.avoid.includes(f));
  if (both) throw new HttpError(400, `${both} can't be both a must and a no`);
  getDb().insert(t.homeSettings).values({ id: 1, body: next }).onConflictDoUpdate({ target: t.homeSettings.id, set: { body: next } }).run();
  // look again soon with the new settings
  if (!next.paused) worker.__homesSoon = true;
  if (next.sheet !== old.sheet) worker.__sheetSoon = true;
  return next;
}

// ---- the searches I keep ----

const keptRows = () => getDb().select().from(t.homeKept).orderBy(t.homeKept.id).all();
const keptView = (query: string) => readView(new URLSearchParams(query));
const keptSettings = (mine: HomeSettings, query: string) => withSearch(mine, keptView(query).search);

function keptName(value: unknown, id?: number): string {
  const name = requiredText(value, NAME_LENGTH, "a name");
  const taken = ["usual", ...keptRows().filter(r => r.id !== id).map(r => r.name.toLowerCase())];
  if (taken.includes(name.toLowerCase())) throw new HttpError(400, `there's already one called ${name}`);
  return name;
}

// Everything it's set to, so changing my usual search later leaves it be. A
// pasted map link stays in my settings, so without another place it follows mine.
function keptQuery(value: unknown): string {
  const v = keptView(requiredText(value, 5000, "a search"));
  const { place, radiusKm, minRent, maxRent, minBeds, minBaths, moveIn } = withSearch(loadHomeSettings(), v.search);
  const search = { radiusKm, minRent, maxRent, minBeds, minBaths, moveIn, ...(/^https?:/i.test(place) ? {} : { place }) };
  return viewQuery({ ...readView(new URLSearchParams()), ...filtersOf(v), search }).slice(1);
}

export function keepSearch(input: Record<string, unknown>): { id: number } {
  const name = keptName(input.name);
  if (keptRows().length >= MOST_KEPT) throw new HttpError(400, `${MOST_KEPT} is the most it keeps. Remove one first`);
  const { id } = getDb().insert(t.homeKept).values({ name, query: keptQuery(input.query) }).returning({ id: t.homeKept.id }).get();
  worker.__homesSoon = true;
  return { id };
}

export function changeSearch(id: number, input: Record<string, unknown>): { id: number } {
  const old = keptRows().find(r => r.id === id);
  if (!old) throw new HttpError(404, "that search was removed");
  const name = input.name === undefined ? old.name : keptName(input.name, id);
  const query = input.query === undefined ? old.query : keptQuery(input.query);
  const same = query === old.query;
  getDb().update(t.homeKept).set({ name, query, searchedAt: same ? old.searchedAt : null }).where(eq(t.homeKept.id, id)).run();
  if (!same) worker.__homesSoon = true;
  return { id };
}

export const dropSearch = (id: number) => void getDb().delete(t.homeKept).where(eq(t.homeKept.id, id)).run();

// ---- other people's searches ----

// Mine and the ones I keep, then the latest others that reach past them and each other.
function searches(): { all: HomeSettings[]; queries: string[]; kept: { id: number; query: string }[] } {
  const mine = loadHomeSettings();
  const kept = keptRows();
  getDb().delete(t.homeSearches).where(lt(t.homeSearches.usedAt, new Date(Date.now() - REMEMBER).toISOString())).run();
  const rows = getDb().select().from(t.homeSearches).orderBy(desc(t.homeSearches.usedAt)).all()
    .map(r => ({ query: r.query, s: withSearch(mine, readSearch(new URLSearchParams(r.query))) }));
  const all = [mine];
  for (const { query } of kept) {
    const s = keptSettings(mine, query);
    if (!all.some(a => covers(a, s))) all.push(s);
  }
  const most = all.length + OTHER_SEARCHES;
  for (const { s } of rows) if (all.length < most && !all.some(a => covers(a, s))) all.push(s);
  return { all, queries: rows.filter(r => all.some(a => covers(a, r.s))).map(r => r.query), kept };
}

// Notes a search that reaches past the ones always looked for, so the next check looks for it too.
// True until one has.
function remember(search: Search): boolean {
  const query = searchQuery(search);
  const old = getDb().select().from(t.homeSearches).where(eq(t.homeSearches.query, query)).get();
  const usedAt = now();
  getDb().insert(t.homeSearches).values({ query, usedAt }).onConflictDoUpdate({ target: t.homeSearches.query, set: { usedAt } }).run();
  if (!old) worker.__homesSoon = true;
  return !old?.searchedAt;
}

// ---- the page ----

export type HomeView = Compared & {
  id: number;
  ids: number[]; // every posting of it
  title: string;
  price: number;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  lat: number;
  lon: number;
  rough: boolean; // the site only gives it to within a kilometre or so
  km: number; // from the middle of the search
  way: string; // "southwest"
  hood: string; // "Kerrisdale"
  address: string | null; // whatever else the posting says
  availableOn: string | null;
  features: Feature[];
  photos: string[];
  about: string; // the posting's own words
  mark: "saved" | "hidden" | null;
  been: boolean; // one of us went to see it
  firstSeen: string;
  isNew: boolean; // first seen in the last day
  inSearch: boolean; // it fits the search. The ones that don't only show in the tabs they're kept in
  gone: boolean; // no longer listed (only saved ones and ones we've been to stay on the page)
  links: { name: string; url: string; price: number | null }[];
  reach: Reach; // the numbers and emails in its postings
  sheet: SheetNotes | null; // its row in the rental sheet
  called: string | null; // what the sheet calls it
  passed: boolean; // crossed off there
};

export type HomesState = {
  homes: HomeView[];
  settings: HomeSettings; // with this search on top
  usual: HomeSettings;
  kept: Kept[];
  looking: boolean; // nobody has searched this wide before, so more is on its way
  checkedAt: string | null;
  checking: boolean;
  sheet: string | null; // the link to it
  trouble: { source: From; error: string; waitUntil: string | null }[];
};

const sourceRows = () => new Map(getDb().select().from(t.homeSources).all().map(r => [r.source, r]));

export function homesState(search: Search): HomesState {
  const usual = loadHomeSettings();
  const s = withSearch(usual, search);
  const named = keptRows();
  // every check looks for these
  const always = [usual, ...named.filter(k => k.searchedAt).map(k => keptSettings(usual, k.query))];
  const looking = !s.paused && !always.some(a => covers(a, s)) && remember(search);
  const sites = sourceRows();
  // a listing the site hasn't shown since this is no longer up. "": it's never been checked
  const upSince = (source: From) => {
    if (source === "sheet" && !usual.sheet) return "9999"; // it's been taken off
    const okAt = sites.get(source)?.okAt;
    return okAt ? new Date(Date.parse(okAt) - KEEP[source]).toISOString() : "";
  };
  const listed = (l: Listing) => l.lastSeen >= upSince(l.source);
  // Old listings are never deleted, so the database leaves out what it can
  // before the rest get their words read. The ones that stay (keeps) always come along.
  const col = t.homeListings;
  const inSheet = and(eq(col.source, "sheet"), gte(col.lastSeen, upSince("sheet")));
  // the postings the sheet links to come too, for their photos and words
  const linked = sheetLinks();
  // these stay on the page whatever else changes
  const keeps = (l: Listing) => l.mark === "saved" || l.been || (l.source === "sheet" ? listed(l) : linked.has(l.url));
  const wanted = (l: Listing) => fits(l, s) && hasMusts(l, s) && l.photos.length >= s.minPhotos;
  const up = and(inArray(col.source, s.sources), or(...s.sources.map(source => and(eq(col.source, source), gte(col.lastSeen, upSince(source))))));
  const all = getDb().select().from(col)
    .where(or(eq(col.mark, "saved"), eq(col.been, true), inSheet, inArray(col.url, [...linked]), and(up, eq(col.complete, true), gte(col.price, s.minRent), lte(col.price, s.maxRent))))
    .all()
    // a date left out of the form is often in the words
    .map(l => ({ ...l, availableOn: l.availableOn ?? freeFrom(`${l.title}\n${l.body}`, l.firstSeen.slice(0, 10)) }))
    .filter(l => keeps(l) || wanted(l));
  // the posting with the most photos speaks for its group
  all.sort((a, b) => b.photos.length - a.photos.length || Number(a.source === "sheet") - Number(b.source === "sheet") || a.id - b.id);
  // one posting saying it's short term is enough to drop the home
  const kept = groupSame(all).filter(g => g.some(keeps) || !g.some(l => shortTerm(l.title, l.body, l.firstSeen.slice(0, 10))));
  const found = kept.map((group): Omit<HomeView, keyof Compared> => {
    const [l] = group;
    const row = group.find(g => g.source === "sheet" && listed(g));
    const posts = group.filter(g => g.source !== "sheet");
    // the postings fill in each other's blanks. The rent is the lowest one still up
    const up = group.some(listed) ? group.filter(listed) : group;
    const price = Math.min(...up.map(g => g.price ?? Infinity));
    const sqft = group.find(g => g.sqft && g.sqft > 0)?.sqft ?? null;
    const features = FEATURES.filter(f => group.some(g => g.features.includes(f)));
    const hood = neighbourhood(l);
    const km = kmBetween(l, s);
    const marks = group.map(g => g.mark);
    const beds = l.beds ?? row?.beds ?? null;
    const baths = l.baths ?? row?.baths ?? null;
    const availableOn = group.find(g => g.availableOn)?.availableOn ?? null;
    // a row of the sheet can have no photos or rent, which doesn't count against it
    const whole = { ...l, price: Number.isFinite(price) ? price : s.minRent, beds, baths, availableOn, features };
    return {
      id: l.id,
      ids: group.map(g => g.id),
      title: l.title,
      price: Number.isFinite(price) ? price : 0,
      beds,
      baths,
      sqft,
      lat: l.lat,
      lon: l.lon,
      rough: isRough(l),
      km,
      way: wayFrom(s, l),
      hood,
      address: addressIn(l.area, hood),
      availableOn,
      features,
      photos: l.photos,
      about: l.body,
      mark: marks.includes("saved") ? "saved" : marks.includes("hidden") ? "hidden" : null,
      been: group.some(g => g.been),
      firstSeen: group.map(g => g.firstSeen).sort()[0],
      isNew: group.every(g => Date.now() - Date.parse(g.firstSeen) < DAY),
      inSearch: group.some(wanted) || (fits(whole, s) && hasMusts(whole, s)),
      // a home my searches now leave out isn't looked for, so there's no telling
      gone: posts.length ? !posts.some(listed) && fitsAny(l, always) : !row,
      links: group
        .filter(g => g.url && (g.source !== "sheet" || !posts.some(p => p.url === g.url)))
        .map(g => ({ name: g.source === "sheet" ? new URL(g.url).hostname.replace(/^www\./, "") : g.source, url: g.url, price: g.price })),
      reach: reachIn(posts.map(p => `${p.title}\n${p.body}`).join("\n")),
      sheet: row?.sheet ?? null,
      called: row?.title ?? null,
      passed: passedOn(row?.sheet ?? null),
    };
  });
  const compare = comparer(found.filter(h => h.inSearch && h.price > 0 && !h.gone && !h.passed && h.mark !== "hidden"), s.bestBy);
  const homes = found.map(h => ({ ...h, ...compare(h) }));
  const checks = s.sources.map(src => sites.get(src)?.checkedAt).filter(c => c != null);
  return {
    homes,
    settings: s,
    usual,
    kept: named.map(({ id, name, query }) => {
      const v = keptView(query);
      return { id, name, search: v.search, filters: filtersOf(v) };
    }),
    looking,
    checkedAt: checks.sort().at(-1) ?? null,
    checking: !!worker.__homesRun,
    sheet: usual.sheet,
    trouble: [...s.sources, ...(usual.sheet ? (["sheet"] as const) : [])].flatMap(source => {
      const r = sites.get(source);
      return r?.error ? [{ source, error: r.error, waitUntil: r.waitUntil }] : [];
    }),
  };
}

export function markHomes(ids: unknown, { mark, been }: { mark?: unknown; been?: unknown }) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every(Number.isSafeInteger)) throw new HttpError(400, "which home?");
  if (mark === undefined && been === undefined) throw new HttpError(400, "nothing to change");
  if (mark !== undefined && mark !== null && mark !== "saved" && mark !== "hidden") throw new HttpError(400, "expected saved, hidden or nothing");
  if (been !== undefined && typeof been !== "boolean") throw new HttpError(400, "been there or not?");
  getDb().update(t.homeListings).set({ mark, been }).where(inArray(t.homeListings.id, ids)).run();
}

// ---- looking ----

const now = () => new Date().toISOString();
const pause = () => new Promise(r => setTimeout(r, 2000 + Math.random() * 2000));

class TurnedAway extends Error {}
class Gone extends Error {}

async function page(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: "text/html" }, signal: AbortSignal.timeout(25_000) });
  } catch {
    throw new Error("couldn't be reached");
  }
  if (res.status === 403 || res.status === 429) throw new TurnedAway(`turned this server away (${res.status})`);
  if (res.status === 404 || res.status === 410) throw new Gone("isn't there any more");
  if (!res.ok) throw new Error(`answered with an error (${res.status})`);
  return res.text();
}

async function search(source: Source, wanted: HomeSettings[]): Promise<Found[]> {
  const urls = (of: (s: HomeSettings) => string[]) => [...new Set(wanted.flatMap(of))];
  const all = new Map<string, Found>();
  const add = (list: Found[]) => {
    const before = all.size;
    for (const l of list) if (!all.has(l.sourceId)) all.set(l.sourceId, l);
    return all.size > before;
  };
  if (source !== "zumper") {
    const read = source === "kijiji" ? readKijiji : readCraigslistSearch;
    for (const url of urls(source === "kijiji" ? kijijiSearches : s => [craigslistSearch(s)])) {
      if (all.size) await pause();
      add(read(await page(url)));
    }
  } else {
    for (const url of urls(zumperSearches)) {
      for (let n = 1; n <= ZUMPER_PAGES; n++) {
        if (all.size) await pause();
        const list = readZumper(await page(n === 1 ? url : `${url}?page=${n}`));
        // past the last page: nothing, or the same again
        if (!add(list) || list.length < 20) break;
      }
    }
  }
  return [...all.values()];
}

const fitsAny = (l: Parameters<typeof fits>[0], wanted: HomeSettings[]) => wanted.some(s => fits(l, s));

// What the sheet's rows link to, as of its last read. Those postings are kept
// whether or not they fit, for their photos.
function sheetLinks(): Set<string> {
  const okAt = sourceRows().get("sheet")?.okAt;
  const col = t.homeListings;
  if (!okAt || !loadHomeSettings().sheet) return new Set();
  return new Set(getDb().select({ url: col.url }).from(col).where(and(eq(col.source, "sheet"), gte(col.lastSeen, okAt))).all().map(r => r.url).filter(Boolean));
}

function store(found: Found[], wanted: HomeSettings[]) {
  const at = now();
  const linked = sheetLinks();
  getDb().transaction(tx => {
    for (const l of found) {
      const key = and(eq(t.homeListings.source, l.source), eq(t.homeListings.sourceId, l.sourceId));
      const old = tx.select().from(t.homeListings).where(key).get();
      if (!old) {
        if (fitsAny(l, wanted) || linked.has(l.url)) tx.insert(t.homeListings).values({ ...l, price: l.price && Math.round(l.price), firstSeen: at, lastSeen: at }).run();
      } else if (l.complete) {
        tx.update(t.homeListings)
          .set({ ...l, price: l.price && Math.round(l.price), lastSeen: at })
          .where(key)
          .run();
      } else {
        // the rest came from its own page
        tx.update(t.homeListings).set({ title: l.title, price: l.price, url: l.url, lastSeen: at }).where(key).run();
      }
    }
  });
}

const note = (source: From, set: Partial<typeof t.homeSources.$inferInsert>) =>
  getDb().insert(t.homeSources).values({ source, ...set }).onConflictDoUpdate({ target: t.homeSources.source, set }).run();

// What went wrong, for the page. A site that turned us away gets left alone.
function noteTrouble(source: From, err: unknown) {
  const error = err instanceof Error ? err.message : "something went wrong";
  console.error(`homes: ${source}: ${error}`);
  note(source, { error, waitUntil: err instanceof TurnedAway ? new Date(Date.now() + LEAVE_ALONE).toISOString() : null });
}

async function checkSource(source: Source, wanted: HomeSettings[]) {
  const wait = sourceRows().get(source)?.waitUntil;
  if (wait && wait > now()) return;
  // everything this check sees is stamped after this
  const started = now();
  note(source, { checkedAt: started });
  try {
    const found = await search(source, wanted);
    store(found, wanted);
    note(source, { okAt: started, error: null, waitUntil: null });
    console.log(`homes: ${source}: ${found.length} listings, ${found.filter(l => fitsAny(l, wanted)).length} fit`);
    if (source === "craigslist") await openListings(wanted, new Set(found.map(l => l.sourceId)));
  } catch (err) {
    noteTrouble(source, err);
  }
}

// Craigslist's search has no photos, so each new listing that fits is opened, once.
async function openListings(wanted: HomeSettings[], live: Set<string>) {
  const linked = sheetLinks();
  const rows = getDb().select().from(t.homeListings)
    .where(and(eq(t.homeListings.source, "craigslist"), eq(t.homeListings.complete, false))).all()
    .filter(l => live.has(l.sourceId) && l.openTries < MAX_TRIES && l.mark !== "hidden" && (fitsAny(l, wanted) || linked.has(l.url)))
    .slice(0, OPEN_PER_CHECK);
  for (const l of rows) {
    const set = (values: Partial<Listing>) => getDb().update(t.homeListings).set(values).where(eq(t.homeListings.id, l.id)).run();
    await pause();
    try {
      set(readCraigslistListing(await page(l.url)));
    } catch (err) {
      if (err instanceof TurnedAway) throw err;
      set({ openTries: err instanceof Gone ? MAX_TRIES : l.openTries + 1 });
      if (!(err instanceof Gone)) console.error(`homes: couldn't read ${l.url}:`, err);
    }
  }
}

// Each home's photos are read once, for telling when two postings are one home.
async function printPhotos(wanted: HomeSettings[]) {
  const rows = getDb().select().from(t.homeListings).where(and(eq(t.homeListings.complete, true), isNull(t.homeListings.prints))).all()
    .filter(l => l.photos.length && fitsAny(l, wanted))
    .slice(0, PRINTS_PER_CHECK);
  for (const l of rows) {
    const prints = await photoPrints(l.photos);
    if (prints) getDb().update(t.homeListings).set({ prints }).where(eq(t.homeListings.id, l.id)).run();
  }
}

// ---- the sheet ----

// The rental sheet's rows, kept as listings of their own. It only reads: the
// sheet has to be open to anyone with the link, and nothing's ever sent to it.
async function readTheSheet() {
  const link = loadHomeSettings().sheet;
  if (!link) return;
  const started = now();
  note("sheet", { checkedAt: started });
  try {
    const res = await fetch(sheetCsv(link)!, { signal: AbortSignal.timeout(25_000) }).catch(() => {
      throw new Error("couldn't be reached");
    });
    // a private sheet answers with a page to log in on
    if (res.status === 401 || res.status === 403 || (res.ok && !res.headers.get("content-type")?.startsWith("text/csv"))) throw new Error("isn't open to anyone with the link");
    if (!res.ok) throw new Error(`answered with an error (${res.status})`);
    storeSheet(await res.text(), started);
    note("sheet", { okAt: started, error: null });
  } catch (err) {
    noteTrouble("sheet", err);
    return;
  }
  await findRows(started);
}

function storeSheet(csv: string, at: string) {
  const rows = readSheet(csv, new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver" }));
  const col = t.homeListings;
  getDb().transaction(tx => {
    const olds = tx.select().from(col).where(eq(col.source, "sheet")).all();
    const keys = new Set(rows.map(r => r.key));
    for (const { key, ...row } of rows) {
      // a row whose address was reworded still has its link
      const old =
        olds.find(o => o.sourceId === key) ??
        (row.url && rows.filter(r => r.url === row.url).length === 1 ? olds.find(o => o.url === row.url && !keys.has(o.sourceId)) : undefined);
      const values = { ...row, price: row.price && Math.round(row.price), sqft: row.sqft && Math.round(row.sqft), sourceId: key, lastSeen: at };
      const moved = old?.area !== row.area ? { ...(roughly(row.area) ?? VANCOUVER_ROUGHLY), openTries: 0 } : {};
      if (old) tx.update(col).set({ ...values, ...moved }).where(eq(col.id, old.id)).run();
      else tx.insert(col).values({ ...values, ...(roughly(row.area) ?? VANCOUVER_ROUGHLY), source: "sheet", photos: [], body: "", complete: true, firstSeen: at }).run();
    }
  });
}
const VANCOUVER_ROUGHLY = { lat: 49.25, lon: -123.11 };

// Each new address is looked up once, in the province's own address finder. A
// row it can't place stays in the middle of its neighbourhood.
async function findRows(at: string) {
  const col = t.homeListings;
  const rows = getDb().select().from(col).where(and(eq(col.source, "sheet"), eq(col.lastSeen, at), eq(col.openTries, 0))).all();
  for (const l of rows) {
    const street = streetIn(l.area);
    let spot: { lat: number; lon: number } | null = null;
    if (street) {
      try {
        spot = await lookUp(street);
      } catch (err) {
        console.error("homes: couldn't look up an address:", err);
        return; // the rest wait for the next read
      }
      await new Promise(r => setTimeout(r, 300));
    }
    getDb().update(col).set({ ...spot, openTries: 1 }).where(eq(col.id, l.id)).run();
  }
}

async function lookUp(street: string): Promise<{ lat: number; lon: number } | null> {
  const q = new URLSearchParams({ addressString: street, maxResults: "1", outputSRS: "4326" });
  const res = await fetch(`https://geocoder.api.gov.bc.ca/addresses.json?${q}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`the address finder answered ${res.status}`);
  const [best] = ((await res.json()) as { features?: { geometry: { coordinates: [number, number] }; properties: { score: number; matchPrecision: string } }[] }).features ?? [];
  if (!best || best.properties.score < 60 || /^(STREET|LOCALITY|PROVINCE)$/.test(best.properties.matchPrecision)) return null;
  const [lon, lat] = best.geometry.coordinates;
  return kmBetween({ lat, lon }, VANCOUVER) <= FARTHEST ? { lat, lon } : null;
}

function syncSheet() {
  worker.__sheetSoon = false;
  return (worker.__sheetRun ??= readTheSheet()
    .catch(err => console.error("homes: the sheet failed:", err))
    .finally(() => (worker.__sheetRun = undefined)));
}

async function check() {
  const { all: wanted, queries, kept } = searches();
  const started = now();
  // different sites, so they can go at once
  await Promise.all([syncSheet(), ...wanted[0].sources.map(source => checkSource(source, wanted))]);
  const sites = sourceRows();
  if (wanted[0].sources.some(source => (sites.get(source)?.okAt ?? "") >= started)) markSearched(queries, kept);
  await printPhotos(wanted);
}

// Nothing's been looked for until a site has answered.
function markSearched(queries: string[], kept: { id: number; query: string }[]) {
  if (queries.length) getDb().update(t.homeSearches).set({ searchedAt: now() }).where(inArray(t.homeSearches.query, queries)).run();
  // unless it was changed meanwhile
  for (const { id, query } of kept) getDb().update(t.homeKept).set({ searchedAt: now() }).where(and(eq(t.homeKept.id, id), eq(t.homeKept.query, query))).run();
}

// ---- when ----

// One check at a time in the process, on globalThis so dev reloads share it.
const worker = globalThis as unknown as {
  __homesRun?: Promise<void>;
  __homesTimer?: ReturnType<typeof setInterval>;
  __homesSoon?: boolean;
  __sheetRun?: Promise<void>;
  __sheetSoon?: boolean;
};

const lastCheck = () => Math.max(0, ...[...sourceRows().values()].filter(r => r.source !== "sheet").map(r => Date.parse(r.checkedAt ?? "") || 0));

function run() {
  worker.__homesSoon = false;
  worker.__homesRun ??= check()
    .catch(err => console.error("homes: the check failed:", err))
    .finally(() => (worker.__homesRun = undefined));
}

export function checkNow() {
  if (worker.__homesRun) return;
  if (Date.now() - lastCheck() < SOONEST) throw new HttpError(429, "just checked, give it a couple of minutes");
  run();
}

// Called once when the server starts (instrumentation.ts).
export function startHomes() {
  worker.__homesTimer ??= setInterval(() => {
    try {
      const s = loadHomeSettings();
      const age = Date.now() - lastCheck();
      if (!s.paused && !worker.__homesRun && age >= (worker.__homesSoon ? SOONEST : s.everyMinutes * 60_000)) run();
      const read = Date.parse(sourceRows().get("sheet")?.checkedAt ?? "") || 0;
      if (s.sheet && (worker.__sheetSoon || Date.now() - read >= SHEET_EVERY)) void syncSheet();
    } catch (err) {
      console.error("homes:", err);
    }
  }, 30_000);
  worker.__homesTimer.unref();
}
