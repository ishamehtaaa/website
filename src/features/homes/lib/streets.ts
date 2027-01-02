// Walking and biking along real streets, all worked out here: the map is
// maps/streets.bin.gz, made by scripts/homes-streets.mjs.
import { gunzipSync } from "node:zlib";

const WALK = 1;
const BIKE = 2;
const BIKE_BACK = 4;
export type Way = "walk" | "bike";

export const WALKING = 1.3; // metres a second, 4.7 km/h
export const SPEED: Record<Way, number> = { walk: WALKING, bike: 4.5 }; // 16 km/h

type Point = { lat: number; lon: number };
export type Streets = {
  size: number;
  lat: Int32Array; // in 1e-5 degrees, smallest first
  lon: Int32Array;
  // edges out of point i are first[i] to first[i + 1]
  first: Uint32Array;
  to: Uint32Array;
  metres: Uint16Array;
  can: Uint8Array; // leaving along it, and coming back
  some: Uint8Array; // what any edge at the point allows
};

const flipped = (can: number) => (can & WALK) | (can & BIKE ? BIKE_BACK : 0) | (can & BIKE_BACK ? BIKE : 0);

export function readStreets(file: Buffer): Streets {
  const b = gunzipSync(file);
  const size = b.readUInt32LE(0);
  const edges = b.readUInt32LE(4);
  const lat = new Int32Array(size);
  const lon = new Int32Array(size);
  for (let i = 0; i < size; i++) {
    lat[i] = b.readInt32LE(8 + i * 4);
    lon[i] = b.readInt32LE(8 + size * 4 + i * 4);
  }
  const at = 8 + size * 8;
  const from = (i: number) => b.readUInt32LE(at + i * 4);
  const into = (i: number) => b.readUInt32LE(at + edges * 4 + i * 4);
  const first = new Uint32Array(size + 1);
  for (let i = 0; i < edges; i++) {
    first[from(i) + 1]++;
    first[into(i) + 1]++;
  }
  for (let i = 0; i < size; i++) first[i + 1] += first[i];
  const next = first.slice();
  const to = new Uint32Array(edges * 2);
  const metres = new Uint16Array(edges * 2);
  const can = new Uint8Array(edges * 2);
  const some = new Uint8Array(size);
  for (let i = 0; i < edges; i++) {
    const length = b.readUInt16LE(at + edges * 8 + i * 2);
    const allowed = b[at + edges * 10 + i];
    const add = (a: number, z: number, c: number) => {
      const spot = next[a]++;
      to[spot] = z;
      metres[spot] = length;
      can[spot] = c;
      some[a] |= c;
    };
    add(from(i), into(i), allowed);
    add(into(i), from(i), flipped(allowed));
  }
  return { size, lat, lon, first, to, metres, can, some };
}

// The closest point of the map that can be left that way, and how far off it
// is. null: nowhere near a street.
export function snap(s: Streets, at: Point, way: Way, within = 600): { point: number; metres: number } | null {
  const need = way === "walk" ? WALK : BIKE;
  const perLat = 1.112; // metres in 1e-5 degrees
  const perLon = 1.1132 * Math.cos((at.lat * Math.PI) / 180);
  const lat = at.lat * 1e5;
  const lon = at.lon * 1e5;
  let low = 0;
  let high = s.size;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (s.lat[mid] < lat) low = mid + 1;
    else high = mid;
  }
  let point = -1;
  let best = within;
  for (const step of [-1, 1]) {
    for (let i = step < 0 ? low - 1 : low; i >= 0 && i < s.size; i += step) {
      const up = Math.abs(s.lat[i] - lat) * perLat;
      if (up >= best) break;
      if (!(s.some[i] & need)) continue;
      const off = Math.hypot(up, (s.lon[i] - lon) * perLon);
      if (off < best) {
        best = off;
        point = i;
      }
    }
  }
  return point < 0 ? null : { point, metres: best };
}

const scratch = new WeakMap<Streets, Float64Array>(); // the shortest found so far, all Infinity between uses

// Visits every point within `most` metres of this one, nearest first, with how
// far it is going that way. Bikes can't ride back up a one-way street, so for
// them it's from there to here.
function spread(s: Streets, at: Point, way: Way, most: number, visit: (point: number, metres: number) => void) {
  const start = snap(s, at, way);
  if (!start) return;
  // leaving backwards along an edge means coming forwards along it
  const need = way === "walk" ? WALK : BIKE_BACK;
  let best = scratch.get(s);
  if (!best) scratch.set(s, (best = new Float64Array(s.size).fill(Infinity)));
  const touched = [start.point];
  best[start.point] = start.metres;
  // a binary heap of [metres, point]
  const far = [start.metres];
  const who = [start.point];
  while (who.length) {
    const point = who[0];
    const metres = far[0];
    const lastFar = far.pop()!;
    const lastWho = who.pop()!;
    const length = who.length;
    if (length) {
      let i = 0;
      for (;;) {
        let small = i * 2 + 1;
        if (small >= length) break;
        if (small + 1 < length && far[small + 1] < far[small]) small++;
        if (far[small] >= lastFar) break;
        far[i] = far[small];
        who[i] = who[small];
        i = small;
      }
      far[i] = lastFar;
      who[i] = lastWho;
    }
    if (metres > best[point]) continue; // a longer way to somewhere already done
    visit(point, metres);
    for (let e = s.first[point]; e < s.first[point + 1]; e++) {
      if (!(s.can[e] & need)) continue;
      const to = s.to[e];
      const next = metres + s.metres[e];
      if (next > most || next >= best[to]) continue;
      if (best[to] === Infinity) touched.push(to);
      best[to] = next;
      let i = far.length;
      for (; i; ) {
        const up = (i - 1) >> 1;
        if (far[up] <= next) break;
        far[i] = far[up];
        who[i] = who[up];
        i = up;
      }
      far[i] = next;
      who[i] = to;
    }
  }
  for (const p of touched) best[p] = Infinity;
}

// How many metres it is from each point nearby.
export function reach(s: Streets, at: Point, most: number): Map<number, number> {
  const found = new Map<number, number>();
  spread(s, at, "walk", most, (point, metres) => found.set(point, metres));
  return found;
}

const NO_WAY = 65_535;
export type Distances = { way: Way; metres: Uint16Array };

// The same from everywhere, for one place and a lot of homes.
export function distancesTo(s: Streets, at: Point, way: Way, most: number): Distances {
  const metres = new Uint16Array(s.size).fill(NO_WAY);
  spread(s, at, way, Math.min(most, NO_WAY - 1), (point, far) => (metres[point] = Math.round(far)));
  return { way, metres };
}

// Minutes from a home. null: too far, or no way there.
export function minutesFrom(s: Streets, { way, metres }: Distances, home: Point): number | null {
  const here = snap(s, home, way);
  if (!here || metres[here.point] === NO_WAY) return null;
  return Math.max(1, Math.round((metres[here.point] + here.metres) / SPEED[way] / 60));
}
