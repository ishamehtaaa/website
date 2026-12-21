import "server-only";
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { and, eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { loadFlights, type Trip } from "./flights";

// Trip briefs: for each place on an upcoming trip, a day-by-day plan concrete
// enough to follow (what to do, where exactly, what to rent or book, when),
// what's on during the dates, and the guide the plan was made from. Made by
// Claude with web search, in the background, so they're ready when I look.
//
// Three kinds of work, each saved in the database (db/schema.ts):
//   guide      per place, shared by every trip there; redone every 6 months
//   events     per trip and place: what's on during those dates, and the
//              forecast once there is one. Searched when the brief is made,
//              then again about 30, 7 and 3 days out.
//   itinerary  per trip and place, from the guide and events, with its own
//              searches to pin down the details.
//
// A plan isn't redone on a timer. Every page view checks what it was made
// from (dates, work days, interests, the guide, what's on) and re-plans only
// when one of those changed, saying which.
//
// The queue is the database itself: rows are pending until a worker in this
// process makes them. A row left "working" by a restart is picked up again.

export const INTERESTS = ["food", "outdoors", "neighbourhoods", "slow"] as const;
export type Interest = (typeof INTERESTS)[number];
export const DEFAULT_INTERESTS: Interest[] = ["food", "outdoors", "neighbourhoods"];

export type Source = { title: string; url: string; who: string };
export type Category = "food" | "outdoors" | "neighbourhoods";
export type GuideItem = {
  title: string; // an action: "Snorkel off Kaimana Beach"
  category: Category;
  area: string;
  why: string;
  how: string;
  time_needed: string;
  book_ahead: string; // "" when there's nothing to book
  sources: Source[];
};
export type Base = { area: string; why: string; good_for: string };
export type Guide = {
  v: number;
  summary: string;
  bases: Base[];
  getting_around: string;
  items: GuideItem[];
  skip: { what: string; why: string }[];
};
export type TripEvent = { title: string; when: string; what: string; how: string; sources: Source[] };
export type Events = { season: string; weather: string; events: TripEvent[]; checked: string };
export type DayKind = "arrive" | "off" | "wfh" | "leave";
export type Slot = { time: string; what: string; where: string; how: string; source: string };
export type PlanDay = { date: string; kind: DayKind; base: string; title: string; slots: Slot[]; rainy: string };
export type Itinerary = {
  v: number;
  reason: string; // why it was re-planned; "" for the first plan
  bases: { area: string; from: string; to: string; why: string }[];
  book_now: { what: string; by: string; why: string }[];
  days: PlanDay[];
};

// bump these to have every guide or plan made again in the new shape
const GUIDE_VERSION = 2;
const PLAN_VERSION = 2;

const MODEL = "claude-opus-5-5";
const GUIDE_MAX_AGE_DAYS = 180;
const RETRY_FAILED_HOURS = 6;
const STUCK_MINUTES = 30; // a job "working" this long was cut off
const SETTLE_MS = 60_000; // after an interests change, wait this long before re-planning
const FORECAST_DAYS = 10; // closer than this, events look up the forecast too
// jobs started in a day, at most: each is a batch of web searches
const DAILY_LIMIT = Number(process.env.BRIEF_JOBS_PER_DAY || 30);

type Status = "pending" | "working" | "ready" | "failed";
const now = () => new Date().toISOString();
const hoursSince = (iso: string | null) => (iso ? (Date.now() - Date.parse(iso)) / 3_600_000 : Infinity);
const DAY_MS = 86_400_000;
const dayMs = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const daysUntil = (from: string, to: string) => Math.round((dayMs(to) - dayMs(from)) / DAY_MS);
const weekday = (iso: string) => new Intl.DateTimeFormat("en", { timeZone: "UTC", weekday: "long" }).format(dayMs(iso));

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
const parseGuide = (json: string | null) => {
  const g = parse<Guide>(json);
  return g?.v === GUIDE_VERSION ? g : null;
};
const parsePlan = (json: string | null) => {
  const p = parse<Itinerary>(json);
  return p?.v === PLAN_VERSION ? p : null;
};

export function interestsFor(code: string): Interest[] {
  const row = getDb().select().from(t.travelPlacePrefs).where(eq(t.travelPlacePrefs.code, code)).get();
  const saved = parse<string[]>(row?.interests ?? null);
  return saved ? INTERESTS.filter(i => saved.includes(i)) : DEFAULT_INTERESTS;
}

const interestsKey = (list: Interest[]) => [...list].sort().join(",");

// The trip's days, each with what kind of day it is.
export function tripDays(trip: Trip): { date: string; weekday: string; kind: DayKind }[] {
  const out = [];
  for (let d = trip.depart; d <= trip.return; d = new Date(dayMs(d) + DAY_MS).toISOString().slice(0, 10)) {
    const kind: DayKind = d === trip.depart ? "arrive" : d === trip.return ? "leave" : trip.wfh.includes(d) ? "wfh" : "off";
    out.push({ date: d, weekday: weekday(d), kind });
  }
  return out;
}

export type BriefView = {
  status: Status | "none";
  error: string | null;
  guide: Guide | null;
  events: Events | null;
  itinerary: Itinerary | null;
  interests: Interest[];
  madeAt: string | null; // the guide
  plannedAt: string | null;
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
  const itinerary = sameDates ? parsePlan(brief.itinerary) : null;
  return {
    status,
    error: guide?.status === "failed" ? guide.error : sameDates && brief.status === "failed" ? brief.error : null,
    guide: parseGuide(guide?.body ?? null),
    events: sameDates ? parse<Events>(brief.events) : null,
    itinerary,
    interests: interestsFor(code),
    madeAt: guide?.madeAt ?? null,
    plannedAt: itinerary ? (brief?.madeAt ?? null) : null,
  };
}

// A trip's places: the ones it has prices for and the ones it doesn't yet.
export function tripPlaces(trip: Trip): { code: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const f of trip.fares) seen.set(f.dest, f.dest_name);
  for (const m of trip.missing) seen.set(m.dest, m.dest_name);
  return [...seen].map(([code, name]) => ({ code, name }));
}

