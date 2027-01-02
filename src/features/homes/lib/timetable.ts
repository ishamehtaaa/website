// Reading TransLink's timetable (a GTFS zip, 200 MB of text inside) down to
// one ordinary weekday morning.
import fs from "node:fs";
import { createInterface } from "node:readline";
import { createInflateRaw } from "node:zlib";
import { reach, snap, type Streets } from "./streets.ts";
import { placeStops, type Timetable } from "./transit.ts";

const START = 5.5 * 3600; // nobody leaves before this
const END = 10 * 3600;
const CHANGE = 450; // metres to walk between two stops
const DAY = 86_400_000;

// A file in the zip, a line at a time, by its headings.
async function* rows(zip: string, name: string): AsyncGenerator<(heading: string) => string> {
  const { start, size, stored } = find(zip, name);
  const file = fs.createReadStream(zip, { start, end: start + size - 1 });
  const text = stored ? file : file.pipe(createInflateRaw());
  // pipe doesn't pass these on, and a reader left waiting would never finish
  file.on("error", err => text.destroy(err));
  let at: Map<string, number> | null = null;
  for await (const raw of createInterface({ input: text, crlfDelay: Infinity })) {
    const line = raw.replace(/^\ufeff/, "");
    if (!line) continue;
    const cells = line.includes('"') ? [...line.matchAll(/(?:"((?:[^"]|"")*)"|([^",]*))(?:,|$)/g)].map(m => m[1]?.replaceAll('""', '"') ?? m[2]) : line.split(",");
    if (!at) {
      at = new Map(cells.map((c, i) => [c.trim(), i]));
      continue;
    }
    const headings = at;
    yield heading => cells[headings.get(heading) ?? -1] ?? "";
  }
  if (!at) throw new Error(`${name} is empty`);
}

// Where it is, from the list at the end of the zip.
function find(zip: string, name: string) {
  const fd = fs.openSync(zip, "r");
  try {
    const { size } = fs.fstatSync(fd);
    const read = (from: number, length: number) => {
      const b = Buffer.alloc(length);
      fs.readSync(fd, b, 0, length, from);
      return b;
    };
    const tail = read(Math.max(0, size - 66_000), Math.min(size, 66_000));
    const end = tail.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
    if (end < 0) throw new Error("that isn't a whole zip file");
    const list = read(tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 12));
    for (let at = 0; at + 46 <= list.length && list.readUInt32LE(at) === 0x02014b50; ) {
      const nameLength = list.readUInt16LE(at + 28);
      if (list.toString("utf8", at + 46, at + 46 + nameLength) === name) {
        const from = list.readUInt32LE(at + 42);
        const head = read(from, 30);
        return { start: from + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), size: list.readUInt32LE(at + 20), stored: list.readUInt16LE(at + 10) === 0 };
      }
      at += 46 + nameLength + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32);
    }
    throw new Error(`there's no ${name} in it`);
  } finally {
    fs.closeSync(fd);
  }
}

const seconds = (clock: string) => {
  const [h, m, s] = clock.split(":").map(Number);
  return h * 3600 + m * 60 + s;
};
const plainDay = (d: string) => d.replaceAll("-", "");
const breathe = () => new Promise(r => setImmediate(r));

