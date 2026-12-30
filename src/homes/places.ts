// Where to search around: a neighbourhood by name, "49.27, -123.12", or a
// Google Maps link with the point in it.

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