// ---- what a plan was made from ----

// Everything a plan depends on. Saved with the plan (as madeFor); a plan
// whose inputs no longer match is made again, and says what changed.
type Inputs = { dates: string; work: string; interests: string; guide: string; events: string };

function inputsFor(trip: Trip, code: string, guideMadeAt: string | null, events: Events): Inputs {
  const what = JSON.stringify([events.weather ?? "", events.events.map(e => [e.title, e.when])]);
  return {
    dates: `${trip.depart}/${trip.return}`,
    work: [...trip.wfh].sort().join(","),
    interests: interestsKey(interestsFor(code)),
    guide: guideMadeAt ?? "",
    events: createHash("sha1").update(what).digest("hex").slice(0, 12),
  };
}

const CHANGED: Record<keyof Inputs, string> = {
  dates: "the trip's dates changed",
  work: "work days changed",
  interests: "what it leans towards changed",
  guide: "the guide was redone",
  events: "what's on or the forecast changed",
};

function whatChanged(before: string | null, after: Inputs): string {
  const old = parse<Partial<Inputs>>(before);
  if (!old || typeof old !== "object") return "";
  return (Object.keys(after) as (keyof Inputs)[])
    .filter(k => old[k] !== after[k])
    .map(k => CHANGED[k])
    .join(", ");
}

// Events are looked at again as the trip nears: when the brief is made, then
// about 30, 7 and 3 days out (the last one with the forecast).
const stage = (day: string, depart: string) => {
  const d = daysUntil(day, depart);
  return d > 30 ? 0 : d > 7 ? 1 : d > 3 ? 2 : 3;
};

// ---- changing ----

// the running worker, the trips as the latest page view saw them, and when
// each place's interests last changed
const worker = globalThis as unknown as {
  __briefs?: Promise<void>;
  __briefTrips?: Trip[];
  __toggled?: Map<string, number>;
  __soon?: ReturnType<typeof setTimeout>;
};
const toggled = () => (worker.__toggled ??= new Map());
const settling = (code: string) => Date.now() - (toggled().get(code) ?? 0) < SETTLE_MS;

export function setInterests(code: string, list: Interest[]) {
  const db = getDb();
  const interests = JSON.stringify(INTERESTS.filter(i => list.includes(i)));
  db.insert(t.travelPlacePrefs)
    .values({ code, interests })
    .onConflictDoUpdate({ target: t.travelPlacePrefs.code, set: { interests } })
    .run();
  // the plan is redone once the clicking stops (see plan() and topUpSoon())
  toggled().set(code, Date.now());
}

