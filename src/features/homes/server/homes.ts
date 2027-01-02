import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq, gte, inArray, isNull, lt, lte, ne, or } from "drizzle-orm";
import { getDb, t } from "@/db";
import { fits, groupSame, comparer, type Compared } from "@/features/homes/lib/match";
import { reachIn, type Reach } from "@/features/homes/lib/contact";
import { addressIn, kmBetween, neighbourhood, wayFrom } from "@/features/homes/lib/places";
import { craigslistSearch, kijijiSearches, readCraigslistListing, readCraigslistSearch, readKijiji, readKijijiListing, readZumper, readZumperListing, zumperSearches, type Page } from "@/features/homes/lib/read";
import { inOrder, missingFrom, NO_GROUPS, questionsFor, readPosting, together, type Check, type Fact, type Missing, type Reading } from "@/features/homes/lib/reading";
import { longest, type Place, type Trip } from "@/features/homes/lib/trips";
import { isRough, passedOn, readSheet, roughly, sheetCsv, streetIn, type SheetNotes } from "@/features/homes/lib/sheet";
import { AVOIDS, BEST_BY, DEFAULTS, FEATURES, SOURCES, type Avoid, type Feature, type Found, type From, type HomeRules, type HomeSettings, type Source } from "@/features/homes/lib/types";
import { covers, FARTHEST, placeAt, VANCOUVER, withSearch } from "@/features/homes/lib/search";
import { filtersOf, NAME_LENGTH, readView, searchQuery, viewQuery, type Kept, type Search } from "@/features/homes/lib/view";
import { freeFrom, shortTerm } from "@/features/homes/lib/words";
import { lookUp } from "./address";
import { askAbout, canAsk, hashOf } from "./ask";
import { photoPrints } from "./home-photos";
import { keepTimetableFresh, listPlaces, tripsFor } from "./trips";
import { claudeError } from "@/server/claude";
import { HttpError, numberIn, optionalText, requiredText } from "@/server/http";

// The home finder: every so often, look at each listing site for homes that
// fit my settings, read the new ones, and pick out the best. Each posting is
// read by rule (lib/reading.ts). Goes gently: one
// page at a time with a pause between, only new listings are
// opened, and a site that says no is left alone for hours.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// listings' own pages read in one check. The other two already say most of it in
// their results, and turn away anyone who asks for a lot of pages
const OPEN_PER_CHECK: Record<Source, number> = { craigslist: 30, zumper: 6, kijiji: 6 };
const ASK_PER_CHECK = 15; // postings Claude is asked about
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

// What's set for every search, with one of them on top (the first, unless it's said).
export function loadHomeSettings(query = keptRows()[0].query): HomeSettings {
  const row = getDb().select().from(t.homeSettings).get();
  return withSearch({ ...DEFAULTS, ...row?.body }, keptView(query).search);
}

function listOf<T extends string>(value: unknown, allowed: readonly T[]): T[] {
  if (!Array.isArray(value)) throw new HttpError(400, "expected a list");
  return allowed.filter(a => value.includes(a));
}

// Whatever isn't sent stays as it was.
export function saveHomeSettings(changes: Record<string, unknown>): HomeRules {
  const old = loadHomeSettings();
  const input: Record<string, unknown> = { ...old, ...changes };
  const sheet = optionalText(input.sheet, 1000);
  if (sheet && !sheetCsv(sheet)) throw new HttpError(400, "that isn't a Google Sheets link");
  const words = Array.isArray(input.hideWords) ? input.hideWords : [];
  const next: HomeRules = {
    avoid: listOf(input.avoid, AVOIDS),
    hideWords: [...new Set(words.map(w => optionalText(w, 60)).filter(w => w !== null))].slice(0, 50),
    minPhotos: Math.round(numberIn(input.minPhotos, 1, 20, "photos")),
    sources: listOf(input.sources, SOURCES),
    everyMinutes: Math.round(numberIn(input.everyMinutes, 15, 1440, "minutes between checks")),
    bestBy: listOf(input.bestBy, BEST_BY),
    picks: Math.round(numberIn(input.picks, 1, 100, "best picks")),
    paused: input.paused === true,
    sheet,
  };
  if (!next.bestBy.length) throw new HttpError(400, "pick at least one thing that makes a home a best pick");
  getDb().insert(t.homeSettings).values({ id: 1, body: next }).onConflictDoUpdate({ target: t.homeSettings.id, set: { body: next } }).run();
  // look again soon with the new settings
  if (!next.paused) worker.__homesSoon = true;
  if (next.sheet !== old.sheet) worker.__sheetSoon = true;
  return next;
}

