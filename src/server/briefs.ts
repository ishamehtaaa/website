import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { and, eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { loadFlights, type Trip } from "./flights";

// Trip briefs: for each place on an upcoming trip, a short guide to what's
// worth doing there (backed by what real people say, with links), what's on
// during the trip's dates, and a day-by-day plan. Made by Claude with web
// search, in the background, so they're ready by the time I look.
//
// Three kinds of work, each saved in the database (db/schema.ts):
//   guide      per place, shared by every trip there; redone every 6 months
//   events     per trip and place: what's on during those dates
//   itinerary  per trip and place, from the guide and events; no searching,
//              so changing a place's interests only redoes this
//
// The queue is the database itself: rows are pending until a worker in this
// process makes them. A row left "working" by a restart is picked up again.

export const INTERESTS = ["food", "outdoors", "neighbourhoods", "slow"] as const;
export type Interest = (typeof INTERESTS)[number];
export const DEFAULT_INTERESTS: Interest[] = ["food", "outdoors", "neighbourhoods"];

export type Source = { title: string; url: string; who: string };
export type Category = "food" | "outdoors" | "neighbourhoods";
export type GuideItem = {
  title: string;
  category: Category;
  why: string;
  how: string;
  time_needed: string;
  sources: Source[];
};
export type Guide = {
  summary: string;
  stay: { area: string; why: string };
  getting_around: string;
  items: GuideItem[];
  skip: { what: string; why: string }[];
};
export type TripEvent = { title: string; when: string; what: string; how: string; sources: Source[] };
export type Events = { season: string; events: TripEvent[] };
export type Itinerary = {
  days: { date: string; title: string; plan: { when: "morning" | "afternoon" | "evening"; what: string }[] }[];
};

const MODEL = "claude-opus-5-5";
const GUIDE_MAX_AGE_DAYS = 180;
const RETRY_FAILED_HOURS = 6;
const STUCK_MINUTES = 30; // a job "working" this long was cut off
// guides and events made in a day, at most: each is a batch of web searches
const DAILY_LIMIT = Number(process.env.BRIEF_JOBS_PER_DAY || 30);

type Status = "pending" | "working" | "ready" | "failed";
const now = () => new Date().toISOString();
const hoursSince = (iso: string | null) => (iso ? (Date.now() - Date.parse(iso)) / 3_600_000 : Infinity);

export const briefsEnabled = () => !!process.env.ANTHROPIC_API_KEY;

// ---- reading ----

function parse<T>(json: string | null): T | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

export function interestsFor(code: string): Interest[] {
  const row = getDb().select().from(t.travelPlacePrefs).where(eq(t.travelPlacePrefs.code, code)).get();
  const saved = parse<string[]>(row?.interests ?? null);
  return saved ? INTERESTS.filter(i => saved.includes(i)) : DEFAULT_INTERESTS;
}

const interestsKey = (list: Interest[]) => [...list].sort().join(",");

export type BriefView = {
  status: Status | "none";
  error: string | null;
  guide: Guide | null;
  events: Events | null;
  itinerary: Itinerary | null;
  interests: Interest[];
  madeAt: string | null;
};

// Everything the brief page shows for one place on one trip. What's already
// made shows while a redo is under way.
export function briefFor(trip: Trip, code: string): BriefView {
  const db = getDb();
  const guide = db.select().from(t.travelGuides).where(eq(t.travelGuides.code, code)).get();
  const brief = db
    .select()
    .from(t.travelTripBriefs)
    .where(and(eq(t.travelTripBriefs.tripId, trip.id), eq(t.travelTripBriefs.code, code)))
    .get();
  const sameDates = brief && brief.depart === trip.depart && brief.returnOn === trip.return;
  const statuses = [guide?.status, sameDates ? brief.status : guide ? "pending" : undefined].filter(Boolean) as Status[];
  const status: BriefView["status"] = !statuses.length
    ? "none"
    : statuses.includes("failed")
      ? "failed"
      : statuses.every(s => s === "ready")
        ? "ready"
        : statuses.includes("working")
          ? "working"
          : "pending";
  return {
    status,
    error: guide?.status === "failed" ? guide.error : sameDates && brief.status === "failed" ? brief.error : null,
    guide: parse<Guide>(guide?.body ?? null),
    events: sameDates ? parse<Events>(brief.events) : null,
    itinerary: sameDates ? parse<Itinerary>(brief.itinerary) : null,
    interests: interestsFor(code),
    madeAt: guide?.madeAt ?? null,
  };
}

// A trip's places: the ones it has prices for and the ones it doesn't yet.
export function tripPlaces(trip: Trip): { code: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const f of trip.fares) seen.set(f.dest, f.dest_name);
  for (const m of trip.missing) seen.set(m.dest, m.dest_name);
  return [...seen].map(([code, name]) => ({ code, name }));
}