// Start a place over: a new guide, and new events and plans for its trips.
// What's there keeps showing until the new one is made.
export function redo(code: string) {
  const db = getDb();
  db.update(t.travelGuides).set({ status: "pending", error: null }).where(eq(t.travelGuides.code, code)).run();
  db.update(t.travelTripBriefs).set({ status: "pending", error: null, events: null, madeFor: null }).where(eq(t.travelTripBriefs.code, code)).run();
}

// ---- the queue ----

// Marks what upcoming trips still need. Cheap: a few queries, no calls.
function plan(trips: Trip[], today: string) {
  const db = getDb();
  const retry = (status: Status, attemptAt: string | null) =>
    (status === "failed" && hoursSince(attemptAt) > RETRY_FAILED_HOURS) ||
    (status === "working" && hoursSince(attemptAt) * 60 > STUCK_MINUTES);

  for (const trip of trips.filter(w => w.return >= today)) {
    for (const p of tripPlaces(trip)) {
      const g = db.select().from(t.travelGuides).where(eq(t.travelGuides.code, p.code)).get();
      if (!g) db.insert(t.travelGuides).values({ code: p.code, name: p.name }).run();
      else if (
        retry(g.status, g.attemptAt) ||
        (g.status === "ready" && (hoursSince(g.madeAt) > GUIDE_MAX_AGE_DAYS * 24 || !parseGuide(g.body)))
      )
        db.update(t.travelGuides).set({ status: "pending" }).where(eq(t.travelGuides.code, p.code)).run();

      const where = and(eq(t.travelTripBriefs.tripId, trip.id), eq(t.travelTripBriefs.code, p.code));
      const b = db.select().from(t.travelTripBriefs).where(where).get();
      const fresh = { depart: trip.depart, returnOn: trip.return, status: "pending" as const, events: null, itinerary: null, madeFor: null, error: null };
      if (!b) {
        db.insert(t.travelTripBriefs).values({ tripId: trip.id, code: p.code, ...fresh }).run();
        continue;
      }
      if (b.depart !== trip.depart || b.returnOn !== trip.return) {
        db.update(t.travelTripBriefs).set(fresh).where(where).run();
        continue;
      }
      if (retry(b.status, b.attemptAt)) {
        db.update(t.travelTripBriefs).set({ status: "pending" }).where(where).run();
        continue;
      }
      if (b.status !== "ready") continue;
      const events = parse<Events>(b.events);
      if (events && trip.depart > today && stage(today, trip.depart) > stage(events.checked ?? "0000-01-01", trip.depart)) {
        // time to look at what's on again; the plan only changes if that did
        db.update(t.travelTripBriefs).set({ status: "pending", events: null }).where(where).run();
      } else if (events && g?.status === "ready" && !settling(p.code)) {
        const inputs = JSON.stringify(inputsFor(trip, p.code, g.madeAt, events));
        if (inputs !== b.madeFor || !parsePlan(b.itinerary))
          db.update(t.travelTripBriefs).set({ status: "pending" }).where(where).run();
      }
    }
  }
}

// Jobs started today, against the daily limit.
function searchedToday(): number {
  const day = now().slice(0, 10);
  const db = getDb();
  const guides = db.select({ a: t.travelGuides.attemptAt }).from(t.travelGuides).all();
  const briefs = db.select({ a: t.travelTripBriefs.attemptAt }).from(t.travelTripBriefs).all();
  return [...guides, ...briefs].filter(r => r.a?.startsWith(day)).length;
}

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
    const g = brief.travel_guides;
    const trip = worker.__briefTrips?.find(w => w.id === b.tripId);
    const guideBody = parseGuide(g.body);
    if (!trip || !guideBody) {
      // a trip that's gone (or a guide that won't read): nothing to make it for
      db.delete(t.travelTripBriefs).where(and(eq(t.travelTripBriefs.tripId, b.tripId), eq(t.travelTripBriefs.code, b.code))).run();
      continue;
    }
    if (searchedToday() >= DAILY_LIMIT) return;
    await makeTripBrief(trip, b.code, g.name, guideBody, g.madeAt, b);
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

