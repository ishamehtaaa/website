// The rental sheet I keep with friends: reading its rows out of the CSV Google
// gives for it. Columns are found by their headings, so they can move around.
import AREAS from "./areas.json" with { type: "json" };
import { PLACES } from "./places.ts";
import type { Feature } from "./types.ts";
import { freeFrom } from "./words.ts";

// What the sheet says that a posting doesn't, as it's written there, and what
// to call it on the page.
export const NOTES = {
  status: "status",
  who: "who's on it",
  viewing: "viewing",
  attending: "going",
  pros: "pros",
  cons: "cons",
  notes: "notes",
  offer: "offer",
  utilities: "utilities",
  parking: "parking",
  lease: "lease",
  deposit: "deposit",
  contact: "contact",
  phone: "phone",
  email: "email",
  score: "score",
  rank: "rank",
  ranking: "about the score",
} as const;
export type SheetNotes = Partial<Record<keyof typeof NOTES, string>>;

export type SheetHome = {
  key: string; // which row it is, wherever it moves to
  url: string; // "" when there's no link
  title: string;
  area: string;
  price: number | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  availableOn: string | null;
  features: Feature[];
  sheet: SheetNotes;
};

// Crossed off, by its status.
export const passedOn = (s: SheetNotes | null) => /reject|passed|unavailable/i.test(s?.status ?? "");

