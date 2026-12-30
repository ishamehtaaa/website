import "server-only";
import { and, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { getDb, t } from "@/db";
import { fits, groupSame, hasMusts } from "@/homes/match";
import { addressIn, findPlace, kmBetween, neighbourhood, wayFrom } from "@/homes/places";
import { craigslistSearch, kijijiSearches, readCraigslistListing, readCraigslistSearch, readKijiji, readZumper, zumperSearches } from "@/homes/read";
import { DEFAULTS, FEATURES, SOURCES, type Feature, type Found, type HomeSettings, type Source } from "@/homes/types";
import { HttpError, numberIn, optionalText, requiredText } from "./http";
import { ratePhotos, ratingEnabled } from "./home-photos";

// The home finder: every so often, look at each listing site for homes that
// fit my settings, read the new ones, and have Claude rate their photos. Goes
// gently: one page at a time with a pause between, only new listings are
// opened, and a site that says no is left alone for hours.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OPEN_PER_CHECK = 30; // listings' own pages read in one check
const MAX_TRIES = 3; // at opening a listing, or rating its photos
const LEAVE_ALONE = 6 * HOUR; // after a site turns us away
const SOONEST = 2 * 60_000; // between checks, however often I press the button
const ZUMPER_PAGES = 4; // per number of bedrooms
// Kijiji's pages only hold its newest, so an older listing drops off them
// while it's still up. The other two show everything that fits.
const KEEP: Record<Source, number> = { craigslist: 0, zumper: 0, kijiji: 7 * DAY };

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

export function saveHomeSettings(input: Record<string, unknown>): HomeSettings {
  const old = loadHomeSettings();
  const place = requiredText(input.place, 1000, "a place");
  const at = place === old.place ? old : findPlace(place);
  if (!at) throw new HttpError(400, "I don't know that place. Pick one from the list, or paste a Google Maps link or a point like 49.27, -123.12");
  if (kmBetween(at, { lat: 49.2827, lon: -123.1207 }) > 50) throw new HttpError(400, "that's outside Greater Vancouver, which is all this looks at");
  const moveIn = optionalText(input.moveIn, 10);
  if (moveIn && (!/^\d{4}-\d\d-\d\d$/.test(moveIn) || Number.isNaN(Date.parse(moveIn)))) throw new HttpError(400, "that move-in date isn't a date");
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
    minPhotoScore: numberIn(input.minPhotoScore, 0, 10, "the photo score"),
    sources: listOf(input.sources, SOURCES),
    everyMinutes: Math.round(numberIn(input.everyMinutes, 15, 1440, "minutes between checks")),
    ratingsPerDay: Math.round(numberIn(input.ratingsPerDay, 0, 500, "ratings a day")),
    paused: input.paused === true,
  };
  if (next.minRent > next.maxRent) throw new HttpError(400, "the lowest rent is more than the highest");
  const both = next.must.find(f => next.avoid.includes(f));
  if (both) throw new HttpError(400, `${both} can't be both a must and a no`);
  getDb().insert(t.homeSettings).values({ id: 1, body: next }).onConflictDoUpdate({ target: t.homeSettings.id, set: { body: next } }).run();
  // look again soon with the new settings
  if (!next.paused) worker.__homesSoon = true;
  return next;
}

// ---- the page ----

export type HomeView = {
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
  // from the middle of the search. null when that's kept from who's looking
  km: number | null;
  way: string | null; // "southwest"
  hood: string; // "Kerrisdale"
  address: string | null; // whatever else the posting says
  availableOn: string | null;
  features: Feature[];
  photos: string[]; // best first
  photoScore: number | null;
  photoNote: string | null;
  mark: "saved" | "hidden" | null;
  firstSeen: string;
  isNew: boolean; // first seen in the last day
  gone: boolean; // no longer listed (only saved ones stay on the page)
  links: { source: Source; url: string }[];
};

export type HomesState = {
  homes: HomeView[];
  waiting: number; // fit so far, photos not rated yet
  settings: HomeSettings;
  checkedAt: string | null;
  checking: boolean;
  trouble: { source: Source; error: string; waitUntil: string | null }[];
  rating: boolean; // Claude can look at photos
};

const sourceRows = () => new Map(getDb().select().from(t.homeSources).all().map(r => [r.source, r]));

