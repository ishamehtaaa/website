import "server-only";
import { readFile } from "node:fs/promises";

// The flights page shows what the airplane scanner (a separate repo and
// container) worked out: it writes dashboard.json after every scan and serves
// it at /data.json on the internal Docker network. All the judgement (verdicts,
// headline, cheaper-date tips) happens there; this page only displays it.
//
// Production: FLIGHTS_DATA_URL, default http://flight-deals:8080/data.json.
// Local dev:  FLIGHTS_DATA_PATH=../airplane/var/dashboard.json reads the file.

export type Change = { dir: "down" | "up"; amount: string; since: string };

export type Fare = {
  dest_name: string;
  dest: string;
  origin: string;
  route: string;
  dates: string;
  nights: number;
  haul: string;
  price: string;
  price_num: number;
  vs_median: number | null;
  is_deal: boolean;
  reason: string | null;
  tracked: number;
  change: Change | null;
  lowest: boolean;
  trend: [string, number][];
  google_link: string;
  bar_pct?: number;
  alt?: string;
  flex?: { dates: string; shift: string; save: string; price: string; link: string };
};

export type Verdict = {
  level: "book" | "watch" | "soon" | "closed" | "none";
  label: string;
  text: string;
};

export type Trip = {
  name: string;
  id: string;
  span: string;
  mon: string;
  day: number;
  nights: number;
  days_away: number;
  fares: Fare[];
  best: Fare | null;
  verdict: Verdict;
  timing: { phase: "early" | "sweet" | "late"; text: string };
  missing: string[];
};

export type FlightsData = {
  meta: {
    scanned_at: string;
    scanned_iso: string;
    latest_at: string;
    queries: number;
    health: { level: "bad" | "warn"; text: string }[];
    status: "ok" | "warn" | "bad";
    headline: string;
    lede: string;
    origins: string[];
    currency: string;
    pct: number;
  };
  windows: Trip[];
  other: Fare[];
};

export async function loadFlights(): Promise<{ data: FlightsData } | { error: string }> {
  try {
    const path = process.env.FLIGHTS_DATA_PATH;
    if (path) return { data: JSON.parse(await readFile(path, "utf8")) };
    const url = process.env.FLIGHTS_DATA_URL || "http://flight-deals:8080/data.json";
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (res.status === 503) return { error: "The scanner hasn't finished its first scan yet." };
    if (!res.ok) return { error: `The scanner answered ${res.status}.` };
    return { data: await res.json() };
  } catch (e) {
    console.error("flights: could not load scanner data", e);
    return { error: "Can't reach the flight scanner right now." };
  }
}