// ---- the searches I keep ----

// Oldest first. There's always one, so the page has something to look for.
function keptRows() {
  const rows = getDb().select().from(t.homeKept).orderBy(t.homeKept.id).all();
  return rows.length ? rows : [getDb().insert(t.homeKept).values({ name: DEFAULTS.place, query: searchQuery(DEFAULTS) }).returning().get()];
}
const keptView = (query: string) => readView(new URLSearchParams(query));

function keptName(value: unknown, id?: number): string {
  const name = requiredText(value, NAME_LENGTH, "a name");
  const taken = [...keptRows().filter(r => r.id !== id).map(r => r.name.toLowerCase())];
  if (taken.includes(name.toLowerCase())) throw new HttpError(400, `there's already one called ${name}`);
  return name;
}

// Everything it's set to, so no search depends on another.
function keptQuery(value: unknown): string {
  const v = keptView(requiredText(value, 5000, "a search"));
  if (v.search.place && !placeAt(v.search.place)) throw new HttpError(400, "that place isn't one I know around Vancouver");
  return viewQuery({ ...keptView(""), ...filtersOf(v), search: withSearch(DEFAULTS, v.search) }).slice(1);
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

export function dropSearch(id: number) {
  if (keptRows().every(r => r.id === id)) throw new HttpError(400, "it's the only one, so it has to stay");
  getDb().delete(t.homeKept).where(eq(t.homeKept.id, id)).run();
}

// ---- other people's searches ----

// The ones I keep, then the latest others that reach past them and each other.
function searches(): { all: HomeSettings[]; queries: string[]; kept: { id: number; query: string }[] } {
  const kept = keptRows();
  getDb().delete(t.homeSearches).where(lt(t.homeSearches.usedAt, new Date(Date.now() - REMEMBER).toISOString())).run();
  const rows = getDb().select().from(t.homeSearches).orderBy(desc(t.homeSearches.usedAt)).all()
    .map(r => ({ query: r.query, s: loadHomeSettings(r.query) }));
  const all: HomeSettings[] = [];
  for (const { query } of kept) {
    const s = loadHomeSettings(query);
    if (!all.some(a => covers(a, s))) all.push(s);
  }
  const most = all.length + OTHER_SEARCHES;
  for (const { s } of rows) if (all.length < most && !all.some(a => covers(a, s))) all.push(s);
  return { all, queries: rows.filter(r => all.some(a => covers(a, r.s))).map(r => r.query), kept };
}

// Notes a search that reaches past the ones always looked for, so the next check looks for it too.
// True until one has.
function remember(search: HomeSettings): boolean {
  const query = searchQuery(search);
  const old = getDb().select().from(t.homeSearches).where(eq(t.homeSearches.query, query)).get();
  const usedAt = now();
  getDb().insert(t.homeSearches).values({ query, usedAt }).onConflictDoUpdate({ target: t.homeSearches.query, set: { usedAt } }).run();
  if (!old) worker.__homesSoon = true;
  return !old?.searchedAt;
}

// ---- the page ----

// What a posting says, by rule, with Claude's answers where the rules couldn't
// tell. Kept until the posting changes, since the page asks every few seconds.
type Known = { l: Listing; said: string; reading: Reading };
const known = new Map<number, Known>();
function readingOf(l: Listing): Reading {
  const said = JSON.stringify([l.price, l.beds, l.baths, l.form, l.answers]);
  const old = known.get(l.id);
  if (old && old.said === said && old.l.body === l.body && old.l.title === l.title) return old.reading;
  // one from before its form was kept still has its extras
  const extras = Object.fromEntries(l.features.flatMap(f => (f === "ac" ? [] : [[f, { laundry: "suite", parking: "included", pets: "ok", furnished: "yes" }[f]]])));
  const reading = readPosting({ ...l, form: l.form ?? extras });
  if (l.answers && l.answers.of === hashOf(l)) {
    const answered = l.answers.facts.filter(f => reading.open.includes(f.topic));
    reading.facts = inOrder([...reading.facts, ...answered]);
    reading.open = reading.open.filter(topic => !answered.some(f => f.topic === topic));
  }
  if (known.size > 3000) known.clear();
  known.set(l.id, { l, said, reading });
  return reading;
}

// The posting with what its words say filled in, for matching it to a search.
// Only the rules count here, so a wrong guess of Claude's can't hide a home.
type Read = Listing & { reading: Reading; is: Avoid[] };
function read(l: Listing): Read {
  const reading = readingOf(l);
  const says = (topic: Fact["topic"], value: string) => reading.facts.some(f => f.topic === topic && f.value === value && f.by !== "claude");
  const also: Partial<Record<Feature, boolean>> = { laundry: says("laundry", "suite"), parking: says("parking", "included"), pets: says("pets", "ok"), furnished: says("furnished", "yes") };
  return {
    ...l,
    reading,
    // a date left out of the form is often in the words
    availableOn: l.availableOn ?? freeFrom(`${l.title}\n${l.body}`, l.firstSeen.slice(0, 10)),
    features: FEATURES.filter(f => l.features.includes(f) || also[f]),
    is: [...(says("kind", "basement") ? (["basement"] as const) : []), ...(reading.who.some(w => NO_GROUPS.includes(w.says)) ? (["nogroups"] as const) : [])],
  };
}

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
  facts: Fact[]; // what its postings say, and the words that say it
  who: Check[]; // who they will and won't rent to
  checks: Check[]; // worth checking
  missing: Missing[]; // what none of them say, or not clearly
  asks: string[]; // so what to ask
  trips: Trip[]; // to everyone's places
};