// ---- changing ----

export function setInterests(code: string, list: Interest[]) {
  const db = getDb();
  const interests = JSON.stringify(INTERESTS.filter(i => list.includes(i)));
  db.insert(t.travelPlacePrefs)
    .values({ code, interests })
    .onConflictDoUpdate({ target: t.travelPlacePrefs.code, set: { interests } })
    .run();
  // made briefs keep their events; only the plan is redone (see plan())
}

// Start a place over: a new guide, and new events and plans for its trips.
// What's there keeps showing until the new one is made.
export function redo(code: string) {
  const db = getDb();
  db.update(t.travelGuides).set({ status: "pending", error: null }).where(eq(t.travelGuides.code, code)).run();
  // events are searched again; the old plan shows until the new one is made
  db.update(t.travelTripBriefs).set({ status: "pending", error: null, events: null, madeFor: null }).where(eq(t.travelTripBriefs.code, code)).run();
}

// ---- the queue ----

// Marks what upcoming trips still need. Cheap: a few queries, no calls.
function plan(trips: Trip[], today: string) {
  const db = getDb();
  const due = (status: Status, attemptAt: string | null, madeAt: string | null) =>
    (status === "failed" && hoursSince(attemptAt) > RETRY_FAILED_HOURS) ||
    (status === "working" && hoursSince(attemptAt) * 60 > STUCK_MINUTES) ||
    (status === "ready" && hoursSince(madeAt) > GUIDE_MAX_AGE_DAYS * 24);

  for (const trip of trips.filter(w => w.return >= today)) {
    for (const p of tripPlaces(trip)) {
      const g = db.select().from(t.travelGuides).where(eq(t.travelGuides.code, p.code)).get();
      if (!g) db.insert(t.travelGuides).values({ code: p.code, name: p.name }).run();
      else if (due(g.status, g.attemptAt, g.madeAt))
        db.update(t.travelGuides).set({ status: "pending" }).where(eq(t.travelGuides.code, p.code)).run();

      const where = and(eq(t.travelTripBriefs.tripId, trip.id), eq(t.travelTripBriefs.code, p.code));
      const b = db.select().from(t.travelTripBriefs).where(where).get();
      const fresh = { depart: trip.depart, returnOn: trip.return, status: "pending" as const, events: null, itinerary: null, madeFor: null, error: null };
      if (!b) db.insert(t.travelTripBriefs).values({ tripId: trip.id, code: p.code, ...fresh }).run();
      else if (b.depart !== trip.depart || b.returnOn !== trip.return) db.update(t.travelTripBriefs).set(fresh).where(where).run();
      else if (
        (b.status === "failed" && hoursSince(b.attemptAt) > RETRY_FAILED_HOURS) ||
        (b.status === "working" && hoursSince(b.attemptAt) * 60 > STUCK_MINUTES) ||
        (b.status === "ready" && b.madeFor !== interestsKey(interestsFor(p.code)))
      )
        db.update(t.travelTripBriefs).set({ status: "pending" }).where(where).run();
    }
  }
}

// Searches started today, against the daily limit.
function searchedToday(): number {
  const day = now().slice(0, 10);
  const db = getDb();
  const guides = db.select({ a: t.travelGuides.attemptAt }).from(t.travelGuides).all();
  const briefs = db.select({ a: t.travelTripBriefs.attemptAt }).from(t.travelTripBriefs).all();
  return [...guides, ...briefs].filter(r => r.a?.startsWith(day)).length;
}

