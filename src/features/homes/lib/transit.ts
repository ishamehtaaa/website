// Trips by bus, SkyTrain and SeaBus, worked out here from TransLink's own
// timetable. It's the weekday morning part of it, packed small (timetable.ts
// reads the real thing).
import { gunzipSync, gzipSync } from "node:zlib";
import { reach, snap, WALKING, type Streets } from "./streets.ts";

type Point = { lat: number; lon: number };

export type Timetable = {
  day: string; // the day it's for
  until: string; // the last day it covers
  routes: string[]; // "99", "Canada Line"
  stops: { lat: number; lon: number }[];
  // each hop from one stop to the next, the last to leave first. Times are seconds into the day
  leave: Int32Array;
  arrive: Int32Array;
  from: Uint16Array;
  to: Uint16Array;
  trip: Uint16Array;
  on: Uint8Array; // 1: can get on at `from`, 2: can get off at `to`
  tripRoute: Uint16Array;
  // walks between stops: the ones from stop i are walkFirst[i] to walkFirst[i + 1]
  walkFirst: Uint32Array;
  walkTo: Uint16Array;
  walkMetres: Uint16Array;
};

const LISTS = [
  ["leave", Int32Array],
  ["arrive", Int32Array],
  ["from", Uint16Array],
  ["to", Uint16Array],
  ["trip", Uint16Array],
  ["on", Uint8Array],
  ["tripRoute", Uint16Array],
  ["walkFirst", Uint32Array],
  ["walkTo", Uint16Array],
  ["walkMetres", Uint16Array],
] as const;

export function packTimetable(t: Timetable): Buffer {
  const head = Buffer.from(JSON.stringify({ day: t.day, until: t.until, routes: t.routes, stops: t.stops.map(s => [s.lat, s.lon]), sizes: LISTS.map(([k]) => t[k].length) }));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  return gzipSync(Buffer.concat([size, head, ...LISTS.map(([k]) => Buffer.from(t[k].buffer, t[k].byteOffset, t[k].byteLength))]), { level: 9 });
}

export function unpackTimetable(file: Buffer): Timetable {
  const b = gunzipSync(file);
  let at = 4 + b.readUInt32LE(0);
  const { day, until, routes, stops, sizes } = JSON.parse(b.subarray(4, at).toString());
  const lists = Object.fromEntries(
    LISTS.map(([k, List], i) => {
      const bytes = sizes[i] * List.BYTES_PER_ELEMENT;
      const list = new List(new Uint8Array(b.subarray(at, at + bytes)).buffer);
      at += bytes;
      return [k, list];
    }),
  );
  if (at !== b.length) throw new Error("the timetable file is cut short");
  return { day, until, routes, stops: stops.map(([lat, lon]: number[]) => ({ lat, lon })), ...lists } as Timetable;
}

// ---- trips ----

export const TO_STOP = 1600; // metres someone walks to a stop, 20 minutes
const BOARD = 60; // seconds to spare before it leaves
const CHANGING = 240; // seconds another one has to save to be worth changing for
// Trips are worked out for getting there by every 5 minutes of the morning.
// For each time from 8 to 10 the quickest that's there in the 15 minutes before
// counts, and the middle one of those is the usual trip, so one lucky or missed
// connection doesn't matter.
const EVERY = 5;
const EARLY = 15 / EVERY;
const BY = Array.from({ length: (10 * 60 - 7.75 * 60) / EVERY + 1 }, (_, i) => (7.75 * 60 + i * EVERY) * 60);

// Where each stop is on the street map.
export type StopSpots = Map<number, { stop: number; metres: number }[]>; // by point
export function placeStops(t: Timetable, s: Streets): StopSpots {
  const spots: StopSpots = new Map();
  t.stops.forEach((at, stop) => {
    const here = snap(s, at, "walk");
    if (here) spots.set(here.point, [...(spots.get(here.point) ?? []), { stop, metres: here.metres }]);
  });
  return spots;
}

// The stops in walking distance, and how many seconds away each is.
export function stopsNear(s: Streets, spots: StopSpots, at: Point, most = TO_STOP): Map<number, number> {
  const near = new Map<number, number>();
  for (const [point, metres] of reach(s, at, most)) {
    for (const { stop, metres: off } of spots.get(point) ?? []) near.set(stop, Math.min(near.get(stop) ?? Infinity, (metres + off) / WALKING));
  }
  return near;
}