// The CSV address for a sheet's link, for the tab the link is on.
export function sheetCsv(link: string): string | null {
  const id = link.match(/^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,})/)?.[1];
  const tab = link.match(/[?&#]gid=(\d+)/)?.[1];
  return id ? `https://docs.google.com/spreadsheets/d/${id}/export?format=csv${tab ? `&gid=${tab}` : ""}` : null;
}

export function readCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  // a quoted cell can hold commas, new lines and doubled quotes
  for (const [, quoted, bare, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    rows.at(-1)!.push((quoted?.replaceAll('""', '"') ?? bare).trim());
    if (end !== ",") rows.push([]);
  }
  return rows.filter(r => r.some(Boolean));
}

const HEADINGS = {
  status: /^status/,
  who: /^assignee/,
  address: /^address/,
  hood: /^neighbou?rhood/,
  link: /^(listing )?link/,
  contact: /^contact/,
  phone: /^phone/,
  email: /^e-?mail/,
  rent: /^rent( \(.*\))?$/,
  utilitiesIn: /^utilities included/,
  beds: /^beds/,
  baths: /^baths/,
  sqft: /^sq ?ft/,
  parking: /^parking/,
  laundry: /laundry/,
  free: /^available/,
  lease: /^lease/,
  deposit: /^deposit/,
  viewing: /^viewing/,
  attending: /^attending/,
  pros: /^pros/,
  cons: /^cons/,
  notes: /^notes/,
  utilities: /^utilities notes/,
  offer: /^rent offer/,
  score: /^score/,
  rank: /^rank$/,
  ranking: /^ranking/,
};
type Column = keyof typeof HEADINGS;

const number = (v: string) => {
  const n = v.replace(/,/g, "").match(/\d+(\.\d+)?/)?.[0];
  return n ? Number(n) : null;
};

export function readSheet(csv: string, today: string): SheetHome[] {
  const rows = readCsv(csv);
  const top = rows.findIndex(r => r.some(c => HEADINGS.address.test(c.toLowerCase())) && r.some(c => HEADINGS.rent.test(c.toLowerCase())));
  if (top < 0) throw new Error("has no row of headings with an address and a rent");
  const headings = rows[top].map(h => h.toLowerCase());
  const at = Object.fromEntries(Object.entries(HEADINGS).map(([k, re]) => [k, headings.findIndex(h => re.test(h))])) as Record<Column, number>;
  const seen = new Map<string, number>();
  return rows.slice(top + 1, top + 501).flatMap((row): SheetHome[] => {
    const get = (c: Column) => (row[at[c]] ?? "").slice(0, 2000);
    const address = get("address");
    if (!address) return [];
    const name = address.toLowerCase().replace(/\s+/g, " ");
    const times = (seen.get(name) ?? 0) + 1;
    seen.set(name, times);
    const link = get("link");
    const features: Feature[] = [];
    if (/^y/i.test(get("laundry"))) features.push("laundry");
    if (get("parking") && !/^no|^street/i.test(get("parking"))) features.push("parking");
    if (/\ba\/c\b|air condition/i.test(get("pros"))) features.push("ac");
    if (/\bpet-friendly|\bpets (allowed|ok)/i.test(get("pros"))) features.push("pets");
    const sheet: SheetNotes = {};
    for (const k of Object.keys(NOTES) as (keyof SheetNotes)[]) if (get(k)) sheet[k] = get(k);
    if (!sheet.utilities && get("utilitiesIn")) sheet.utilities = `included: ${get("utilitiesIn")}`;
    return [
      {
        key: times > 1 ? `${name} #${times}` : name,
        url: /^https?:\/\/\S+$/i.test(link) ? link.replace(/[?#].*$/, "") : "",
        title: address,
        area: [address, get("hood")].filter(Boolean).join(", "),
        price: number(get("rent")),
        beds: number(get("beds")),
        baths: number(get("baths")),
        sqft: number(get("sqft")),
        availableOn: freeFrom(`available ${get("free")}`, today),
        features,
        sheet,
      },
    ];
  });
}

// ---- where a row is ----

const STREET = "(?:[NESW]\\s+)?(?:[\\w'.-]+\\s+){1,3}?(?:st|street|ave|avenue|dr|drive|rd|road|blvd|boulevard|cres|crescent|way|lane|pl|place|court|ct|mews|walk|hwy|highway|quay|square)\\b|(?:[NESW]\\s+)?(?:broadway|kingsway|the crescent)\\b";
const NUMBERED = new RegExp(`(?<!\\S)(\\d+)\\s+(?!\\d+\\s)(${STREET})`, "i");
const CORNER = new RegExp(`(${STREET})\\s*(?:&|and|near|at)\\s*(${STREET})`, "i");
const CITY = /\b(north vancouver|west vancouver|new westminster|burnaby|richmond|coquitlam|surrey|delta)\b/i;

// The street address or corner in what someone typed, for looking up:
// "Gull House, 123 Main St (garden unit)" is "123 Main St, Vancouver, BC".
export function streetIn(area: string): string | null {
  const text = area.replace(/\([^)]*\)/g, " ").replace(/#\S+/g, " ").replace(/\s+/g, " ").trim();
  const city = text.match(CITY)?.[1] ?? "Vancouver";
  const corner = text.replace(/^near /i, "").match(CORNER);
  const numbered = text.match(NUMBERED);
  const found = numbered ? `${numbered[1]} ${numbered[2]}` : corner && `${corner[1]} and ${corner[2]}`;
  return found ? `${found}, ${city}, BC` : null;
}

// About where a neighbourhood is, to two decimals, which is what marks a spot
// as rough.
export function roughly(area: string): { lat: number; lon: number } | null {
  const says = area.toLowerCase();
  const round = (lat: number, lon: number) => ({ lat: Number(lat.toFixed(2)), lon: Number(lon.toFixed(2)) });
  const known = (AREAS as { name: string; ring: number[][] }[]).find(a => says.includes(a.name.toLowerCase()) || a.name.toLowerCase().startsWith(says.split(", ").at(-1)!));
  if (known) {
    const middle = (i: number) => (Math.min(...known.ring.map(p => p[i])) + Math.max(...known.ring.map(p => p[i]))) / 2;
    return round(middle(1), middle(0));
  }
  const place = Object.entries(PLACES).find(([name]) => says.includes(name.toLowerCase()));
  return place ? round(...place[1]) : null;
}

export const isRough = (at: { lat: number; lon: number }) => [at.lat, at.lon].every(n => Number(n.toFixed(2)) === n);
