import "server-only";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { eq } from "drizzle-orm";
import { dbPath, getDb, t } from "@/db";
import { distancesTo, minutesFrom, readStreets, type Distances, type Streets } from "@/features/homes/lib/streets";
import { readTimetable } from "@/features/homes/lib/timetable";
import { packTimetable, placeStops, plansTo, rideFrom, stopsNear, unpackTimetable, type Plans, type StopSpots, type Timetable } from "@/features/homes/lib/transit";
import { GET_BY, MOST_PLACES, type GetBy, type Place, type Trip } from "@/features/homes/lib/trips";
import { HttpError, requiredText } from "@/server/http";
import { findSpot } from "./address";

// How long it takes to get from each home to where people need to be. It's all
// worked out here, from a street map and a timetable on disk, so there's no
// service to pay for, run out of or wait on. A fresh timetable comes from
// TransLink every week, and if that fails the last good one stays.

const DAY = 86_400_000;
const TIMETABLE = "https://gtfs-static.translink.ca/gtfs/google_transit.zip";
const FRESH = 7 * DAY;
const MAPS = path.join(process.cwd(), "src", "features", "homes", "maps");
const WALK_MOST = 8000; // metres
const BIKE_MOST = 30_000;

type Point = { lat: number; lon: number };
type Engine = {
  streets: Streets;
  table: Timetable;
  spots: StopSpots;
  places: Map<string, { plans: Plans; walk: Distances; bike: Distances }>;
  homes: Map<string, Map<string, Omit<Trip, "id" | "minutes">>>; // by home, then by place
};
// on globalThis, like the checks (homes.ts)
const shared = globalThis as unknown as { __homesTrips?: Engine; __homesTimetable?: Promise<void>; __homesTimetableTried?: number };

const newest = () => path.join(path.dirname(dbPath()), "homes-timetable.bin.gz");

function engine(): Engine {
  if (shared.__homesTrips) return shared.__homesTrips;
  const streets = readStreets(fs.readFileSync(path.join(MAPS, "streets.bin.gz")));
  const shipped = () => unpackTimetable(fs.readFileSync(path.join(MAPS, "timetable.bin.gz")));
  let table: Timetable;
  try {
    table = unpackTimetable(fs.readFileSync(newest()));
  } catch {
    table = shipped(); // none yet, or it's damaged
  }
  return (shared.__homesTrips = { streets, table, spots: placeStops(table, streets), places: new Map(), homes: new Map() });
}

const keyOf = (p: Point) => `${p.lat},${p.lon}`;

// Trips from one home to every place.
function tripsFrom(home: Point, places: Place[]): Trip[] {
  const e = engine();
  let known = e.homes.get(keyOf(home));
  if (!known) e.homes.set(keyOf(home), (known = new Map()));
  let near: Map<number, number> | null = null;
  return places.flatMap((place): Trip[] => {
    if (!place.point) return [];
    const key = keyOf(place.point);
    let trip = known.get(key);
    if (!trip) {
      let to = e.places.get(key);
      if (!to) e.places.set(key, (to = { plans: plansTo(e.table, e.streets, e.spots, place.point), walk: distancesTo(e.streets, place.point, "walk", WALK_MOST), bike: distancesTo(e.streets, place.point, "bike", BIKE_MOST) }));
      near ??= stopsNear(e.streets, e.spots, home);
      const ride = rideFrom(e.table, to.plans, near);
      const walk = minutesFrom(e.streets, to.walk, home);
      // next door, nobody waits for a bus
      const walks = walk !== null && (!ride || walk <= ride.minutes);
      trip = { each: { transit: walks ? walk : (ride?.minutes ?? null), bike: minutesFrom(e.streets, to.bike, home), walk }, routes: walks ? [] : (ride?.routes ?? []) };
      known.set(key, trip);
    }
    return [{ id: place.id, minutes: trip.each[place.by], ...trip }];
  });
}