export function homesState(): HomesState {
  const s = loadHomeSettings();
  const sites = sourceRows();
  const listed = (l: Listing) => {
    const okAt = sites.get(l.source)?.okAt;
    return !okAt || Date.parse(l.lastSeen) >= Date.parse(okAt) - KEEP[l.source];
  };
  const rating = ratingEnabled();
  let waiting = 0;
  const all = getDb().select().from(t.homeListings).all().filter(l => {
    if (l.mark === "saved") return true; // whatever else changes
    if (!s.sources.includes(l.source) || !listed(l) || !fits(l, s)) return false;
    if (!l.complete) {
      if (l.openTries < MAX_TRIES) waiting++;
      return false;
    }
    if (!hasMusts(l, s) || l.photos.length < s.minPhotos) return false;
    if (l.photoScore !== null) return l.photoScore >= s.minPhotoScore;
    if (rating && l.photoTries < MAX_TRIES) waiting++;
    return true;
  });
  // the posting with the best photos speaks for its group
  all.sort((a, b) => (b.photoScore ?? -1) - (a.photoScore ?? -1) || b.photos.length - a.photos.length || a.id - b.id);
  const homes = groupSame(all).map((group): HomeView => {
    const [l] = group;
    const hood = neighbourhood(l);
    const best = (l.photoBest ?? []).filter(i => i < l.photos.length);
    const marks = group.map(g => g.mark);
    return {
      id: l.id,
      ids: group.map(g => g.id),
      title: l.title,
      price: l.price ?? 0,
      beds: l.beds,
      baths: l.baths,
      sqft: l.sqft,
      lat: l.lat,
      lon: l.lon,
      rough: [l.lat, l.lon].every(n => Number(n.toFixed(2)) === n),
      km: kmBetween(l, s),
      way: wayFrom(s, l),
      hood,
      address: addressIn(l.area, hood),
      availableOn: l.availableOn,
      features: l.features,
      photos: [...best.map(i => l.photos[i]), ...l.photos.filter((_, i) => !best.includes(i))],
      photoScore: l.photoScore,
      photoNote: l.photoNote,
      mark: marks.includes("saved") ? "saved" : marks.includes("hidden") ? "hidden" : null,
      firstSeen: group.map(g => g.firstSeen).sort()[0],
      isNew: group.every(g => Date.now() - Date.parse(g.firstSeen) < DAY),
      // a home my settings now leave out isn't looked for, so there's no telling
      gone: !group.some(listed) && fits(l, s),
      links: group.map(g => ({ source: g.source, url: g.url })),
    };
  });
  const checks = s.sources.map(src => sites.get(src)?.checkedAt).filter(c => c != null);
  return {
    homes,
    waiting,
    settings: s,
    checkedAt: checks.sort().at(-1) ?? null,
    checking: !!worker.__homesRun,
    trouble: s.sources.flatMap(source => {
      const r = sites.get(source);
      return r?.error ? [{ source, error: r.error, waitUntil: r.waitUntil }] : [];
    }),
    rating,
  };
}

export function markHomes(ids: unknown, mark: unknown) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every(Number.isSafeInteger)) throw new HttpError(400, "which home?");
  if (mark !== null && mark !== "saved" && mark !== "hidden") throw new HttpError(400, "expected saved, hidden or nothing");
  getDb().update(t.homeListings).set({ mark }).where(inArray(t.homeListings.id, ids)).run();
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