// From every stop, for one time to be there by.
type Plan = {
  leave: Int32Array; // the latest anyone can be at the stop to ride there
  arrive: Int32Array; // when that gets there
  changes: Uint8Array;
  board: Int32Array; // the hop they get on for. -1: none
  off: Int32Array; // the hop they change after. -1: they walk the rest
};
export type Plans = { near: Map<number, number>; plans: Plan[] };

function plan(t: Timetable, near: Map<number, number>, by: number): Plan {
  const stops = t.stops.length;
  const leave = new Int32Array(stops).fill(-1);
  const arrive = new Int32Array(stops);
  const changes = new Uint8Array(stops);
  const board = new Int32Array(stops).fill(-1);
  const off = new Int32Array(stops).fill(-1);
  // staying on each bus: when it gets there, the changes after it, and where to get off
  const trips = t.tripRoute.length;
  const rideArrive = new Int32Array(trips);
  const rideChanges = new Uint8Array(trips);
  const rideOff = new Int32Array(trips).fill(-1);
  const rideWalks = new Uint8Array(trips); // 1: on foot from there
  for (let c = 0; c < t.leave.length; c++) {
    const got = t.arrive[c];
    if (got > by) continue;
    const trip = t.trip[c];
    if (t.on[c] & 2) {
      const to = t.to[c];
      const getOff = (there: number, more: number, walks: number) => {
        if (rideOff[trip] >= 0 && there + more * CHANGING >= rideArrive[trip] + rideChanges[trip] * CHANGING) return;
        rideArrive[trip] = there;
        rideChanges[trip] = more;
        rideOff[trip] = c;
        rideWalks[trip] = walks;
      };
      const walk = near.get(to);
      if (walk !== undefined && got + walk <= by) getOff(Math.ceil(got + walk), 0, 1);
      if (board[to] >= 0 && got <= leave[to]) getOff(arrive[to], changes[to] + 1, 0);
    }
    if (rideOff[trip] < 0 || !(t.on[c] & 1)) continue;
    const from = t.from[c];
    const ready = t.leave[c] - BOARD;
    const set = (stop: number, at: number) => {
      if (at <= leave[stop]) return;
      leave[stop] = at;
      arrive[stop] = rideArrive[trip];
      changes[stop] = rideChanges[trip];
      board[stop] = c;
      off[stop] = rideWalks[trip] ? -1 : rideOff[trip];
    };
    set(from, ready);
    for (let w = t.walkFirst[from]; w < t.walkFirst[from + 1]; w++) set(t.walkTo[w], Math.floor(ready - t.walkMetres[w] / WALKING));
  }
  return { leave, arrive, changes, board, off };
}

// Every stop's way to one place. Every home's trip there reads from this.
export function plansTo(t: Timetable, s: Streets, spots: StopSpots, place: Point): Plans {
  const near = stopsNear(s, spots, place);
  return { near, plans: near.size ? BY.map(by => plan(t, near, by)) : [] };
}

export type Ride = { minutes: number; routes: string[] };

// The usual trip from a home, given the stops it's near. null: there isn't one.
export function rideFrom(t: Timetable, { plans }: Plans, near: Map<number, number>): Ride | null {
  const trips = plans.map(p => {
    let seconds = Infinity;
    let least = Infinity;
    let stop = -1;
    for (const [s, walk] of near) {
      if (p.board[s] < 0) continue;
      const takes = p.arrive[s] - p.leave[s] + walk;
      const cost = takes + p.changes[s] * CHANGING;
      if (cost < least) {
        least = cost;
        seconds = takes;
        stop = s;
      }
    }
    return { seconds, least, stop, p };
  });
  const each = trips.slice(EARLY).map((_, i) => trips.slice(i, i + EARLY + 1).reduce((a, b) => (b.least < a.least ? b : a)));
  each.sort((a, b) => a.seconds - b.seconds);
  const usual = each[Math.floor(each.length / 2)];
  // it has to be there most of the morning
  if (!usual || usual.stop < 0) return null;
  const { board, off } = usual.p;
  const routes: string[] = [];
  for (let stop = usual.stop, n = 0; n < 8; n++) {
    const route = t.routes[t.tripRoute[t.trip[board[stop]]]];
    if (routes.at(-1) !== route) routes.push(route);
    if (off[stop] < 0) break;
    stop = t.to[off[stop]];
  }
  return { minutes: Math.round(usual.seconds / 60), routes };
}