// The homes page has to open whatever happens here.
export function tripsFor(places: Place[]): (home: Point) => Trip[] {
  if (!places.length) return () => [];
  let broken = false;
  // forget the places nobody goes to any more
  const wanted = new Set(places.flatMap(p => (p.point ? [keyOf(p.point)] : [])));
  for (const key of shared.__homesTrips?.places.keys() ?? []) if (!wanted.has(key)) shared.__homesTrips!.places.delete(key);
  return home => {
    if (broken) return [];
    try {
      return tripsFrom(home, places);
    } catch (err) {
      broken = true;
      console.error("homes: couldn't work out the trips:", err);
      return [];
    }
  };
}

// ---- the timetable ----

async function fetchTimetable() {
  const zip = `${newest()}.zip`;
  const next = `${newest()}.new`;
  try {
    const res = await fetch(TIMETABLE, { signal: AbortSignal.timeout(10 * 60_000) });
    if (!res.ok || !res.body) throw new Error(`answered with an error (${res.status})`);
    await pipeline(Readable.fromWeb(res.body as ReadableStream), fs.createWriteStream(zip));
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });
    const table = await readTimetable(zip, engine().streets, today);
    fs.writeFileSync(next, packTimetable(table));
    unpackTimetable(fs.readFileSync(next)); // it has to read back before it replaces the last one
    fs.renameSync(next, newest());
    shared.__homesTrips = undefined;
    console.log(`homes: new timetable for ${table.day}, ${table.leave.length} hops`);
  } finally {
    fs.rmSync(zip, { force: true });
    fs.rmSync(next, { force: true });
  }
}

// Once a week, and no more than every 6 hours when it isn't working.
export function keepTimetableFresh() {
  const age = Date.now() - (fs.statSync(newest(), { throwIfNoEntry: false })?.mtimeMs ?? 0);
  if (age < FRESH || shared.__homesTimetable || Date.now() - (shared.__homesTimetableTried ?? 0) < DAY / 4) return;
  shared.__homesTimetableTried = Date.now();
  shared.__homesTimetable = fetchTimetable()
    .catch(err => console.error("homes: the timetable didn't update:", err))
    .finally(() => (shared.__homesTimetable = undefined));
}

// ---- the places ----

export const listPlaces = (): Place[] =>
  getDb().select().from(t.homePlaces).orderBy(t.homePlaces.id).all().map(({ lat, lon, ...p }) => ({ ...p, point: { lat, lon } }));

async function readPlace(input: Record<string, unknown>, old?: Place) {
  const has = (k: string) => input[k] !== undefined || !old;
  const by = has("by") ? GET_BY.find(b => b === input.by) : old!.by;
  if (!by) throw new HttpError(400, "by transit, bike or walking?");
  const typed = has("place") ? requiredText(input.place, 1000, "an address") : null;
  const spot = typed
    ? await findSpot(typed).catch(() => {
        throw new HttpError(503, "the address finder isn't answering, try again in a minute");
      })
    : null;
  if (typed && !spot) throw new HttpError(400, "couldn't find that around Vancouver. Try a street address, or a full Google Maps link");
  return {
    who: has("who") ? requiredText(input.who, 30, "a name") : old!.who,
    what: has("what") ? requiredText(input.what, 30, "what it is") : old!.what,
    by: by as GetBy,
    ...(spot && { place: spot.name, lat: spot.lat, lon: spot.lon }),
  };
}

export async function addPlace(input: Record<string, unknown>): Promise<{ id: number; place: string }> {
  const { place, lat, lon, ...rest } = await readPlace(input);
  if (getDb().select().from(t.homePlaces).all().length >= MOST_PLACES) throw new HttpError(400, `${MOST_PLACES} places is the most it keeps. Remove one first`);
  return getDb().insert(t.homePlaces).values({ ...rest, place: place!, lat: lat!, lon: lon! }).returning({ id: t.homePlaces.id, place: t.homePlaces.place }).get();
}

export async function changePlace(id: number, input: Record<string, unknown>): Promise<{ place: string | null }> {
  const old = listPlaces().find(p => p.id === id);
  if (!old) throw new HttpError(404, "that place was removed");
  const next = await readPlace(input, old);
  getDb().update(t.homePlaces).set(next).where(eq(t.homePlaces.id, id)).run();
  return { place: next.place ?? null }; // only when it moved
}

export const dropPlace = (id: number) => void getDb().delete(t.homePlaces).where(eq(t.homePlaces.id, id)).run();
