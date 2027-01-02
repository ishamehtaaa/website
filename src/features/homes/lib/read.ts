import type { Form } from "./reading.ts";
import type { Feature, Found, HomeSettings } from "./types.ts";
import { freeFrom } from "./words.ts";

// Reading listings out of each site's pages. Every reader throws when the page
// isn't the shape it knows, so a redesign shows up as an error on the page
// rather than as no homes.

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const decode = (s: string) =>
  s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) =>
    dec || hex ? String.fromCodePoint(Math.min(0x10ffff, dec ? Number(dec) : parseInt(hex, 16))) : (ENTITIES[name] ?? all),
  );
const plain = (html: string) => decode(html.replace(/<br\s*\/?>|<\/(?:p|h\d|li|div)>/gi, "\n").replace(/<[^>]+>/g, " "))
  .replace(/[ \t]+/g, " ")
  .replace(/\s*\n\s*/g, "\n")
  .trim();
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[$,\s]/g, "")) : NaN;
  return Number.isFinite(n) ? n : null;
};
const day = (v: unknown): string | null => (typeof v === "string" && /^\d{4}[-/]\d\d[-/]\d\d/.test(v) ? v.slice(0, 10).replaceAll("/", "-") : null);
const BODY = 12_000; // letters of a posting worth keeping
// what a listing's own page adds to its search result
export type Page = Partial<Pick<Found, "beds" | "baths" | "sqft" | "availableOn" | "features" | "photos" | "body" | "complete" | "form">>;
const filled = (form: Form) => Object.fromEntries(Object.entries(form).filter(([, v]) => v)) as Form;

// ---- craigslist ----

export function craigslistSearch(s: HomeSettings): string {
  const q = new URLSearchParams({ cat: "apa", hasPic: "1", lat: String(s.lat), lon: String(s.lon), radius: String(Math.ceil(s.radiusKm)) });
  q.set("max_price", String(s.maxRent));
  if (s.minRent) q.set("min_price", String(s.minRent));
  if (s.minBeds) q.set("min_bedrooms", String(Math.floor(s.minBeds)));
  if (s.minBaths) q.set("min_bathrooms", String(Math.floor(s.minBaths)));
  return `https://www.craigslist.org/search/city/vancouver-bc?${q}`;
}

// The results twice over: structured data (beds, baths, the point) and a plain
// list (link, price, area), in the same order.
export function readCraigslistSearch(html: string): Found[] {
  const data = html.match(/id="ld_searchpage_results"[^>]*>([\s\S]*?)<\/script>/);
  if (!data) throw new Error("craigslist's results page has changed");
  const items = (JSON.parse(data[1]).itemListElement ?? []) as { item: Record<string, unknown> }[];
  const rows = html.match(/<li class="cl-static-search-result[\s\S]*?<\/li>/g) ?? [];
  if (rows.length !== items.length) throw new Error("craigslist's results page has changed");
  return rows.flatMap((row, i) => {
    const { item } = items[i];
    const url = row.match(/href="([^"]+)"/)?.[1];
    const lat = num(item.latitude);
    const lon = num(item.longitude);
    if (!url || lat === null || lon === null) return [];
    const bit = (name: string) => plain(row.match(new RegExp(`class="${name}">([\\s\\S]*?)</div>`))?.[1] ?? "");
    return {
      source: "craigslist" as const,
      sourceId: url.split("/").pop()!,
      url: decode(url),
      title: bit("title"),
      price: num(bit("price")),
      beds: num(item.numberOfBedrooms),
      baths: num(item.numberOfBathroomsTotal),
      sqft: null,
      lat,
      lon,
      area: bit("location"),
      availableOn: null,
      features: [],
      photos: [],
      body: "",
      complete: false,
      form: null,
    };
  });
}