async function search(source: Source, s: HomeSettings): Promise<Found[]> {
  if (source === "craigslist") return readCraigslistSearch(await page(craigslistSearch(s)));
  const all = new Map<string, Found>();
  const add = (list: Found[]) => {
    const before = all.size;
    for (const l of list) if (!all.has(l.sourceId)) all.set(l.sourceId, l);
    return all.size > before;
  };
  if (source === "kijiji") {
    for (const url of kijijiSearches(s)) {
      if (all.size) await pause();
      add(readKijiji(await page(url)));
    }
  } else {
    for (const url of zumperSearches(s)) {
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

function store(found: Found[], s: HomeSettings) {
  const at = now();
  getDb().transaction(tx => {
    for (const l of found) {
      const key = and(eq(t.homeListings.source, l.source), eq(t.homeListings.sourceId, l.sourceId));
      const old = tx.select().from(t.homeListings).where(key).get();
      if (!old) {
        if (fits(l, s)) tx.insert(t.homeListings).values({ ...l, price: l.price && Math.round(l.price), firstSeen: at, lastSeen: at }).run();
      } else if (l.complete) {
        // new photos need another look
        const same = JSON.stringify(old.photos) === JSON.stringify(l.photos);
        tx.update(t.homeListings)
          .set({ ...l, price: l.price && Math.round(l.price), lastSeen: at, ...(same ? {} : { photoScore: null, photoBest: null, photoNote: null, photoTries: 0 }) })
          .where(key)
          .run();
      } else {
        // the rest came from its own page
        tx.update(t.homeListings).set({ title: l.title, price: l.price, url: l.url, lastSeen: at }).where(key).run();
      }
    }
  });
}

const note = (source: Source, set: Partial<typeof t.homeSources.$inferInsert>) =>
  getDb().insert(t.homeSources).values({ source, ...set }).onConflictDoUpdate({ target: t.homeSources.source, set }).run();

// What went wrong, for the page. A site that turned us away gets left alone.
function noteTrouble(source: Source, err: unknown) {
  const error = err instanceof Error ? err.message : "something went wrong";
  console.error(`homes: ${source}: ${error}`);
  note(source, { error, waitUntil: err instanceof TurnedAway ? new Date(Date.now() + LEAVE_ALONE).toISOString() : null });
}

async function checkSource(source: Source, s: HomeSettings) {
  const wait = sourceRows().get(source)?.waitUntil;
  if (wait && wait > now()) return;
  // everything this check sees is stamped after this
  const started = now();
  note(source, { checkedAt: started });
  try {
    const found = await search(source, s);
    store(found, s);
    note(source, { okAt: started, error: null, waitUntil: null });
    console.log(`homes: ${source}: ${found.length} listings, ${found.filter(l => fits(l, s)).length} fit`);
    if (source === "craigslist") await openListings(s, new Set(found.map(l => l.sourceId)));
  } catch (err) {
    noteTrouble(source, err);
  }
}

// Craigslist's search has no photos, so each new listing that fits is opened, once.
async function openListings(s: HomeSettings, live: Set<string>) {
  const rows = getDb().select().from(t.homeListings)
    .where(and(eq(t.homeListings.source, "craigslist"), eq(t.homeListings.complete, false))).all()
    .filter(l => live.has(l.sourceId) && l.openTries < MAX_TRIES && l.mark !== "hidden" && fits(l, s))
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

async function rateNew(s: HomeSettings) {
  if (!ratingEnabled()) return;
  const since = new Date(Date.now() - DAY).toISOString();
  const used = getDb().select({ id: t.homeListings.id }).from(t.homeListings).where(and(isNotNull(t.homeListings.photoAt), gte(t.homeListings.photoAt, since))).all().length;
  const rows = getDb().select().from(t.homeListings).where(eq(t.homeListings.complete, true)).all()
    .filter(l => l.photoScore === null && l.photoTries < MAX_TRIES && l.mark !== "hidden" && s.sources.includes(l.source))
    .filter(l => fits(l, s) && hasMusts(l, s) && l.photos.length >= s.minPhotos)
    .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))
    .slice(0, Math.max(0, s.ratingsPerDay - used));
  for (const l of rows) {
    const set = (values: Partial<Listing>) => getDb().update(t.homeListings).set(values).where(eq(t.homeListings.id, l.id)).run();
    set({ photoAt: now(), photoTries: l.photoTries + 1 });
    try {
      const r = await ratePhotos(l.photos);
      set({ photoScore: r.score, photoBest: r.best, photoNote: r.note });
    } catch (err) {
      console.error(`homes: couldn't rate the photos of ${l.url}:`, err);
    }
  }
}

async function check() {
  const s = loadHomeSettings();
  // different sites, so they can go at once
  await Promise.all(s.sources.map(source => checkSource(source, s)));
  await rateNew(s);
}

// ---- when ----

// One check at a time in the process, on globalThis so dev reloads share it.
const worker = globalThis as unknown as {
  __homesRun?: Promise<void>;
  __homesTimer?: ReturnType<typeof setInterval>;
  __homesSoon?: boolean;
};

const lastCheck = () => Math.max(0, ...[...sourceRows().values()].map(r => Date.parse(r.checkedAt ?? "") || 0));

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
    } catch (err) {
      console.error("homes:", err);
    }
  }, 30_000);
  worker.__homesTimer.unref();
}
