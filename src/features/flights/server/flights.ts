import "server-only";
import { readFile } from "node:fs/promises";
import { HttpError } from "@/server/http";

// The flights page shows what the airplane scanner (a separate repo and
// container) worked out: it writes dashboard.json after every scan and serves
// it at /data.json on the internal Docker network. All the judgement (verdicts,
// headline, cheaper-date tips) happens there; this page only displays it.
//
// Production: FLIGHTS_DATA_URL, default http://flight-deals:8080/data.json.
// Local dev:  FLIGHTS_DATA_PATH=../airplane/var/dashboard.json reads the file.

export type Level = "booked" | "book" | "watch" | "soon" | "closed" | "none";
export type Haul = "short" | "medium" | "long";

export type Country = { code: string; name: string };

export type Change = { dir: "down" | "up"; amount: string; since: string };

/** One departure day in a trip's flex range: same trip length, shifted dates. */
export type FlexPoint = {
  shift: number;
  depart: string;
  return: string;
  price: string;
  price_num: number;
  usual?: string | null;
  is_deal: boolean;
  link: string;
};

export type Fare = {
  dest: string;
  dest_name: string;
  /** only on fares the scanner went looking for: surprises, and deals elsewhere */
  country?: Country | null;
  origin: string;
  depart: string;
  return: string;
  nights: number;
  price: string;
  /** % under what Google says it usually costs (negative = over); null when Google doesn't say */
  vs_median: number | null;
  /** that usual price; absent from older scanners */
  usual?: string | null;
  /** at least 20% under usual */
  is_deal: boolean;
  change: Change | null;
  link: string;
  /** trips only: every priced departure for this route within the trip's flex days, by shift */
  flex?: FlexPoint[];
};

/** One hotel or vacation rental, on the trip's own dates. */
export type Stay = {
  name: string;
  type: string | null;
  night: string;
  night_num: number;
  total: string;
  total_num: number;
  rating: number | null;
  reviews: number | null;
  thumbnail: string | null;
  link: string;
};

/** The last hotel (or rental) search for one of a trip's places, cheapest first. */
export type StayGroup = {
  dest: string;
  dest_name: string;
  kind: "hotel" | "rental";
  searched_at: string;
  guests: number;
  items: Stay[];
};

export type Trip = {
  name: string;
  id: string;
  depart: string;
  return: string;
  nights: number;
  days_away: number;
  pto: string[];
  wfh: string[];
  flex_days: number;
  level: Level;
  /** the place I have flights to: the only one the trip still lists, unpriced */
  booked?: string | null;
  booking: { sweet_from: string; sweet_to: string; opens: string };
  /** cheapest cell in the whole grid: any destination, any flex day */
  cheapest: (FlexPoint & { dest: string; dest_name: string }) | null;
  fares: Fare[];
  missing: { dest: string; dest_name: string }[];
  /** hotels and rentals; absent from scanners that don't search them */
  stays?: StayGroup[];
  /** cheap places not picked for this trip, best first; absent from older scanners */
  surprises?: Fare[];
};

export type Health =
  | { level: "bad"; kind: "no_prices"; planned: number; failed: number; empty: number; at: string; shown_at: string | null }
  | { level: "warn"; kind: "partial"; planned: number; failed: number; empty: number; at: string }
  | { level: "warn"; kind: "stale"; hours: number };

export type FlightsData = {
  meta: {
    schema: number;
    today: string;
    scanned_at: string;
    queries: number;
    health: Health[];
    status: "ok" | "warn" | "bad";
    origins: string[];
    priced_until: string;
    counts: Record<Level, number> & { trips: number; other: number; other_deals: number };
  };
  windows: Trip[];
  other: Fare[];
};

export async function loadFlights(): Promise<{ data: FlightsData } | { error: string }> {
  try {
    const path = process.env.FLIGHTS_DATA_PATH;
    if (path) return check(JSON.parse(await readFile(path, "utf8")));
    const url = process.env.FLIGHTS_DATA_URL || "http://flight-deals:8080/data.json";
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (res.status === 503) return { error: "The scanner hasn't finished its first scan yet." };
    if (!res.ok) return { error: `The scanner answered ${res.status}.` };
    return check(await res.json());
  } catch (e) {
    console.error("flights: could not load scanner data", e);
    return { error: "Can't reach the flight scanner right now." };
  }
}