// What the listing's own page adds to its search result.
export function readCraigslistListing(html: string, today: string): Page {
  const attrs = [...html.matchAll(/<(span|div) class="attr[ "][\s\S]*?<\/\1>/g)].map(m => plain(m[0]).toLowerCase());
  if (!attrs.length || !html.includes('id="postingbody"')) throw new Error("craigslist's listing page has changed");
  const has = (re: RegExp) => attrs.some(a => re.test(a));
  const found = (re: RegExp) => attrs.map(a => a.match(re)).find(Boolean);
  const features: Feature[] = [];
  if (has(/w\/d in unit/)) features.push("laundry");
  if (has(/garage|carport|off-street parking|valet parking/)) features.push("parking");
  if (has(/(cats|dogs) are ok/)) features.push("pets");
  if (has(/^furnished$/)) features.push("furnished");
  if (has(/^air conditioning$/)) features.push("ac");
  // "available now", "available feb 1"
  const free = attrs.find(a => /^available\b/.test(a));
  const kind = [[/^in-law$/, "basement"], [/^(cottage\/cabin|laneway|coach house)$/, "coach"], [/^house$/, "house"], [/^townhouse$/, "townhouse"], [/^duplex$/, "duplex"], [/^(apartment|condo|flat|loft)$/, "apartment"]] as const;
  const pictures = html.match(/var imgList = (\[[\s\S]*?\]);/);
  const body = html.match(/id="postingbody">([\s\S]*?)<\/section>/)?.[1] ?? "";
  return {
    beds: num(found(/(\d+)\s*br\b/)?.[1]) ?? undefined,
    baths: num(found(/([\d.]+)\s*ba\b/)?.[1]) ?? undefined,
    sqft: num(found(/([\d,]+)\s*ft/)?.[1]),
    availableOn: free ? freeFrom(free, today) : null,
    features,
    photos: pictures ? (JSON.parse(pictures[1]) as { url: string }[]).map(p => p.url.replace("_600x450", "_1200x900")) : [],
    body: plain(body.replace(/<div class="print-information[\s\S]*?<\/div>\s*<\/div>/, "")).slice(0, BODY),
    complete: true,
    form: filled({
      kind: kind.find(([re]) => has(re))?.[1],
      laundry: has(/w\/d in unit/) ? "suite" : has(/laundry (in bldg|on site)/) ? "shared" : has(/no laundry|w\/d hookups/) ? "none" : undefined,
      parking: has(/garage|carport|off-street parking|valet parking/) ? "included" : has(/street parking/) ? "street" : has(/^no parking$/) ? "none" : undefined,
      pets: has(/(cats|dogs) are ok/) ? "ok" : undefined,
      furnished: has(/^furnished$/) ? "yes" : undefined,
    }),
  };
}

// ---- zumper (padmapper is the same listings) ----

// It has a page for exactly 1, 2 and 3 beds, and one for 4 and up.
export function zumperSearches(s: HomeSettings): string[] {
  const pages = [];
  for (let n = Math.max(1, Math.floor(s.minBeds)); n <= 3; n++) pages.push(`${n}-beds`);
  return [...pages, "4+beds"].map(p => `https://www.zumper.com/apartments-for-rent/vancouver-bc/${p}`);
}

// The JSON object that starts at `from`, however deep.
function objectAt(text: string, from: number): string {
  let depth = 0;
  let quoted = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(from, i + 1);
  }
  throw new Error("the page is cut short");
}

type ZumperListing = {
  listing_id: number;
  title: string | null;
  address: string | null;
  building_name: string | null;
  neighborhood_name: string | null;
  url: string;
  lat: number;
  lng: number;
  min_price: number | null;
  max_bedrooms: number | null;
  max_all_bathrooms: [number, number] | null;
  max_square_feet: number | null;
  date_available: string | null;
  image_ids: number[] | null;
  pets: number[] | null;
  amenity_tags: string[] | null;
  building_amenity_tags: string[] | null;
  short_description: string | null;
  min_lease_days: number | null;
};
const zumperForm = (l: Pick<ZumperListing, "min_lease_days">, features: Feature[]) =>
  filled({
    lease: l.min_lease_days && l.min_lease_days >= 28 ? String(Math.round(l.min_lease_days / 30.4)) : undefined,
    laundry: features.includes("laundry") ? "suite" : undefined,
    furnished: features.includes("furnished") ? "yes" : undefined,
  });