// the running worker, and the trips as the latest page view saw them
const worker = globalThis as unknown as { __briefs?: Promise<void>; __briefTrips?: Trip[] };

// Brings briefs for these trips up to date, in the background. Safe to call
// on every page view: it only plans, and starts the worker if it's idle.
export function topUp(trips: Trip[], today: string) {
  if (!briefsEnabled()) return;
  plan(trips, today);
  worker.__briefTrips = trips;
  worker.__briefs ??= work().finally(() => {
    worker.__briefs = undefined;
  });
}

async function work() {
  const db = getDb();
  for (;;) {
    const guide = db.select().from(t.travelGuides).where(eq(t.travelGuides.status, "pending")).get();
    if (guide) {
      if (searchedToday() >= DAILY_LIMIT) return;
      await makeGuide(guide.code, guide.name);
      continue;
    }
    // a trip brief whose place's guide is made
    const brief = db
      .select()
      .from(t.travelTripBriefs)
      .innerJoin(t.travelGuides, eq(t.travelGuides.code, t.travelTripBriefs.code))
      .where(and(eq(t.travelTripBriefs.status, "pending"), eq(t.travelGuides.status, "ready")))
      .get();
    if (!brief) return;
    const b = brief.travel_trip_briefs;
    const trip = worker.__briefTrips?.find(w => w.id === b.tripId);
    const guideBody = parse<Guide>(brief.travel_guides.body);
    if (!trip || !guideBody) {
      // a trip that's gone (or a guide that won't read): nothing to make it for
      db.delete(t.travelTripBriefs).where(and(eq(t.travelTripBriefs.tripId, b.tripId), eq(t.travelTripBriefs.code, b.code))).run();
      continue;
    }
    if (!b.events && searchedToday() >= DAILY_LIMIT) return;
    await makeTripBrief(trip, b.code, brief.travel_guides.name, guideBody, parse<Events>(b.events));
  }
}

async function makeGuide(code: string, name: string) {
  const db = getDb();
  const where = eq(t.travelGuides.code, code);
  db.update(t.travelGuides).set({ status: "working", attemptAt: now() }).where(where).run();
  try {
    const body = await researchGuide(name, code);
    db.update(t.travelGuides).set({ status: "ready", body: JSON.stringify(body), error: null, madeAt: now() }).where(where).run();
  } catch (err) {
    console.error(`brief: guide for ${code} failed:`, err);
    db.update(t.travelGuides).set({ status: "failed", error: errorText(err) }).where(where).run();
  }
}

async function makeTripBrief(trip: Trip, code: string, name: string, guide: Guide, had: Events | null) {
  const db = getDb();
  const where = and(eq(t.travelTripBriefs.tripId, trip.id), eq(t.travelTripBriefs.code, code));
  const interests = interestsFor(code);
  // only a brief without events searches; one that has them just re-plans
  db.update(t.travelTripBriefs).set({ status: "working", ...(had ? {} : { attemptAt: now() }) }).where(where).run();
  try {
    const events = had ?? (await researchEvents(name, trip.depart, trip.return));
    const itinerary = await planDays(name, trip, guide, events, interests);
    db.update(t.travelTripBriefs)
      .set({
        status: "ready",
        events: JSON.stringify(events),
        itinerary: JSON.stringify(itinerary),
        madeFor: interestsKey(interests),
        error: null,
        madeAt: now(),
      })
      .where(where)
      .run();
  } catch (err) {
    console.error(`brief: ${trip.id}/${code} failed:`, err);
    db.update(t.travelTripBriefs)
      .set({ status: "failed", error: errorText(err), ...(had ? { events: JSON.stringify(had) } : {}) })
      .where(where)
      .run();
  }
}

function errorText(err: unknown): string {
  if (err instanceof Anthropic.APIError) return `Claude said no (${err.status})`;
  return err instanceof Error ? err.message : "something went wrong";
}

// ---- talking to Claude ----