// `today` is YYYY-MM-DD.
export async function readTimetable(zip: string, streets: Streets, today: string): Promise<Timetable> {
  // Tuesdays to Thursdays coming up. The one with the most trips isn't a holiday
  const days = Array.from({ length: 21 }, (_, i) => new Date(Date.parse(today) + (i + 1) * DAY)).filter(d => [2, 3, 4].includes(d.getUTCDay())).map(d => d.toISOString().slice(0, 10));
  const running = new Map(days.map(d => [d, new Set<string>()]));
  const NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  let until = "";
  for await (const row of rows(zip, "calendar.txt")) {
    if (row("end_date") > until) until = row("end_date");
    for (const d of days) {
      if (row(NAMES[new Date(d).getUTCDay()]) === "1" && row("start_date") <= plainDay(d) && row("end_date") >= plainDay(d)) running.get(d)!.add(row("service_id"));
    }
  }
  for await (const row of rows(zip, "calendar_dates.txt")) {
    const d = days.find(x => plainDay(x) === row("date"));
    if (!d) continue;
    if (row("exception_type") === "1") running.get(d)!.add(row("service_id"));
    else running.get(d)!.delete(row("service_id"));
  }

  const names = new Map<string, string>();
  for await (const row of rows(zip, "routes.txt")) {
    const short = row("route_short_name").replace(/^0+(?=\d)/, "");
    names.set(row("route_id"), short || row("route_long_name"));
  }
  const trips = new Map<string, { route: string; service: string }>();
  const size = new Map<string, number>();
  for await (const row of rows(zip, "trips.txt")) {
    const service = row("service_id");
    trips.set(row("trip_id"), { route: row("route_id"), service });
    size.set(service, (size.get(service) ?? 0) + 1);
  }
  const busy = (d: string) => [...running.get(d)!].reduce((n, s) => n + (size.get(s) ?? 0), 0);
  const day = days.reduce((a, b) => (busy(b) > busy(a) ? b : a));
  if (!busy(day)) throw new Error("has no weekday trips in the next three weeks");
  const services = running.get(day)!;

  type Call = { order: number; stop: string; arrive: number; leave: number; on: boolean; off: boolean };
  const calls = new Map<string, Call[]>();
  for await (const row of rows(zip, "stop_times.txt")) {
    const trip = row("trip_id");
    const service = trips.get(trip)?.service;
    if (!service || !services.has(service) || !row("departure_time")) continue;
    const leave = seconds(row("departure_time"));
    const arrive = seconds(row("arrival_time"));
    if (leave < START || arrive > END) continue;
    const call = { order: Number(row("stop_sequence")), stop: row("stop_id"), arrive, leave, on: row("pickup_type") !== "1", off: row("drop_off_type") !== "1" };
    const list = calls.get(trip);
    if (list) list.push(call);
    else calls.set(trip, [call]);
  }

  const used = new Set([...calls.values()].flatMap(list => list.map(c => c.stop)));
  const stops: Timetable["stops"] = [];
  const stopAt = new Map<string, number>();
  for await (const row of rows(zip, "stops.txt")) {
    if (!used.has(row("stop_id"))) continue;
    stopAt.set(row("stop_id"), stops.length);
    stops.push({ lat: Number(row("stop_lat")), lon: Number(row("stop_lon")) });
  }

  const routes: string[] = [];
  const tripRoute: number[] = [];
  const hops: { leave: number; arrive: number; from: number; to: number; trip: number; on: number; order: number }[] = [];
  for (const [id, list] of calls) {
    const name = names.get(trips.get(id)!.route) ?? "bus";
    let route = routes.indexOf(name);
    if (route < 0) route = routes.push(name) - 1;
    const trip = tripRoute.push(route) - 1;
    list.sort((a, b) => a.order - b.order);
    for (let i = 1; i < list.length; i++) {
      const [a, b] = [list[i - 1], list[i]];
      const [from, to] = [stopAt.get(a.stop), stopAt.get(b.stop)];
      if (from === undefined || to === undefined) throw new Error("its stops don't match its trips");
      hops.push({ leave: a.leave, arrive: b.arrive, from, to, trip, on: (a.on ? 1 : 0) | (b.off ? 2 : 0), order: b.order });
    }
  }
  if (hops.length < 50_000 || stops.length < 5000) throw new Error(`looks incomplete (${hops.length} hops, ${stops.length} stops)`);
  hops.sort((a, b) => b.leave - a.leave || b.arrive - a.arrive || b.order - a.order);

  const table: Timetable = {
    day,
    until: until.replace(/(\d{4})(\d\d)(\d\d)/, "$1-$2-$3"),
    routes,
    stops,
    leave: Int32Array.from(hops, h => h.leave),
    arrive: Int32Array.from(hops, h => h.arrive),
    from: Uint16Array.from(hops, h => h.from),
    to: Uint16Array.from(hops, h => h.to),
    trip: Uint16Array.from(hops, h => h.trip),
    on: Uint8Array.from(hops, h => h.on),
    tripRoute: Uint16Array.from(tripRoute),
    walkFirst: new Uint32Array(stops.length + 1),
    walkTo: new Uint16Array(),
    walkMetres: new Uint16Array(),
  };
  const spots = placeStops(table, streets);
  const walkTo: number[] = [];
  const walkMetres: number[] = [];
  for (let stop = 0; stop < stops.length; stop++) {
    if (stop % 100 === 0) await breathe(); // the site keeps answering meanwhile
    if (snap(streets, stops[stop], "walk")) {
      for (const [point, metres] of reach(streets, stops[stop], CHANGE)) {
        for (const s of spots.get(point) ?? []) {
          if (s.stop === stop) continue;
          walkTo.push(s.stop);
          walkMetres.push(Math.round(metres + s.metres));
        }
      }
    }
    table.walkFirst[stop + 1] = walkTo.length;
  }
  return { ...table, walkTo: Uint16Array.from(walkTo), walkMetres: Uint16Array.from(walkMetres) };
}
