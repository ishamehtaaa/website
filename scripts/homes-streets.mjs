// Makes the street map the home finder walks and bikes on
// (src/features/homes/maps/streets.bin.gz) out of OpenStreetMap. Streets hardly
// change, so it's only run by hand:
//   curl -o /tmp/vancouver.osm.pbf https://download.bbbike.org/osm/bbbike/Vancouver/Vancouver.osm.pbf
//   node scripts/homes-streets.mjs /tmp/vancouver.osm.pbf
// Map data © OpenStreetMap contributors, ODbL.
import fs from "node:fs";
import zlib from "node:zlib";

const OUT = new URL("../src/features/homes/maps/streets.bin.gz", import.meta.url);
const BOX = { south: 49.0, north: 49.42, west: -123.3, east: -122.6 };
const LONGEST = 120; // metres between points, so a home is never far from one

// what an edge allows, each way along it
const WALK = 1;
const BIKE = 2;
const BIKE_BACK = 4;

// ---- protobuf, as much as OpenStreetMap's files use ----

function* fields(buf) {
  let at = 0;
  const varint = () => {
    let n = 0;
    let scale = 1;
    for (;;) {
      const b = buf[at++];
      n += (b & 127) * scale;
      if (b < 128) return n;
      scale *= 128;
    }
  };
  while (at < buf.length) {
    const tag = varint();
    const kind = tag & 7;
    if (kind === 0) yield [tag >>> 3, varint()];
    else if (kind === 2) {
      const size = varint();
      yield [tag >>> 3, buf.subarray(at, (at += size))];
    } else at += kind === 1 ? 8 : 4;
  }
}
function numbers(buf, signed) {
  const out = [];
  let n = 0;
  let scale = 1;
  for (const b of buf) {
    n += (b & 127) * scale;
    if (b < 128) {
      out.push(signed ? (n % 2 ? -(n + 1) / 2 : n / 2) : n);
      n = 0;
      scale = 1;
    } else scale *= 128;
  }
  return out;
}
const running = list => {
  let n = 0;
  return list.map(d => (n += d));
};

function* blocks(file) {
  for (let at = 0; at < file.length; ) {
    const size = file.readUInt32BE(at);
    const head = Object.fromEntries(fields(file.subarray(at + 4, at + 4 + size)));
    at += 4 + size;
    const blob = Object.fromEntries(fields(file.subarray(at, (at += head[3]))));
    if (head[1].toString() === "OSMData") yield blob[3] ? zlib.inflateSync(blob[3]) : blob[1];
  }
}

// ---- what can be walked and biked ----

const CARS = /^(motorway|trunk)(_link)?$/;
const NOT_ROADS = /^(construction|proposed|planned|abandoned|razed|raceway|bus_guideway|busway|escape|elevator|rest_area|services|no)$/;
const YES = /^(yes|designated|permissive|official|destination)$/;

function allows(t) {
  const road = t.highway;
  if (!road || NOT_ROADS.test(road) || t.area === "yes") return 0;
  const shut = /^(no|private)$/.test(t.access ?? "");
  const walk = YES.test(t.foot ?? "") || (!shut && !/^(no|private|use_sidepath)$/.test(t.foot ?? "") && (!CARS.test(road) || /^(both|left|right|yes)$/.test(t.sidewalk ?? "")));
  const bike =
    road !== "steps" &&
    (YES.test(t.bicycle ?? "") || (!shut && !/^(no|private|dismount|use_sidepath)$/.test(t.bicycle ?? "") && !CARS.test(road) && !/^(footway|pedestrian|corridor|platform|bridleway)$/.test(road)));
  const oneWay = (/^(yes|1|true)$/.test(t.oneway ?? "") || t.junction === "roundabout") && t["oneway:bicycle"] !== "no" && !/opposite/.test(`${t.cycleway} ${t["cycleway:left"]} ${t["cycleway:right"]}`);
  return (walk ? WALK : 0) | (bike ? BIKE | (oneWay ? 0 : BIKE_BACK) : 0);
}

const file = fs.readFileSync(process.argv[2]);

const ways = [];
const uses = new Map(); // node id: how many times ways pass through it
for (const block of blocks(file)) {
  let words = [];
  const groups = [];
  for (const [n, v] of fields(block)) {
    if (n === 1) words = [...fields(v)].map(([, s]) => s.toString());
    if (n === 2) groups.push(v);
  }
  for (const group of groups)
    for (const [n, way] of fields(group)) {
      if (n !== 3) continue;
      const w = Object.fromEntries(fields(way));
      if (!w[2] || !w[8]) continue;
      const vals = numbers(w[3]);
      const tags = Object.fromEntries(numbers(w[2]).map((k, i) => [words[k], words[vals[i]]]));
      const can = allows(tags);
      if (!can) continue;
      const refs = running(numbers(w[8], true));
      ways.push({ can, refs });
      refs.forEach((r, i) => uses.set(r, (uses.get(r) ?? 0) + (i === 0 || i === refs.length - 1 ? 2 : 1)));
    }
}

