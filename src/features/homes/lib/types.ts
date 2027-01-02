import type { Form } from "./reading.ts";

// The home finder's shapes and settings, shared by the page, the server and
// the tests (plain TS, Node runs it).

export const SOURCES = ["craigslist", "zumper", "kijiji"] as const;
export type Source = (typeof SOURCES)[number];
export type From = Source | "sheet"; // or a row of the rental sheet (sheet.ts)

export const FEATURES = ["laundry", "parking", "pets", "furnished", "ac"] as const;
export type Feature = (typeof FEATURES)[number];
export const FEATURE_NAMES: Record<Feature, string> = {
  laundry: "in-suite laundry",
  parking: "parking",
  pets: "pets ok",
  furnished: "furnished",
  ac: "air conditioning",
};

// The ones that count as extras for a best pick.
export const EXTRAS: Feature[] = ["laundry", "parking", "ac"];

// What can make a home a best pick, and how the settings say it.
export const BEST_BY = ["rent", "close", "space", "extras"] as const;
export type BestBy = (typeof BEST_BY)[number];
export const BEST_BY_NAMES: Record<BestBy, string> = {
  rent: "lower rent",
  close: "closer",
  space: "more space",
  extras: "laundry, parking, ac",
};

// What can be left out of every search: an extra, or something the posting's
// own words say (reading.ts).
export const AVOIDS = [...FEATURES, "basement", "nogroups"] as const;
export type Avoid = (typeof AVOIDS)[number];
export const AVOID_NAMES: Record<Avoid, string> = { ...FEATURE_NAMES, basement: "basement suites", nogroups: "no groups allowed" };

// Where, and what: each search I keep has its own.
export type HomeSearch = {
  place: string; // a neighbourhood, a map link or "lat, lon"
  lat: number;
  lon: number;
  radiusKm: number;
  minRent: number;
  maxRent: number;
  minBeds: number;
  minBaths: number;
  moveIn: string | null; // YYYY-MM-DD: hides places that are only free after it
};

// The same for every search.
export type HomeRules = {
  avoid: Avoid[]; // no listings that say they have it
  hideWords: string[]; // in the title or description
  minPhotos: number;
  sources: Source[];
  everyMinutes: number;
  bestBy: BestBy[]; // what makes a home a best pick
  picks: number; // how many best picks
  paused: boolean;
  sheet: string | null; // the link to a Google Sheet of homes to show too
};

export type HomeSettings = HomeSearch & HomeRules;

export const DEFAULTS: HomeSettings = {
  place: "False Creek",
  lat: 49.2715,
  lon: -123.119,
  radiusKm: 5,
  minRent: 1500, // under that it's likely a scam
  maxRent: 6000,
  minBeds: 3,
  minBaths: 3,
  moveIn: "2027-02-01",
  avoid: [],
  hideWords: [],
  minPhotos: 1,
  sources: [...SOURCES],
  everyMinutes: 30,
  bestBy: ["rent", "close", "space", "extras"],
  picks: 10,
  paused: false,
  sheet: null,
};

// What a site says about a listing. null = it doesn't say.
export type Found = {
  source: Source;
  sourceId: string;
  url: string;
  title: string;
  price: number | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  lat: number;
  lon: number;
  area: string;
  availableOn: string | null; // YYYY-MM-DD
  features: Feature[];
  photos: string[];
  body: string;
  // false until the listing's own page has been read (craigslist's search
  // results have no photos)
  complete: boolean;
  form: Form | null; // what else the site's own form says
};