let client: Anthropic | undefined;
const anthropic = () => (client ??= new Anthropic());

// Fallbacks: if the model declines, the API re-runs the request on another.
const COMMON = {
  model: MODEL,
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default" as const,
};

// Research with web search: returns Claude's notes, plus every URL its
// searches turned up, so sources can be checked against what was really found.
async function research(system: string, prompt: string, maxSearches: number) {
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
  const urls = new Set<string>();
  let container: string | undefined;
  for (let turn = 0; turn < 6; turn++) {
    const res = await anthropic().beta.messages.create({
      ...COMMON,
      max_tokens: 16000,
      output_config: { effort: "medium" },
      system,
      tools: [{ type: "web_search_20260318", name: "web_search", max_uses: maxSearches }],
      messages,
      ...(container ? { container } : {}),
    });
    container = res.container?.id ?? container;
    for (const block of res.content) {
      if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
        for (const r of block.content) urls.add(r.url);
      }
    }
    if (res.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: res.content });
      continue;
    }
    if (res.stop_reason === "refusal") throw new Error("Claude declined to research this");
    if (res.stop_reason === "max_tokens") throw new Error("the research ran out of room");
    const notes = res.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map(b => b.text)
      .join("")
      .trim();
    if (!notes) throw new Error("the research came back empty");
    return { notes, urls };
  }
  throw new Error("the research didn't finish");
}

// Turns notes into JSON of a fixed shape (structured outputs: no tools here).
async function shape<T>(system: string, prompt: string, schema: Record<string, unknown>): Promise<T> {
  const res = await anthropic().beta.messages.create({
    ...COMMON,
    max_tokens: 16000,
    output_config: { effort: "low", format: { type: "json_schema", schema } },
    system,
    messages: [{ role: "user", content: prompt }],
  });
  if (res.stop_reason === "refusal") throw new Error("Claude declined to write this up");
  if (res.stop_reason === "max_tokens") throw new Error("the write-up ran out of room");
  const text = res.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map(b => b.text)
    .join("");
  return JSON.parse(text) as T;
}

// Only links the searches actually returned: a made-up URL is worse than none.
const keepFound = (sources: Source[], urls: Set<string>) => sources.filter(s => urls.has(s.url));

const VOICE =
  "Write like a well-travelled friend texting advice: plain, specific, short. No hype, no filler adjectives, no 'hidden gem', no 'nestled'.";

const RESEARCH_SYSTEM = `You research travel for someone planning a short getaway. They want to know what's actually worth doing, not what a tourist board says. Lean on what real people say: Reddit threads, local forums, locals' and travellers' personal blogs, recent reviews. Treat SEO listicles, "top 10" pages and sponsored content as weak evidence unless real people back them up. Prefer anything from the last two years, and say so when something may have changed or closed. Write your findings as notes, and put the URL of the page each point came from right after it.`;

async function researchGuide(name: string, code: string): Promise<Guide> {
  const { notes, urls } = await research(
    RESEARCH_SYSTEM,
    `Place: ${name} (the airport is ${code}).

Find what's worth doing there across:
- food and drink: where locals eat, markets, cafés, bars
- outdoors: hikes, swims, beaches, day trips into nature
- neighbourhoods: areas to wander, local life, culture

For each pick, find the practical how: getting there, whether to book ahead and how far, the best time of day, rough cost. Also find the best area to stay for a short trip, how to get around, and the tourist traps people say to skip.`,
    12,
  );
  const guide = await shape<Guide>(
    `You turn travel research notes into a short guide. ${VOICE}`,
    `Turn these notes on ${name} into the guide.

- summary: one or two sentences on what the place is like for a short trip.
- items: 8 to 14 picks across the three categories, the ones the notes back best. "why" is what people like about it, in a sentence. "how" is the practical steps in one or two sentences. time_needed is like "2–3h" or "half a day".
- sources: for each pick, the pages from the notes that back it, using only URLs that appear in the notes. "who" says who's talking, like "r/MexicoCity thread, 2025" or "local food blog".
- skip: up to 4 tourist traps the notes warn about.

Notes:
${notes}`,
    GUIDE_SCHEMA,
  );
  return { ...guide, items: guide.items.map(i => ({ ...i, sources: keepFound(i.sources, urls) })) };
}

