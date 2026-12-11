import "server-only";
import { readFile } from "node:fs/promises";
import { HttpError } from "./http";

// The flights page shows what the airplane scanner (a separate repo and
// container) worked out: it writes dashboard.json after every scan and serves
// it at /data.json on the internal Docker network. All the judgement (verdicts,
// headline, cheaper-date tips) happens there; this page only displays it.
//
// Production: FLIGHTS_DATA_URL, default http://flight-deals:8080/data.json.
// Local dev:  FLIGHTS_DATA_PATH=../airplane/var/dashboard.json reads the file.

export type Level = "book" | "watch" | "soon" | "closed" | "none";
export type Haul = "short" | "medium" | "long";

export type Change = { dir: "down" | "up"; amount: string; amount_num: number; since: string };

/** One departure day in a trip's flex range: same trip length, shifted dates. */
export type FlexPoint = {
  shift: number;
  depart: string;
  return: string;
  price: string;
  price_num: number;
  is_deal: boolean;
  deal_by: "cap" | "median" | null;
  link: string;
};

export type Fare = {
  dest: string;
  dest_name: string;
  origin: string;
  depart: string;
  return: string;
  window: string | null;
  /** days off the trip's own departure date; 0 = exact, null = not part of a trip */
  shift: number | null;
  nights: number;
  haul: Haul;
  stops: number | null;
  airline: string | null;
  price: string;
  price_num: number;
  /** your price limit for this haul */
  cap: number | null;
  /** % under the route's usual price (negative = over); null without history */
  vs_median: number | null;
  per_day_num: number;
  is_deal: boolean;
  deal_by: "cap" | "median" | null;
  tracked: number;
  change: Change | null;
  lowest: boolean;
  trend: [string, number][];
  link: string;
  /** trips only: every priced departure for this route within the trip's flex days, by shift */
  flex?: FlexPoint[];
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
  max_stops: number;
  haul: Haul;
  cap: number | null;
  level: Level;
  phase: "early" | "sweet" | "late";
  booking: { sweet_from: string; sweet_to: string; opens: string };
  /** cheapest fare on the trip's exact dates */
  best: Fare | null;
  /** cheapest cell in the whole grid: any destination, any flex day */
  cheapest: (FlexPoint & { dest: string; dest_name: string }) | null;
  fares: Fare[];
  missing: { dest: string; dest_name: string }[];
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
    latest_at: string;
    mode: string;
    queries: number;
    health: Health[];
    status: "ok" | "warn" | "bad";
    origins: string[];
    currency: string;
    priced_until: string;
    counts: Record<Level, number> & { trips: number; other: number; other_deals: number };
  };
  /** limits from [dashboard] in airplane's config.toml */
  settings: {
    other_shown: number;
    calendar_months: number;
    open_levels: Level[];
    stale_after_hours: number;
    below_median_pct: number;
    max_price: Partial<Record<Haul, number>>;
    sweet_spot: Partial<Record<Haul, [number, number]>>;
    horizon_days: number;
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

// ---- settings: your places, trips and limits, stored by the scanner ----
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
};

export type Range = { min: number; max: number };

export type FlightSettings = {
  destinations: { curated: Destination[] };
  travel_windows: TravelWindow[];
  thresholds: {
    max_price: Partial<Record<Haul, number>>;
    below_median_pct: number;
    min_history_points: number;
    abs_requires_history_ok: boolean;
  };
  dashboard: {
    sweet_spot: Partial<Record<Haul, Range>>;
    stale_after_hours: number;
    min_change: number;
    lowest_after_scans: number;
    other_shown: number;
    other_max: number;
    calendar_months: number;
    open_levels: Level[];
  };
};

export type SettingsPayload = {
  settings: FlightSettings;
  hauls: Record<string, Haul>;
  airports: Record<string, string | null>;
  origin: string;
  currency: string;
};

export type Airport = { iata: string; name: string; city: string; country: string };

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
export const saveSettings = (s: FlightSettings) =>
  scanner<SettingsPayload>("/settings", { method: "PUT", body: JSON.stringify(s) });
export const searchAirports = (q: string) => scanner<Airport[]>(`/airports?q=${encodeURIComponent(q)}`);