export type HomesState = {
  homes: HomeView[];
  settings: HomeSettings; // with this search on top
  kept: Kept[];
  looking: boolean; // nobody has searched this wide before, so more is on its way
  checkedAt: string | null;
  checking: boolean;
  sheet: string | null; // the link to it
  places: Place[]; // where people need to get to
  trouble: { source: From; error: string; waitUntil: string | null }[];
};

const sourceRows = () => new Map(getDb().select().from(t.homeSources).all().map(r => [r.source, r]));

// `id` is the kept search it starts from, `search` what's been changed since.
export function homesState(id: number | null, search: Search): HomesState {
  const named = keptRows();
  const s = withSearch(loadHomeSettings((named.find(k => k.id === id) ?? named[0]).query), search);
  // every check looks for these
  const always = named.filter(k => k.searchedAt).map(k => loadHomeSettings(k.query));
  const looking = !s.paused && !always.some(a => covers(a, s)) && remember(s);
  const sites = sourceRows();
  // a listing the site hasn't shown since this is no longer up. "": it's never been checked
  const upSince = (source: From) => {
    if (source === "sheet" && !s.sheet) return "9999"; // it's been taken off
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
  const wanted = (l: Read) => fits(l, s) && l.photos.length >= s.minPhotos;
  const up = and(inArray(col.source, s.sources), or(...s.sources.map(source => and(eq(col.source, source), gte(col.lastSeen, upSince(source))))));
  const all = getDb().select().from(col)
    .where(or(eq(col.mark, "saved"), eq(col.been, true), inSheet, inArray(col.url, [...linked]), and(up, eq(col.complete, true), gte(col.price, s.minRent), lte(col.price, s.maxRent))))
    .all()
    .map(read)
    .filter(l => keeps(l) || wanted(l));
  // the posting with the most photos speaks for its group
  all.sort((a, b) => b.photos.length - a.photos.length || Number(a.source === "sheet") - Number(b.source === "sheet") || a.id - b.id);
  // one posting saying it's short term is enough to drop the home
  const kept = groupSame(all).filter(g => g.some(keeps) || !g.some(l => shortTerm(l.title, l.body, l.firstSeen.slice(0, 10))));
  const places = listPlaces();
  const tripsOf = tripsFor(places);
  const twins = samePhotos(kept);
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
    const reading = together(posts.map(g => g.reading));
    // a row of the sheet can have no photos or rent, which doesn't count against it
    const twin = twins.get(group);
    const checks = twin ? [...reading.checks, { says: `the same photos are on another home ${Math.round(twin)} km away`, quote: null }] : reading.checks;
    const whole = { ...l, is: group.flatMap(g => g.is), price: Number.isFinite(price) ? price : s.minRent, beds, baths, availableOn, features };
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
      inSearch: group.some(wanted) || fits(whole, s),
      // a home my searches now leave out isn't looked for, so there's no telling
      gone: posts.length ? !posts.some(listed) && fitsAny(l, always) : !row,
      links: group
        .filter(g => g.url && (g.source !== "sheet" || !posts.some(p => p.url === g.url)))
        .map(g => ({ name: g.source === "sheet" ? new URL(g.url).hostname.replace(/^www\./, "") : g.source, url: g.url, price: g.price })),
      reach: reachIn(posts.map(p => `${p.title}\n${p.body}`).join("\n")),
      sheet: row?.sheet ?? null,
      called: row?.title ?? null,
      passed: passedOn(row?.sheet ?? null),
      facts: reading.facts,
      who: reading.who,
      checks,
      missing: posts.length ? missingFrom(reading.facts, posts.flatMap(g => g.reading.open)) : [],
      asks: posts.length ? questionsFor({ facts: reading.facts, checks, availableOn }) : [],
      // one that could be anywhere in the city has no trips to speak of
      trips: isRough(l) && l.lat === VANCOUVER_ROUGHLY.lat && l.lon === VANCOUVER_ROUGHLY.lon ? [] : tripsOf(l),
    };
  });
  // close means a short trip for everyone, once there's somewhere to get to
  const far = (h: (typeof found)[number]) => Math.min(longest(h.trips) ?? h.km, 9999);
  const compare = comparer(found.filter(h => h.inSearch && h.price > 0 && !h.gone && !h.passed && h.mark !== "hidden").map(h => ({ ...h, far: far(h) })), s.bestBy);
  const homes = found.map(h => {
    const compared = compare({ ...h, far: far(h) });
    const cheap = compared.usual !== null && h.price > 0 && h.price < compared.usual * TOO_CHEAP;
    return { ...h, ...compared, checks: cheap ? [{ says: "much cheaper than the others its size, so see it before paying anything", quote: null }, ...h.checks] : h.checks };
  });
  const checks = s.sources.map(src => sites.get(src)?.checkedAt).filter(c => c != null);
  return {
    homes,
    settings: s,
    kept: named.map(({ id, name, query }) => {
      const { place, lat, lon, radiusKm, minRent, maxRent, minBeds, minBaths, moveIn } = loadHomeSettings(query);
      return { id, name, search: { place, lat, lon, radiusKm, minRent, maxRent, minBeds, minBaths, moveIn }, filters: filtersOf(keptView(query)) };
    }),
    looking,
    checkedAt: checks.sort().at(-1) ?? null,
    checking: !!worker.__homesRun,
    sheet: s.sheet,
    places,
    trouble: [...s.sources, ...(s.sheet ? (["sheet"] as const) : [])].flatMap(source => {
      const r = sites.get(source);
      return r?.error ? [{ source, error: r.error, waitUntil: r.waitUntil }] : [];
    }),
  };
}