async function makeTripBrief(
  trip: Trip,
  code: string,
  name: string,
  guide: Guide,
  guideMadeAt: string | null,
  row: typeof t.travelTripBriefs.$inferSelect,
) {
  const db = getDb();
  const where = and(eq(t.travelTripBriefs.tripId, trip.id), eq(t.travelTripBriefs.code, code));
  const had = parse<Events>(row.events);
  db.update(t.travelTripBriefs).set({ status: "working", attemptAt: now() }).where(where).run();
  try {
    const events = had ?? (await researchEvents(name, trip));
    const inputs = inputsFor(trip, code, guideMadeAt, events);
    const madeFor = JSON.stringify(inputs);
    // a look at what's on that found nothing new keeps the plan as it is
    const kept = madeFor === row.madeFor ? parsePlan(row.itinerary) : null;
    const itinerary = kept ?? (await planDays(name, trip, guide, events, interestsFor(code), whatChanged(row.madeFor, inputs)));
    db.update(t.travelTripBriefs)
      .set({
        status: "ready",
        events: JSON.stringify(events),
        itinerary: JSON.stringify(itinerary),
        madeFor,
        error: null,
        ...(kept ? {} : { madeAt: now() }),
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
//
// Cached twice: the system prompt and tools (the same for every guide search
// the worker runs back to back, and likewise for events), and, with the top-level
// cache_control, the whole conversation so far, which a paused turn sends
// again with the search results it has gathered.
async function research(system: string, prompt: string, maxSearches: number) {
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
  const urls = new Set<string>();
  let container: string | undefined;
  for (let turn = 0; turn < 6; turn++) {
    const res = await anthropic().beta.messages.create({
      ...COMMON,
      max_tokens: 16000,
      output_config: { effort: "medium" },
      cache_control: { type: "ephemeral" },
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      tools: [{ type: "web_search_20260318", name: "web_search", max_uses: maxSearches }],
      messages,
      ...(container ? { container } : {}),
    });
    container = res.container?.id ?? container;
    const u = res.usage;
    console.log(
      `brief: research turn ${turn + 1}: ${u.input_tokens} in, ${u.cache_read_input_tokens ?? 0} from cache, ${u.cache_creation_input_tokens ?? 0} cached, ${u.output_tokens} out`,
    );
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
async function shape<T>(system: string, prompt: string, schema: Record<string, unknown>, maxTokens = 16000): Promise<T> {
  const res = await anthropic().beta.messages.create({
    ...COMMON,
    max_tokens: maxTokens,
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

// What I want from a trip, in every prompt that picks things to do.
const TASTE = `What they want is things to do, each concrete enough to act on, not sights to look at. Famous places are fine as the setting for something to do, but say what to do there and how. For example: not "Waikiki Beach" but "snorkel off the quieter Diamond Head end of Waikiki; rent a mask and fins at (a named shop nearby) for about $15". Not "visit the night market" but which stall and what to order. Popular is fine when it's something you do and it's worth doing: a sunrise hike up Diamond Head (book the entry slot ahead) belongs in. What to leave out is the passive, packaged version of a place: tour-bus stops, drive-up photo spots, souvenir streets, dinner shows, bus tours. When part of a place is worth sleeping in for a couple of nights rather than day-tripping to (like Oahu's North Shore), say so.`;

const RESEARCH_SYSTEM = `You research travel for someone planning a short getaway. They want to know what's actually worth doing, not what a tourist board says. Lean on what real people say: Reddit threads, local forums, locals' and travellers' personal blogs, recent reviews. Treat SEO listicles, "top 10" pages and sponsored content as weak evidence unless real people back them up. Prefer anything from the last two years, and say so when something may have changed or closed. Write your findings as notes, and put the URL of the page each point came from right after it.

${TASTE}`;

async function researchGuide(name: string, code: string): Promise<Guide> {
  const { notes, urls } = await research(
    RESEARCH_SYSTEM,
    `Place: ${name} (the airport is ${code}).

Find things to do there across:
- food and drink: specific places locals go and what to order, markets (which stalls), cafés, bars
- outdoors: hikes (trail name and trailhead), swims and snorkels (which spot, where to rent gear), surf, day trips into nature
- neighbourhoods: areas to wander and what to actually do there, local life, culture

For each, find the practical how: the exact spot, where to rent or buy what's needed and roughly what it costs, getting there, whether to book ahead and how far, the best time of day.

Also: which areas are worth sleeping in (more than one if part of the place deserves its own nights, rather than a long day trip), how to get around (is a car needed?), and the tourist traps people say to skip.`,
    14,
  );
  const guide = await shape<Omit<Guide, "v">>(
    `You turn travel research notes into a short guide. ${VOICE}\n\n${TASTE}`,
    `Turn these notes on ${name} into the guide.

- summary: one or two sentences on what the place is like for a short trip.
- bases: one to three areas to sleep in, best first. "why" in a sentence; good_for says what it's the base for and for how long, like "2–3 nights for surf and the North Shore food trucks".
- getting_around: a sentence or two; say if a car is worth it and for which part.
- items: 12 to 20 things to do across the three categories, the ones the notes back best. title is the thing to do, as an action ("Snorkel off Kaimana Beach", "Hike Ehukai Pillbox at sunrise", "Get the garlic shrimp at Giovanni's"), never just a place name. area is the part of the place it's in, so a day can stay in one area. "why" is what people like about it, in a sentence. "how" is the practical steps in one or two sentences: exact spot, gear and where to rent it, cost, getting there, best time. time_needed is like "2–3h" or "half a day". book_ahead is how far ahead to book, like "a week" or "on the day", or "" if there's nothing to book.
- sources: for each pick, the pages from the notes that back it, using only URLs that appear in the notes. "who" says who's talking, like "r/Hawaii thread, 2025" or "local food blog".
- skip: up to 5 tourist traps the notes warn about, with what to do instead in the "why".

Notes:
${notes}`,
    GUIDE_SCHEMA,
  );
  return { v: GUIDE_VERSION, ...guide, items: guide.items.map(i => ({ ...i, sources: keepFound(i.sources, urls) })) };
}

async function researchEvents(name: string, trip: Trip): Promise<Events> {
  const today = now().slice(0, 10);
  const forecast = daysUntil(today, trip.depart) <= FORECAST_DAYS;
  const { notes, urls } = await research(
    RESEARCH_SYSTEM,
    `Place: ${name}. Dates: ${trip.depart} to ${trip.return}. Today is ${today}.

What's on there during those dates? Festivals, public holidays, markets, concerts, sports, seasonal things (a bloom, a migration, a harvest, a big swell), and anything that changes plans: holidays that close things, big events that fill hotels, closures of trails or beaches. Look for this year's dates where they've been published, and say when a date isn't confirmed yet. Also what the weather and crowds are usually like then.${
      forecast ? `\n\nThe trip is close: find the actual weather forecast for those dates (and surf or trail conditions, if they matter there).` : ""
    }`,
    forecast ? 8 : 6,
  );
  const events = await shape<Omit<Events, "checked">>(
    `You turn travel research notes into a short list. ${VOICE}`,
    `Turn these notes into what's on in ${name} from ${trip.depart} to ${trip.return}.

- season: one or two sentences on usual weather and crowds then.
- weather: ${forecast ? "the forecast for those dates from the notes, day by day where it differs, in a sentence or two" : `"" (it's too early for a forecast)`}.
- events: only things on during those dates (or that affect them), at most 6. "when" is the date or dates, marked "(unconfirmed)" when the notes say so. "how" is how to go: tickets, booking, where.
- sources: only URLs that appear in the notes.

If nothing is on, leave events empty.

Notes:
${notes}`,
    EVENTS_SCHEMA,
  );
  return {
    ...events,
    weather: forecast ? events.weather : "",
    events: events.events.map(e => ({ ...e, sources: keepFound(e.sources, urls) })),
    checked: today,
  };
}

const DAY_TEXT: Record<DayKind, string> = {
  arrive: "arrival day, landing around midday: keep it light",
  off: "free all day",
  wfh: "a work day: they work Vancouver (Pacific) office hours, so convert to local time and plan only before and after work, close to where they sleep, with good wifi",
  leave: "leaving day, flying out around midday: keep it light, near the airport",
};

async function planDays(name: string, trip: Trip, guide: Guide, events: Events, interests: Interest[], reason: string): Promise<Itinerary> {
  const slow = interests.includes("slow");
  const likes = interests.filter(i => i !== "slow");
  const days = tripDays(trip);
  const brief = `Trip: ${name}, ${trip.depart} to ${trip.return} (${trip.nights} nights).

The days:
${days.map(d => `- ${d.date} (${d.weekday}): ${DAY_TEXT[d.kind]}`).join("\n")}

They're keenest on: ${likes.length ? likes.join(", ") : "a bit of everything"}.
Pace: ${slow ? "slow. One main thing a day, lots of downtime." : "relaxed but full. Two or three things a day, plus meals worth planning around."}

Areas to sleep in: ${JSON.stringify(guide.bases)}
Getting around: ${guide.getting_around}

Things to do, from earlier research: ${JSON.stringify(guide.items.map(({ title, category, area, how, time_needed, book_ahead, sources }) => ({ title, category, area, how, time_needed, book_ahead, sources: sources.map(s => s.url) })))}

What's on: ${JSON.stringify(events.events.map(({ title, when, what, how }) => ({ title, when, what, how })))}
Season: ${events.season}
${events.weather ? `Forecast: ${events.weather}` : ""}`;

  const { notes, urls } = await research(
    `You plan short trips day by day for one person, and check every detail against the web so the plan can be followed as written. ${TASTE}\n\nWrite your plan as notes, with the URL each fact came from right after it.`,
    `${brief}

Draft a day-by-day plan from the things to do and what's on, then search to make every part of it concrete and right for these exact dates:
- decide where they sleep each night: one base, or a move partway (a couple of nights further out instead of long day trips), and how to get between bases
- for each activity: the exact spot, where to rent or buy gear (a named shop, roughly what it costs), how to get there and how long it takes, the best time
- for meals worth planning around: a named place and what to order
- check each place is open on the weekday you put it on, and what needs booking and how far ahead
- put each event on its date; with a forecast, put outdoor things on the good days
- keep each day in one area, so they're not crossing back and forth`,
    8,
  );
  for (const i of guide.items) for (const s of i.sources) urls.add(s.url);
  for (const e of events.events) for (const s of e.sources) urls.add(s.url);

  const made = await shape<Omit<Itinerary, "v" | "reason">>(
    `You write up trip plans. ${VOICE}\n\n${TASTE}`,
    `Write up this plan for ${name} from the notes.

- bases: where they sleep, in order: area, "from" (check-in date), "to" (check-out date), and why in a sentence. Only move when the notes say it's worth it.
- book_now: what to book ahead, "by" when (like "now", "2 weeks before", "the day before"), and why. Empty if nothing needs it.
- days: one per date, exactly these: ${days.map(d => `${d.date} (${d.kind})`).join(", ")}. kind as given. base is where they sleep that night (on the last day, where they leave from). title is a few words for the day.
  - slots, in time order. time is a rough local time like "7:30" or "after work". what is the thing to do, as an action ("Snorkel off Kaimana Beach"). where is the specific spot or business. how is the practical bit in a sentence or two: gear and where to get it, getting there, booking, cost. source is one URL from the notes that backs it, or "".
  - meals are slots when somewhere is worth planning around.
  - rainy: a one-line backup for the day if the weather turns, or "" if it doesn't matter.
- Use only places the notes name.

Notes:
${notes}`,
    ITINERARY_SCHEMA,
    32000,
  );
  return {
    v: PLAN_VERSION,
    reason,
    ...made,
    days: made.days.map(d => ({ ...d, slots: d.slots.map(s => ({ ...s, source: urls.has(s.source) ? s.source : "" })) })),
  };
}

// ---- the shapes, as JSON schema (structured outputs) ----

const str = { type: "string" };
const arr = (items: unknown) => ({ type: "array", items });
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const SOURCES = arr(obj({ title: str, url: str, who: str }));

const GUIDE_SCHEMA = obj({
  summary: str,
  bases: arr(obj({ area: str, why: str, good_for: str })),
  getting_around: str,
  items: arr(
    obj({
      title: str,
      category: { type: "string", enum: ["food", "outdoors", "neighbourhoods"] },
      area: str,
      why: str,
      how: str,
      time_needed: str,
      book_ahead: str,
      sources: SOURCES,
    }),
  ),
  skip: arr(obj({ what: str, why: str })),
});

const EVENTS_SCHEMA = obj({
  season: str,
  weather: str,
  events: arr(obj({ title: str, when: str, what: str, how: str, sources: SOURCES })),
});

const ITINERARY_SCHEMA = obj({
  bases: arr(obj({ area: str, from: str, to: str, why: str })),
  book_now: arr(obj({ what: str, by: str, why: str })),
  days: arr(
    obj({
      date: str,
      kind: { type: "string", enum: ["arrive", "off", "wfh", "leave"] },
      base: str,
      title: str,
      slots: arr(obj({ time: str, what: str, where: str, how: str, source: str })),
      rainy: str,
    }),
  ),
});

// After a change from the brief page: plan again against the scanner's
// current trips (the page view that follows would too, but this starts now).
export async function topUpNow() {
  const loaded = await loadFlights();
  if ("data" in loaded) topUp(loaded.data.windows, loaded.data.meta.today);
}

// After an interests change: once the clicking has stopped.
export function topUpSoon() {
  clearTimeout(worker.__soon);
  worker.__soon = setTimeout(() => void topUpNow().catch(err => console.error("brief: top-up failed:", err)), SETTLE_MS + 1000);
}