const spots = new Map();
for (const block of blocks(file)) {
  const top = [...fields(block)];
  const one = (n, or) => top.find(([k]) => k === n)?.[1] ?? or;
  const grain = one(17, 100);
  if (one(19, 0) || one(20, 0)) throw new Error("this file has offsets, which this doesn't read");
  for (const [n, group] of top) {
    if (n !== 2) continue;
    for (const [k, dense] of fields(group)) {
      if (k !== 2) continue;
      const d = Object.fromEntries(fields(dense));
      const ids = running(numbers(d[1], true));
      const lats = running(numbers(d[8], true));
      const lons = running(numbers(d[9], true));
      ids.forEach((id, i) => {
        if (!uses.has(id)) return;
        const lat = lats[i] * grain * 1e-9;
        const lon = lons[i] * grain * 1e-9;
        if (lat > BOX.south && lat < BOX.north && lon > BOX.west && lon < BOX.east) spots.set(id, [lat, lon]);
      });
    }
  }
}

const metres = ([aLat, aLon], [bLat, bLon]) => Math.hypot((bLat - aLat) * 111_200, (bLon - aLon) * 111_320 * Math.cos((aLat * Math.PI) / 180));

// Only corners and ends are kept, and a point every so often on a long stretch.
const edges = [];
for (const { can, refs } of ways) {
  let from = null;
  let length = 0;
  let last = null;
  refs.forEach((id, i) => {
    const at = spots.get(id);
    if (!at) return void (from = last = null);
    if (last) length += metres(last, at);
    last = at;
    if (from === null) {
      from = id;
      length = 0;
    } else if (uses.get(id) > 1 || i === refs.length - 1 || length > LONGEST) {
      if (id !== from) edges.push([from, id, length, can]);
      from = id;
      length = 0;
    }
  });
}

// Only the biggest connected piece counts, for walking and for bikes: a path in
// a mall or on a dock leads nowhere.
function joined(allowed) {
  const root = new Map();
  const find = id => {
    let r = id;
    while (root.get(r) !== r) r = root.get(r);
    while (root.get(id) !== r) {
      const next = root.get(id);
      root.set(id, r);
      id = next;
    }
    return r;
  };
  for (const [a, b, , can] of edges) {
    if (!(can & allowed)) continue;
    for (const id of [a, b]) if (!root.has(id)) root.set(id, id);
    root.set(find(a), find(b));
  }
  const sizes = new Map();
  for (const id of root.keys()) sizes.set(find(id), (sizes.get(find(id)) ?? 0) + 1);
  const main = [...sizes].sort((a, b) => b[1] - a[1])[0][0];
  return id => root.has(id) && find(id) === main;
}
const walked = joined(WALK);
const biked = joined(BIKE | BIKE_BACK);
const kept = edges.map(([a, b, length, can]) => [a, b, length, (walked(a) && can & WALK) | (biked(a) ? can & (BIKE | BIKE_BACK) : 0)]).filter(e => e[3]);

const order = [...new Set(kept.flatMap(([a, b]) => [a, b]))].sort((a, b) => spots.get(a)[0] - spots.get(b)[0]);
const index = new Map(order.map((id, i) => [id, i]));

// little-endian: how many points and edges, then each list whole
const P = order.length;
const E = kept.length;
const out = Buffer.alloc(8 + P * 8 + E * 11);
out.writeUInt32LE(P, 0);
out.writeUInt32LE(E, 4);
order.forEach((id, i) => {
  const [lat, lon] = spots.get(id);
  out.writeInt32LE(Math.round(lat * 1e5), 8 + i * 4);
  out.writeInt32LE(Math.round(lon * 1e5), 8 + P * 4 + i * 4);
});
const at = 8 + P * 8;
kept.sort((a, b) => index.get(a[0]) - index.get(b[0]));
kept.forEach(([a, b, length, can], i) => {
  out.writeUInt32LE(index.get(a), at + i * 4);
  out.writeUInt32LE(index.get(b), at + E * 4 + i * 4);
  out.writeUInt16LE(Math.max(1, Math.min(65535, Math.round(length))), at + E * 8 + i * 2);
  out.writeUInt8(can, at + E * 10 + i);
});
fs.mkdirSync(new URL(".", OUT), { recursive: true });
fs.writeFileSync(OUT, zlib.gzipSync(out, { level: 9 }));
console.log(`${P} points, ${E} edges, ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB`);