async function researchEvents(name: string, depart: string, returnOn: string): Promise<Events> {
  const { notes, urls } = await research(
    RESEARCH_SYSTEM,
    `Place: ${name}. Dates: ${depart} to ${returnOn}.

What's on there during those dates? Festivals, public holidays, markets, concerts, sports, seasonal things (a bloom, a migration, a harvest), and anything that changes plans: holidays that close things, big events that fill hotels. Look for this year's dates where they've been published, and say when a date isn't confirmed yet. Also what the weather and crowds are usually like then.`,
    6,
  );
  const events = await shape<Events>(
    `You turn travel research notes into a short list. ${VOICE}`,
    `Turn these notes into what's on in ${name} from ${depart} to ${returnOn}.

- season: one or two sentences on weather and crowds then.
- events: only things on during those dates (or that affect them), at most 6. "when" is the date or dates, marked "(unconfirmed)" when the notes say so. "how" is how to go: tickets, booking, where.
- sources: only URLs that appear in the notes.

If nothing is on, leave events empty.

Notes:
${notes}`,
    EVENTS_SCHEMA,
  );
  return { ...events, events: events.events.map(e => ({ ...e, sources: keepFound(e.sources, urls) })) };
}

async function planDays(name: string, trip: Trip, guide: Guide, events: Events, interests: Interest[]): Promise<Itinerary> {
  const slow = interests.includes("slow");
  const likes = interests.filter(i => i !== "slow");
  return shape<Itinerary>(
    `You plan short trips. ${VOICE}`,
    `Plan a trip to ${name}, ${trip.depart} to ${trip.return} (${trip.nights} nights): one entry per day, dates included.

They're keenest on: ${likes.length ? likes.join(", ") : "a bit of everything"}.
Pace: ${slow ? "slow. One main thing a day, lots of downtime." : "relaxed but full. Two or three things a day."}

- Assume they land around midday on the first day and fly out around midday on the last, so keep those days light.
- Use picks from the guide and events below, by name, so they can look them up there. Put events on their dates.
- Group each day by area, so they're not crossing town back and forth.
- Each day: a short title, then a line or two for morning, afternoon or evening (skip the parts of the day with nothing planned). Each line under 20 words.

Guide:
${JSON.stringify({ stay: guide.stay, items: guide.items.map(({ title, category, why, time_needed }) => ({ title, category, why, time_needed })) })}

What's on:
${JSON.stringify(events.events.map(({ title, when, what }) => ({ title, when, what })))}`,
    ITINERARY_SCHEMA,
  );
}

// ---- the shapes, as JSON schema (structured outputs) ----

const str = { type: "string" };
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const SOURCES = { type: "array", items: obj({ title: str, url: str, who: str }) };

const GUIDE_SCHEMA = obj({
  summary: str,
  stay: obj({ area: str, why: str }),
  getting_around: str,
  items: {
    type: "array",
    items: obj({
      title: str,
      category: { type: "string", enum: ["food", "outdoors", "neighbourhoods"] },
      why: str,
      how: str,
      time_needed: str,
      sources: SOURCES,
    }),
  },
  skip: { type: "array", items: obj({ what: str, why: str }) },
});

const EVENTS_SCHEMA = obj({
  season: str,
  events: { type: "array", items: obj({ title: str, when: str, what: str, how: str, sources: SOURCES }) },
});

const ITINERARY_SCHEMA = obj({
  days: {
    type: "array",
    items: obj({
      date: str,
      title: str,
      plan: { type: "array", items: obj({ when: { type: "string", enum: ["morning", "afternoon", "evening"] }, what: str }) },
    }),
  },
});

// After a change from the brief page: plan again against the scanner's
// current trips (the page view that follows would too, but this starts now).
export async function topUpNow() {
  const loaded = await loadFlights();
  if ("data" in loaded) topUp(loaded.data.windows, loaded.data.meta.today);
}