const TOO_CHEAP = 0.6; // of the usual rent
// Two or more of the same photos on homes that aren't near each other is how
// a made-up listing looks. How far the nearest such home is, by group.
function samePhotos(groups: Read[][]): Map<Read[], number> {
  const by = new Map<string, Read[][]>();
  for (const group of groups) {
    for (const print of new Set(group.flatMap(g => g.prints ?? []))) {
      // a nearly blank picture looks like any other
      const bits = BigInt(`0x${print}`).toString(2).replaceAll("0", "").length;
      if (bits >= 12 && bits <= 52) by.set(print, [...(by.get(print) ?? []), group]);
    }
  }
  const shared = new Map<Read[], Map<Read[], number>>();
  for (const same of by.values()) for (const a of same) for (const b of same) if (a !== b) shared.set(a, (shared.get(a) ?? new Map()).set(b, (shared.get(a)?.get(b) ?? 0) + 1));
  return new Map(
    [...shared].flatMap(([a, others]) => {
      const km = [...others].filter(([, n]) => n >= 2).map(([b]) => kmBetween(a[0], b[0])).filter(k => k >= 3);
      return km.length ? [[a, Math.min(...km)] as const] : [];
    }),
  );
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
  const html = await res.text();
  // a page that wants to see a browser run its script first
  if (html.length < 20_000 && /\/_fs-ch-|challenge-platform|captcha/i.test(html)) throw new TurnedAway("turned this server away (it wants to see a browser)");
  return html;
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
        continue;
      }
      const price = l.price && Math.round(l.price);
      // one that was changed gets its own page read again
      const changed = old.full && (old.title !== l.title || old.price !== price);
      const again = changed ? { full: false, openTries: 0 } : {};
      if (l.complete) {
        // its own page had all the words. The results only have the start of them
        const { body, availableOn, ...rest } = l;
        const words = old.full ? (availableOn ? { availableOn } : {}) : { body, availableOn };
        tx.update(t.homeListings).set({ ...rest, ...words, ...again, price, lastSeen: at }).where(key).run();
      } else {
        // the rest came from its own page
        tx.update(t.homeListings).set({ title: l.title, price, url: l.url, ...again, lastSeen: at }).where(key).run();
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
    await openListings(source, wanted, new Set(found.map(l => l.sourceId)));
  } catch (err) {
    noteTrouble(source, err);
  }
}

const PAGES: Record<Source, (html: string, l: Listing) => Page> = {
  craigslist: html => readCraigslistListing(html, vancouverToday()),
  zumper: (html, l) => readZumperListing(html, l.sourceId),
  kijiji: (html, l) => readKijijiListing(html, l.sourceId),
};