const SCHEMA = 3;

function check(data: FlightsData): { data: FlightsData } | { error: string } {
  if (data?.meta?.schema !== SCHEMA) return { error: "The scanner is on a different data version. Redeploy both." };
  return { data };
}

// ---- settings: your places and trips, stored by the scanner ----
// (airplane's settings.json on its data volume; edited at /flights/settings)

export type Destination = {
  code: string;
  name: string;
  haul?: Haul | null;
  trip_length?: { min: number; max: number } | null;
  departure_weekdays?: string[] | null;
};

export type TravelWindow = {
  name: string;
  depart: string;
  return_on: string;
  destinations: string[];
  max_stops: number;
  flex_days: number;
  pto: string[];
  wfh: string[];
  /** the place I have flights to; the dates are then the flights' own */
  booked?: string | null;
};

export type Range = { min: number; max: number };

/** Never suggested: a whole country (its ISO code), or one destination (an
 *  airport, and with it the rest of its city). */
export type Hidden = { kind: "country" | "place"; code: string; name: string };

export type FlightSettings = {
  destinations: { curated: Destination[] };
  travel_windows: TravelWindow[];
  hidden: Hidden[];
  dashboard: {
    sweet_spot: Partial<Record<Haul, Range>>;
    stale_after_hours: number;
    min_change: number;
    /** unused since the page stopped showing "lowest"; kept so saves round-trip */
    lowest_after_scans: number;
  };
  /** hotels and rentals for your trips; absent from scanners that don't search them */
  stays?: StaySettings;
};

export type StaySettings = {
  enabled: boolean;
  guests: number;
  refresh_days: number;
  monthly_searches: number;
};

export type SettingsPayload = {
  settings: FlightSettings;
  hauls: Record<string, Haul>;
  airports: Record<string, string | null>;
  countries: Country[];
  origin: string;
  currency: string;
  /** SerpApi searches spent this calendar month: stays and deals elsewhere */
  stays_used?: number;
  /** whether the scanner has a SerpApi key */
  stays_key?: boolean;
};

// From the scanner's airport search. served: how many airports it has
// flights to (-1 when unknown); size: next to the others the search found,
// "main" for the busiest, "big" for any near it, "small" for few routes.
export type Airport = {
  iata: string;
  name: string;
  city: string;
  country: string;
  region?: string;
  served?: number;
  size?: "main" | "big" | "small" | null;
  /** what to call the place: the city, or the country for an island with one airport */
  place?: string;
};

// Talking to the scanner's API. Failures are HttpErrors, so routes pass them
// straight on (a 400 is the scanner refusing the settings; anything else is 502).
//
// Production: derived from FLIGHTS_DATA_URL (http://flight-deals:8080).
// Local dev: FLIGHTS_API_URL=http://localhost:8099 (a scanner running --serve).
function apiBase(): string {
  if (process.env.FLIGHTS_API_URL) return process.env.FLIGHTS_API_URL.replace(/\/$/, "");
  if (process.env.FLIGHTS_DATA_URL) return new URL(process.env.FLIGHTS_DATA_URL).origin;
  return "http://flight-deals:8080";
}

async function scanner<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    const token = process.env.FLIGHTS_SETTINGS_TOKEN;
    res = await fetch(`${apiBase()}${path}`, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
  } catch (e) {
    console.error("flights: scanner unreachable", e);
    throw new HttpError(502, "can't reach the flight scanner");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new HttpError(res.status === 400 ? 400 : 502, body?.error || `scanner answered ${res.status}`);
  return body as T;
}

export const loadSettings = () => scanner<SettingsPayload>("/settings");
export const saveSettings = (s: Partial<FlightSettings>) =>
  scanner<SettingsPayload>("/settings", { method: "PUT", body: JSON.stringify(s) });
export const searchAirports = (q: string) => scanner<Airport[]>(`/airports?q=${encodeURIComponent(q)}`);