export function readZumper(html: string): Found[] {
  const start = html.match(/__PRELOADED_STATE__\s*=\s*(?=\{)/);
  if (!start) throw new Error("zumper's results page has changed");
  const state = JSON.parse(objectAt(html, start.index! + start[0].length));
  const lists = state.currentSearch?.listables;
  if (!Array.isArray(lists?.listables)) throw new Error("zumper's results page has changed");
  return ([...(lists.featured ?? []), ...lists.listables] as ZumperListing[]).map(l => {
    const own = (l.amenity_tags ?? []).join("|");
    const all = `${own}|${(l.building_amenity_tags ?? []).join("|")}`;
    const features: Feature[] = [];
    if (/In-Unit Laundry|Washer In-Suite/i.test(all)) features.push("laundry");
    if (/Parking/i.test(all)) features.push("parking");
    if (l.pets?.length) features.push("pets");
    if (/\bFurnished/i.test(own)) features.push("furnished");
    if (/Air Condition/i.test(all)) features.push("ac");
    return {
      source: "zumper" as const,
      sourceId: String(l.listing_id),
      url: `https://www.zumper.com${l.url}`,
      title: l.building_name || l.title || l.address || "home",
      price: num(l.min_price),
      beds: num(l.max_bedrooms),
      // full baths, then half ones
      baths: l.max_all_bathrooms ? l.max_all_bathrooms[0] + l.max_all_bathrooms[1] / 2 : null,
      sqft: num(l.max_square_feet) || null,
      lat: l.lat,
      lon: l.lng,
      area: [l.address, l.neighborhood_name].filter(Boolean).join(", "),
      availableOn: day(l.date_available),
      features,
      photos: (l.image_ids ?? []).map(id => `https://img.zumpercdn.com/${id}/1280x960`),
      body: l.short_description ?? "",
      complete: true,
      form: zumperForm(l, features),
    };
  });
}

// The results cut the description short. Its own page has it all, or its
// building's page does.
export function readZumperListing(html: string, id: string): Page {
  const start = html.match(/__PRELOADED_STATE__\s*=\s*(?=\{)/);
  const data = start && JSON.parse(objectAt(html, start.index! + start[0].length)).detail?.entity?.data;
  if (!data) throw new Error("zumper's listing page has changed");
  const own = [data, ...(data.floorplan_listings ?? [])].find(l => String(l.listing_id) === id);
  const body = [own?.description, own === data ? null : data.description].filter(Boolean).join("\n\n");
  return { ...(body && { body: plain(body).slice(0, BODY) }), ...(own?.date_available && { availableOn: day(own.date_available) }) };
}

// ---- kijiji ----

// The newest of everything, and the newest 3-bedrooms (the one size it has a
// page for that I know of).
export function kijijiSearches(s: HomeSettings): string[] {
  const base = "https://www.kijiji.ca/b-apartments-condos/vancouver";
  const all = [`${base}/c37l1700287`, `${base}/page-2/c37l1700287`];
  return s.minBeds <= 3 ? [all[0], `${base}/3+bedrooms/c37l1700287a27949001`, `${base}/3+bedrooms/page-2/c37l1700287a27949001`] : all;
}

type KijijiListing = {
  id: string;
  title: string;
  description: string | null;
  url: string;
  imageUrls: string[] | null;
  price: { amount?: number | null } | null;
  location: { name: string; address: string | null; coordinates: { latitude: number; longitude: number } | null };
  attributes: { all: { canonicalName: string; canonicalValues: string[] }[] };
};

export function readKijiji(html: string): Found[] {
  const data = html.match(/id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  const state = data && JSON.parse(data[1]).props?.pageProps?.__APOLLO_STATE__;
  if (!state) throw new Error("kijiji's results page has changed");
  return Object.entries(state as Record<string, KijijiListing>)
    .filter(([key]) => key.startsWith("RealEstateListing:"))
    .flatMap(([, l]) => {
      const at = l.location?.coordinates;
      if (!at) return [];
      const attr = new Map(l.attributes.all.map(a => [a.canonicalName, a.canonicalValues[0]]));
      // 0 is also what it says when nobody filled it in, so only a 1 counts
      const bills = ["hydro", "heat", "water"].filter(k => attr.get(k) === "1").length;
      const kind = { "basement-apartment": "basement", house: "house", townhouse: "townhouse", "duplex-triplex": "duplex", apartment: "apartment", condo: "apartment" }[attr.get("unittype") ?? ""];
      const features: Feature[] = [];
      if (attr.get("laundryinunit") === "1") features.push("laundry");
      if (Number(attr.get("numberparkingspots")) > 0) features.push("parking");
      if (["1", "limited"].includes(attr.get("petsallowed") ?? "")) features.push("pets");
      if (attr.get("furnished") === "1") features.push("furnished");
      if (attr.get("airconditioning") === "1") features.push("ac");
      const baths = num(attr.get("numberbathrooms"));
      const cents = num(l.price?.amount);
      return {
        source: "kijiji" as const,
        sourceId: l.id,
        url: l.url,
        title: l.title,
        price: cents === null ? null : cents / 100,
        beds: num(attr.get("numberbedrooms")),
        baths: baths === null ? null : baths / 10, // 25 is two and a half
        sqft: num(attr.get("areainfeet")) || null,
        lat: at.latitude,
        lon: at.longitude,
        area: l.location.address || l.location.name,
        availableOn: day(attr.get("dateavailable")),
        features,
        photos: (l.imageUrls ?? []).map(u => u.replace("kijijica-200-jpg", "kijijica-1600-webp")),
        body: l.description ?? "",
        complete: true,
        form: filled({
          kind,
          utilities: bills === 3 ? "all" : bills ? "some" : undefined,
          laundry: features.includes("laundry") ? "suite" : attr.get("laundryinbuilding") === "1" ? "shared" : undefined,
          parking: features.includes("parking") ? "included" : undefined,
          pets: { "1": "ok", limited: "ask", "0": "no" }[attr.get("petsallowed") ?? ""],
          furnished: features.includes("furnished") ? "yes" : undefined,
          lease: { "one-year": "12", "month-to-month": "1" }[attr.get("agreementtype") ?? ""],
        }),
      };
    });
}

// The results cut the description short here too.
export function readKijijiListing(html: string, id: string): Page {
  const data = html.match(/id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  const state = data && JSON.parse(data[1]).props?.pageProps?.__APOLLO_STATE__;
  const own = (state as Record<string, KijijiListing> | null)?.[`RealEstateListing:${id}`];
  if (!own) throw new Error("kijiji's listing page has changed");
  // realtor.ca's small print
  return { body: plain(own.description ?? "").replace(/\s*The trademarks MLS®[\s\S]*$/, "").slice(0, BODY) };
}