// Each new listing that fits has its own page opened, once. Craigslist's
// results have no photos, and the others cut the description short.
async function openListings(source: Source, wanted: HomeSettings[], live: Set<string>) {
  if ((shut.get(source) ?? 0) > Date.now()) return;
  const linked = sheetLinks();
  const rows = getDb().select().from(t.homeListings)
    .where(and(eq(t.homeListings.source, source), eq(t.homeListings.full, false))).all()
    .filter(l => live.has(l.sourceId) && l.openTries < MAX_TRIES && l.mark !== "hidden" && (fitsAny(l, wanted) || linked.has(l.url)))
    // ones that don't show until they've been read go first, then the newest
    .sort((a, b) => Number(a.complete) - Number(b.complete) || b.firstSeen.localeCompare(a.firstSeen))
    .slice(0, OPEN_PER_CHECK[source]);
  for (const l of rows) {
    const set = (values: Partial<Listing>) => getDb().update(t.homeListings).set(values).where(eq(t.homeListings.id, l.id)).run();
    await pause();
    try {
      set({ ...PAGES[source](await page(l.url), l), full: true, openTries: 0 });
    } catch (err) {
      if (err instanceof TurnedAway) {
        // craigslist is nothing without its pages. The others' results still do
        if (source === "craigslist") throw err;
        shut.set(source, Date.now() + LEAVE_ALONE);
        console.error(`homes: ${source} won't open its listings for now`);
        return;
      }
      set({ openTries: err instanceof Gone ? MAX_TRIES : l.openTries + 1 });
      if (!(err instanceof Gone)) console.error(`homes: couldn't read ${l.url}:`, err);
    }
  }
}
const shut = new Map<Source, number>(); // sites that turned us away from a listing, until when
const vancouverToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });

// The very last step: what the rules couldn't tell from a posting, in the
// searches I keep. Without Claude the page just says it isn't clear.
async function askTheRest(kept: HomeSettings[], since: string) {
  if (!canAsk()) return;
  const perDay = Number(process.env.HOMES_READS_PER_DAY) || 40;
  const rows = getDb().select().from(t.homeListings).where(and(ne(t.homeListings.source, "sheet"), eq(t.homeListings.complete, true))).all();
  const dayAgo = new Date(Date.now() - DAY).toISOString();
  let left = Math.min(ASK_PER_CHECK, perDay - rows.filter(l => l.answers && l.answers.at > dayAgo).length);
  const answered = new Map(rows.flatMap(l => (l.answers && !l.answers.tries ? [[l.answers.of, l.answers] as const] : [])));
  const ask = rows
    .filter(l => l.full && l.mark !== "hidden" && (l.mark === "saved" || l.lastSeen >= since) && fitsAny(read(l), kept))
    .sort((a, b) => Number(b.mark === "saved") - Number(a.mark === "saved") || b.firstSeen.localeCompare(a.firstSeen));
  for (const l of ask) {
    const of = hashOf(l);
    const old = l.answers?.of === of ? l.answers : null;
    if (old && (!old.tries || old.tries >= MAX_TRIES)) continue;
    const { open } = readPosting(l);
    if (!open.length) continue;
    const save = (answers: NonNullable<Listing["answers"]>) => void getDb().update(t.homeListings).set({ answers }).where(eq(t.homeListings.id, l.id)).run();
    // the same words posted twice are only asked about once
    const same = answered.get(of);
    if (same) {
      save({ ...same, at: "" });
      continue;
    }
    if (left-- <= 0) return;
    try {
      const answers = { of, facts: await askAbout(l, open), tries: 0, at: now() };
      save(answers);
      answered.set(of, answers);
    } catch (err) {
      console.error(`homes: couldn't ask about ${l.url}:`, claudeError(err));
      // it's Claude that's out, not this posting, so leave the rest for next time
      if (err instanceof Anthropic.APIError && !(err instanceof Anthropic.BadRequestError)) return;
      save({ of, facts: [], tries: (old?.tries ?? 0) + 1, at: now() });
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
  const rows = readSheet(csv, vancouverToday());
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
        const found = await lookUp(street);
        spot = found && { lat: found.lat, lon: found.lon };
      } catch (err) {
        console.error("homes: couldn't look up an address:", err);
        return; // the rest wait for the next read
      }
      await new Promise(r => setTimeout(r, 300));
    }
    getDb().update(col).set({ ...spot, openTries: 1 }).where(eq(col.id, l.id)).run();
  }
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
  await askTheRest(kept.map(k => loadHomeSettings(k.query)), started);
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
      keepTimetableFresh();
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
