// Where to search around: a neighbourhood by name, "49.27, -123.12", or a
// Google Maps link with the point in it.

import AREAS from "./areas.json" with { type: "json" };

export const PLACES: Record<string, [number, number]> = {
  "False Creek": [49.2715, -123.119],
  "Olympic Village": [49.2716, -123.1037],
  Yaletown: [49.2745, -123.1216],
  Downtown: [49.2827, -123.1187],
  "Coal Harbour": [49.2899, -123.1255],
  "West End": [49.2853, -123.1346],
  Gastown: [49.2836, -123.1068],
  Strathcona: [49.2779, -123.0885],
  "Mount Pleasant": [49.2636, -123.0966],
  "Main Street": [49.2486, -123.101],
  "Commercial Drive": [49.2695, -123.0697],
  Fairview: [49.2649, -123.1297],
  "South Granville": [49.2601, -123.1386],
  Kitsilano: [49.2684, -123.1683],
  "Point Grey": [49.2645, -123.2025],
  UBC: [49.2606, -123.246],
  Kerrisdale: [49.2337, -123.1557],
  Oakridge: [49.2265, -123.1167],
  Marpole: [49.21, -123.1285],
  "Lower Lonsdale": [49.3123, -123.0785],
  "West Vancouver": [49.328, -123.1602],
  Metrotown: [49.2258, -122.9995],
  Brentwood: [49.2664, -123.0009],
  "New Westminster": [49.2057, -122.911],
  Richmond: [49.1666, -123.1336],
};

const NUM = "(-?\\d{1,3}\\.\\d+)";
const POINTS = [
  new RegExp(`!3d${NUM}!4d${NUM}`), // a pin in a maps link, before the map's own middle
  new RegExp(`@${NUM},${NUM}`),
  new RegExp(`[?&](?:q|query|ll)=${NUM}(?:,|%2C)\\+?${NUM}`, "i"),
  new RegExp(`^\\s*${NUM}\\s*,\\s*${NUM}\\s*$`),
];

export function findPlace(text: string): { lat: number; lon: number } | null {
  const name = text.trim().toLowerCase();
  const known = Object.entries(PLACES).find(([k]) => k.toLowerCase() === name);
  if (known) return { lat: known[1][0], lon: known[1][1] };
  for (const re of POINTS) {
    const m = text.match(re);
    if (m) return { lat: Number(m[1]), lon: Number(m[2]) };
  }
  return null;
}

export function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// Which way b is from a: "north", "southwest".
const WAYS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
export function wayFrom(a: { lat: number; lon: number }, b: { lat: number; lon: number }): string {
  const angle = Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat);
  return WAYS[Math.round((angle / (2 * Math.PI)) * 8 + 8) % 8];
}

type Ring = number[][]; // [lon, lat] points

const inside = (ring: Ring, lat: number, lon: number) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[j];
    if (y1 > lat !== y2 > lat && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) hit = !hit;
  }
  return hit;
};

// The neighbourhood a point is in, by the city's own lines (areas.json, the
// local-area-boundary set from opendata.vancouver.ca). Outside Vancouver,
// the closest place I know.
export function neighbourhood(at: { lat: number; lon: number }): string {
  const area = (AREAS as { name: string; ring: Ring }[]).find(a => inside(a.ring, at.lat, at.lon));
  if (area) return area.name;
  const [name] = Object.entries(PLACES).reduce((best, next) => {
    const far = ([, [lat, lon]]: [string, [number, number]]) => kmBetween(at, { lat, lon });
    return far(next) < far(best) ? next : best;
  });
  return `near ${name}`;
}

// What the posting says about where it is, when that's more than the
// neighbourhood already says: "433 39th Ave W".
export function addressIn(area: string, hood: string): string | null {
  const repeats = (p: string) => hood.toLowerCase().includes(p.toLowerCase()) || (p.toLowerCase().includes(hood.toLowerCase()) && !/\d/.test(p));
  const said = area
    .split(",")
    .map(p => p.replace(/[()]+/g, " ").trim())
    .filter(p => p && !/^(city of )?vancouver$|^bc$|^[a-z]\d[a-z] ?\d[a-z]\d$/i.test(p) && !repeats(p))
    .join(", ");
  return said || null;
}
