import "server-only";
import { createHash } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { and, eq, sql } from "drizzle-orm";
import { addDays, dayMs, daysBetween } from "@/lib/dates";
import { anthropic, claudeError } from "@/server/claude";
import { getDb, t } from "@/db";
import { loadFlights, type Trip } from "./flights";
import { HttpError } from "@/server/http";

// Trip briefs: for each place on an upcoming trip, a day-by-day plan concrete
// enough to follow (what to do, where exactly, what to rent or book, when),
// what's on during the dates, and the guide the plan was made from. Made by
// Claude with web search, in the background, so they're ready when I look.
//
// Three kinds of work, each saved in the database (db/schema.ts):
//   guide      per place, shared by every trip there; redone every 6 months.
//              Holds everything that doesn't depend on dates, down to where
//              to rent gear and which days a place is shut, so a trip never
//              researches it again.
//   events     per trip and place: only what depends on the dates. What's
//              on, the season and forecast, and closures or conditions (a
//              shut trail, a big swell) that touch the guide's picks.
//              Searched when the brief is made, then about 30, 7 and 3 days out.
//   itinerary  per trip and place, written from the guide and events alone:
//              no searching of its own.
//
// Every place gets a guide, but I only go to one per trip, so events and plans
// are made for a trip's few cheapest places (PLANS_PER_TRIP) and any I open. Once
// a trip is booked, only the booked place gets any of it.
//
// A plan isn't redone on a timer. Every page view checks what it was made
// from (dates, work days, interests, the guide, what's on) and re-plans only
// when one of those changed, saying which.
//
// The queue is the database itself: rows are pending until this process makes
// them, a few at a time: what I just opened, then the soonest trip's cheapest
// places, then the guides left over (see nextJob()). A row left "working" by a
// restart is picked up again.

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
  open: string; // days and hours, or seasons; "" when it's always open
  sources: Source[];
};
export type Base = { area: string; why: string; good_for: string };
export type Guide = {
  v: number;
  bases: Base[];
  getting_around: string;
  items: GuideItem[];
  skip: { what: string; why: string }[];
};
export type TripEvent = { title: string; when: string; what: string; how: string; sources: Source[] };
export type Condition = { what: string; note: string }; // what: a guide item's title, or a trail, beach, road
export type Events = { season: string; weather: string; events: TripEvent[]; conditions: Condition[]; checked: string };
export type DayKind = "arrive" | "off" | "wfh" | "leave";
export type Slot = { time: string; what: string; where: string; how: string };
export type PlanDay = { date: string; kind: DayKind; base: string; title: string; slots: Slot[]; rainy: string };
export type Itinerary = {
  v: number;
  reason: string; // why it was re-planned; "" for the first plan
  book_now: { what: string; by: string }[];
  days: PlanDay[];
};

// bump these to have every guide or plan made again in the new shape
const GUIDE_VERSION = 3;
const PLAN_VERSION = 4;

const MODEL = "claude-opus-5-5";
const GUIDE_MAX_AGE_DAYS = 180;
const RETRY_FAILED_HOURS = 6;
const STUCK_MINUTES = 30; // a job "working" this long was cut off
const SETTLE_MS = 60_000; // after an interests change, wait this long before re-planning
const FORECAST_DAYS = 10; // closer than this, events look up the forecast too
// jobs started in a day, at most: each is a batch of web searches
const DAILY_LIMIT = Number(process.env.BRIEF_JOBS_PER_DAY || 30);
// places per trip that get a day-by-day plan without being opened
const PLANS_PER_TRIP = Number(process.env.BRIEF_PLANS_PER_TRIP || 3);
const AT_ONCE = 3; // jobs under way together

type Status = "pending" | "working" | "ready" | "failed";
const now = () => new Date().toISOString();
const hoursSince = (iso: string | null) => (iso ? (Date.now() - Date.parse(iso)) / 3_600_000 : Infinity);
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
// events from before conditions were looked up are looked up again
const parseEvents = (json: string | null) => {
  const e = parse<Events>(json);
  return Array.isArray(e?.conditions) ? e : null;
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
  for (let d = trip.depart; d <= trip.return; d = addDays(d, 1)) {
    const kind: DayKind = d === trip.depart ? "arrive" : d === trip.return ? "leave" : trip.wfh.includes(d) ? "wfh" : "off";
    out.push({ date: d, weekday: weekday(d), kind });
  }
  return out;
}

export type BriefView = {
  status: Status | "none";
  planned: boolean; // whether it gets a day-by-day plan (false: the guide only, until I open it)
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
  const planned = plannedCodes(trip).includes(code);
  const statuses = [guide?.status, !planned ? undefined : sameDates ? brief.status : guide ? "pending" : undefined].filter(Boolean) as Status[];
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
    planned,
    error: guide?.status === "failed" ? guide.error : planned && sameDates && brief.status === "failed" ? brief.error : null,
    guide: parseGuide(guide?.body ?? null),
    events: sameDates ? parseEvents(brief.events) : null,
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

// ---- which places get a plan ----

// A place's cheapest price on any of the trip's days; Infinity without one.
function cheapest(trip: Trip, code: string): number {
  const prices = trip.fares
    .filter(f => f.dest === code)
    .flatMap(f => (f.flex?.length ? f.flex.map(p => p.price_num) : [Number(f.price.replace(/[^\d.]/g, "")) || Infinity]));
  return Math.min(Infinity, ...prices);
}

// The places on a trip that get a day-by-day plan, in the order to make them:
// opened ones still without a plan, then by price. Places planned already keep
// their spots, so prices moving about doesn't buy new plans every day.
function plannedCodes(trip: Trip): string[] {
  if (trip.booked) return [trip.booked];
  const rows = getDb().select().from(t.travelTripBriefs).where(eq(t.travelTripBriefs.tripId, trip.id)).all();
  const places = tripPlaces(trip)
    .map(({ code }) => {
      const row = rows.find(b => b.code === code);
      const made = !!row?.itinerary && row.depart === trip.depart && row.returnOn === trip.return;
      return { code, made, opened: !!row?.openedAt, price: cheapest(trip, code) };
    })
    .sort((a, b) => (a.price === b.price ? 0 : a.price - b.price));
  const auto = places
    .filter(p => (p.made && !p.opened) || p.price < Infinity)
    .sort((a, b) => Number(b.made && !b.opened) - Number(a.made && !a.opened))
    .slice(0, PLANS_PER_TRIP);
  return places
    .filter(p => p.opened || auto.includes(p))
    .sort((a, b) => Number(b.opened && !b.made) - Number(a.opened && !a.made))
    .map(p => p.code);
}

// I opened a place's page: it gets a plan, whatever it costs to fly there.
export async function openPlace(tripId: string, code: string) {
  const loaded = await loadFlights();
  if (!("data" in loaded)) return;
  const { windows, meta } = loaded.data;
  const trip = windows.find(w => w.id === tripId);
  if (!trip || !tripPlaces(trip).some(p => p.code === code)) throw new HttpError(404, "no such trip");
  getDb()
    .insert(t.travelTripBriefs)
    .values({ tripId, code, depart: trip.depart, returnOn: trip.return, openedAt: now() })
    .onConflictDoUpdate({ target: [t.travelTripBriefs.tripId, t.travelTripBriefs.code], set: { openedAt: now() } })
    .run();
  topUp(windows, meta.today);
}

// ---- what a plan was made from ----

// Everything a plan depends on. Saved with the plan (as madeFor); a plan
// whose inputs no longer match is made again, and says what changed.
type Inputs = { dates: string; work: string; interests: string; guide: string; events: string };

function inputsFor(trip: Trip, code: string, guideMadeAt: string | null, events: Events): Inputs {
  const what = JSON.stringify([events.weather, events.events.map(e => [e.title, e.when]), events.conditions]);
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
  events: "what's on, the forecast or conditions changed",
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
  const d = daysBetween(day, depart);
  return d > 30 ? 0 : d > 7 ? 1 : d > 3 ? 2 : 3;
};

// ---- changing ----

// how many jobs are under way, the trips as the latest page view saw them, and
// when each place's interests last changed
const worker = globalThis as unknown as {
  __briefJobs?: number;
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

  for (const trip of trips) {
    const planned = plannedCodes(trip);
    for (const p of tripPlaces(trip)) {
      const g = db.select().from(t.travelGuides).where(eq(t.travelGuides.code, p.code)).get();
      if (!g) db.insert(t.travelGuides).values({ code: p.code, name: p.name }).run();
      else if (
        retry(g.status, g.attemptAt) ||
        (g.status === "ready" && (hoursSince(g.madeAt) > GUIDE_MAX_AGE_DAYS * 24 || !parseGuide(g.body)))
      )
        db.update(t.travelGuides).set({ status: "pending" }).where(eq(t.travelGuides.code, p.code)).run();

      if (!planned.includes(p.code)) continue;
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
      const events = parseEvents(b.events);
      if (!events) {
        db.update(t.travelTripBriefs).set({ status: "pending", events: null }).where(where).run();
      } else if (trip.depart > today && stage(today, trip.depart) > stage(events.checked ?? "0000-01-01", trip.depart)) {
        // time to look at what's on again; the plan only changes if that did
        db.update(t.travelTripBriefs).set({ status: "pending", events: null }).where(where).run();
      } else if (g?.status === "ready" && !settling(p.code)) {
        const inputs = JSON.stringify(inputsFor(trip, p.code, g.madeAt, events));
        if (inputs !== b.madeFor || !parsePlan(b.itinerary))
          db.update(t.travelTripBriefs).set({ status: "pending" }).where(where).run();
      }
    }
  }
}

// Jobs started today, against the daily limit. Counted as they start, since a
// place can be made more than once in a day.
const today = () => now().slice(0, 10);
const startedToday = () => getDb().select().from(t.travelBriefJobs).where(eq(t.travelBriefJobs.day, today())).get()?.started ?? 0;
function countJob() {
  getDb()
    .insert(t.travelBriefJobs)
    .values({ day: today(), started: 1 })
    .onConflictDoUpdate({ target: t.travelBriefJobs.day, set: { started: sql`${t.travelBriefJobs.started} + 1` } })
    .run();
}

// Brings briefs for these trips up to date, in the background. Safe to call
// on every page view: it only plans, and starts jobs if there's room.
export function topUp(trips: Trip[], today: string) {
  if (!briefsEnabled()) return;
  const upcoming = trips.filter(w => w.return >= today).sort((a, b) => a.depart.localeCompare(b.depart));
  plan(upcoming, today);
  worker.__briefTrips = upcoming;
  fill();
}

// Starts jobs until AT_ONCE are under way or there's nothing left to start;
// each one that ends makes room for the next. A job marks its row "working"
// before it first waits, so nothing is picked twice.
function fill() {
  while ((worker.__briefJobs ?? 0) < AT_ONCE && startedToday() < DAILY_LIMIT) {
    const job = nextJob(worker.__briefTrips ?? []);
    if (!job) return;
    countJob();
    worker.__briefJobs = (worker.__briefJobs ?? 0) + 1;
    void job()
      .catch(err => console.error("brief: job failed:", err))
      .finally(() => {
        worker.__briefJobs = (worker.__briefJobs ?? 1) - 1;
        fill();
      });
  }
}

// The most useful thing left to make: places I opened and am waiting on, then
// each trip's planned places (soonest trip, cheapest first), then guides for
// everywhere else. A plan waits for its place's guide.
function nextJob(trips: Trip[]): (() => Promise<void>) | null {
  const db = getDb();
  const guides = new Map(db.select().from(t.travelGuides).all().map(g => [g.code, g]));
  const rows = db.select().from(t.travelTripBriefs).all();
  const wanted = trips.flatMap(trip =>
    plannedCodes(trip).map(code => ({ trip, code, row: rows.find(b => b.tripId === trip.id && b.code === code) })),
  );
  const waiting = (w: (typeof wanted)[number]) => Number(!!w.row?.openedAt && !w.row.itinerary);
  wanted.sort((a, b) => waiting(b) - waiting(a));

  for (const { trip, code, row } of wanted) {
    const g = guides.get(code);
    if (g?.status === "pending") return () => makeGuide(g.code, g.name);
    const body = g?.status === "ready" ? parseGuide(g.body) : null;
    if (g && body && row?.status === "pending") return () => makeTripBrief(trip, code, g.name, body, g.madeAt, row);
  }
  for (const { code } of trips.flatMap(tripPlaces)) {
    const g = guides.get(code);
    if (g?.status === "pending") return () => makeGuide(g.code, g.name);
  }
  return null;
}

// A job saves only while its row is still the one it started on. New dates or a
// "start over" put the row back to pending, and what the old job makes is dropped.
async function makeGuide(code: string, name: string) {
  const db = getDb();
  const where = eq(t.travelGuides.code, code);
  const attemptAt = now();
  db.update(t.travelGuides).set({ status: "working", attemptAt }).where(where).run();
  const mine = and(where, eq(t.travelGuides.status, "working"), eq(t.travelGuides.attemptAt, attemptAt));
  try {
    const body = await researchGuide(name, code);
    db.update(t.travelGuides).set({ status: "ready", body: JSON.stringify(body), error: null, madeAt: now() }).where(mine).run();
  } catch (err) {
    console.error(`brief: guide for ${code} failed:`, err);
    db.update(t.travelGuides).set({ status: "failed", error: claudeError(err) }).where(mine).run();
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
  const had = parseEvents(row.events);
  const attemptAt = now();
  db.update(t.travelTripBriefs).set({ status: "working", attemptAt }).where(where).run();
  const mine = and(where, eq(t.travelTripBriefs.status, "working"), eq(t.travelTripBriefs.attemptAt, attemptAt));
  try {
    const events = had ?? (await researchEvents(name, trip, guide));
    // kept even if the plan fails, so a retry doesn't search again
    // (no row to keep them in: this job is out of date, so don't pay for its plan)
    if (!had && !db.update(t.travelTripBriefs).set({ events: JSON.stringify(events) }).where(mine).run().changes) return;
    const inputs = inputsFor(trip, code, guideMadeAt, events);
    const madeFor = JSON.stringify(inputs);
    // a look at what's on that found nothing new keeps the plan as it is
    const kept = madeFor === row.madeFor ? parsePlan(row.itinerary) : null;
    const itinerary = kept ?? planned(await planDays(name, trip, guide, events, interestsFor(code)), whatChanged(row.madeFor, inputs));
    db.update(t.travelTripBriefs)
      .set({
        status: "ready",
        events: JSON.stringify(events),
        itinerary: JSON.stringify(itinerary),
        madeFor,
        error: null,
        ...(kept ? {} : { madeAt: now() }),
      })
      .where(mine)
      .run();
  } catch (err) {
    console.error(`brief: ${trip.id}/${code} failed:`, err);
    db.update(t.travelTripBriefs)
      .set({ status: "failed", error: claudeError(err) })
      .where(mine)
      .run();
  }
}

// ---- talking to Claude ----

// Every call streams and waits for the finished message: the SDK refuses a
// plain request that could run past 10 minutes (about 21,000 max_tokens).
//
// Fallbacks: if the model declines, the API re-runs the request on another.
const COMMON = {
  model: MODEL,
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default" as const,
};

// What each step used, in the server log, to weigh models and effort against
// cost. Dollars are at MODEL's list prices, so there's none when a fallback
// answered; searches are $10 per 1,000.
const PRICE = { in: 4, cacheWrite: 5, cacheRead: 0.2, out: 20 }; // $ per million tokens
function logUsage(step: string, res: Anthropic.Beta.BetaMessage) {
  const u = res.usage;
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const searches = u.server_tool_use?.web_search_requests ?? 0;
  const dollars =
    (u.input_tokens * PRICE.in + write * PRICE.cacheWrite + read * PRICE.cacheRead + u.output_tokens * PRICE.out) / 1e6 + searches * 0.01;
  console.log(
    `brief: ${step}: ${res.model}, ${u.input_tokens} in, ${read} from cache, ${write} cached, ${u.output_tokens} out, ${searches} searches` +
      (res.model === MODEL ? `, about $${dollars.toFixed(3)}` : ""),
  );
}

// Research with web search: returns Claude's notes, plus every URL its
// searches turned up, so sources can be checked against what was really found.
//
// Cached twice: the system prompt and tools (the same for every guide search
// the worker runs back to back, and likewise for events), and, with the top-level
// cache_control, the whole conversation so far, which a paused turn sends
// again with the search results it has gathered.
async function research(step: string, system: string, prompt: string, maxSearches: number) {
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
  const urls = new Set<string>();
  let container: string | undefined;
  for (let turn = 0; turn < 6; turn++) {
    const res = await anthropic("brief writer").beta.messages.stream({
      ...COMMON,
      max_tokens: 16000,
      output_config: { effort: "medium" },
      cache_control: { type: "ephemeral" },
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      tools: [{ type: "web_search_20260318", name: "web_search", max_uses: maxSearches }],
      messages,
      ...(container ? { container } : {}),
    }).finalMessage();
    container = res.container?.id ?? container;
    logUsage(`${step}, turn ${turn + 1}`, res);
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
async function shape<T>(
  step: string,
  system: string,
  prompt: string,
  schema: Record<string, unknown>,
  { maxTokens = 16000, effort = "low" as "low" | "medium" } = {},
): Promise<T> {
  const res = await anthropic("brief writer").beta.messages.stream({
    ...COMMON,
    max_tokens: maxTokens,
    output_config: { effort, format: { type: "json_schema", schema } },
    system,
    messages: [{ role: "user", content: prompt }],
  }).finalMessage();
  logUsage(step, res);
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

const VOICE = "Write like a well-travelled friend texting advice: plain, specific, short. No hype, no filler, no em dashes, no semicolons. Say each thing once. Never mention the notes or the research, and leave out what they couldn't confirm.";

// What I want from a trip, in every prompt that picks things to do.
const TASTE = `They want things to do, each concrete enough to act on: not "Waikiki Beach" but "snorkel off the Diamond Head end of Waikiki, rent fins at (named shop), about $15". Popular is fine if it's worth doing; skip the packaged version of a place (tour buses, drive-up photo stops, souvenir streets, dinner shows).`;

const RESEARCH_SYSTEM = `You research travel. Trust real people (Reddit, local forums, personal blogs, recent reviews) over listicles and sponsored pages, and prefer the last two years. Write notes with the source URL after each point.

${TASTE}`;

// Everything about a place that doesn't depend on the dates. Made once and
// shared by every trip there, so it carries the practical detail a plan needs.
async function researchGuide(name: string, code: string): Promise<Guide> {
  const { notes, urls } = await research(
    `${code} guide search`,
    RESEARCH_SYSTEM,
    `${name} (airport ${code}). Find the best things to do in food and drink, outdoors, and neighbourhoods. For each: the exact spot, gear and where to rent it with rough cost, getting there, opening days and hours (or season), whether to book and how far ahead, best time of day.
Also: which areas to sleep in (and whether part of the place deserves its own nights), whether a car is needed, and the tourist traps to skip.`,
    14,
  );
  const guide = await shape<Omit<Guide, "v">>(
    `${code} guide write-up`,
    `You turn research notes into a travel guide. ${VOICE}\n\n${TASTE}`,
    `Write the guide for ${name} from these notes.
- bases: one to three areas to sleep in, best first; good_for like "2–3 nights for the North Shore".
- getting_around: a sentence or two.
- items: 12 to 20 things to do, best-backed first. title is an action ("Hike Ehukai Pillbox at sunrise"), never just a place. how is the practical steps. time_needed like "2–3h". book_ahead like "a week", or "". open is days and hours or season, or "" if always open.
- sources: only URLs in the notes; who like "r/Hawaii, 2025".
- skip: up to 5 traps, with what to do instead.

Notes:
${notes}`,
    GUIDE_SCHEMA,
  );
  return { v: GUIDE_VERSION, ...guide, items: guide.items.map(i => ({ ...i, sources: keepFound(i.sources, urls) })) };
}

// Only what depends on the trip's dates: the guide covers the rest.
async function researchEvents(name: string, trip: Trip, guide: Guide): Promise<Events> {
  const today = now().slice(0, 10);
  const forecast = daysBetween(today, trip.depart) <= FORECAST_DAYS;
  const outdoors = guide.items.filter(i => i.category === "outdoors").map(i => i.title);
  const { notes, urls } = await research(
    `${trip.id} ${name} events search`,
    RESEARCH_SYSTEM,
    `${name}, ${trip.depart} to ${trip.return}. Today is ${today}.
- What's on then: festivals, holidays (and what they close), markets, concerts, sports, seasonal things. This year's dates where published.
- Usual weather and crowds then.${forecast ? "\n- The actual forecast for those dates." : ""}
- Closures or conditions then (trail or beach closures, permits, surf, roadworks) for these: ${outdoors.join("; ") || "the main outdoor spots"}.`,
    forecast ? 8 : 6,
  );
  const events = await shape<Omit<Events, "checked">>(
    `${trip.id} ${name} events write-up`,
    `You turn research notes into a short list. ${VOICE}`,
    `From these notes, for ${name} ${trip.depart} to ${trip.return}:
- season: a sentence or two on weather and crowds.
- weather: ${forecast ? "the forecast, in a sentence or two" : `""`}.
- events: at most 6, only during (or affecting) those dates; mark "(unconfirmed)" dates. how is tickets/booking/where.
- conditions: only real closures or conditions for those dates; what is the trail, beach or thing it affects. Empty if none.
- sources: only URLs in the notes.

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
  arrive: "arrive around midday, keep it light",
  off: "free all day",
  wfh: "work day on Vancouver (Pacific) hours: convert to local time, plan only around work, near the base, good wifi",
  leave: "fly out around midday, keep it light, near the airport",
};

// Written from the guide and events alone: they already hold the detail.
async function planDays(name: string, trip: Trip, guide: Guide, events: Events, interests: Interest[]) {
  const slow = interests.includes("slow");
  const likes = interests.filter(i => i !== "slow");
  const days = tripDays(trip);
  return shape<Omit<Itinerary, "v" | "reason">>(
    `${trip.id} ${name} day plan`,
    `You plan short trips day by day from a guide. ${VOICE}\n\n${TASTE}`,
    `Plan ${name}, ${trip.depart} to ${trip.return}.

Days:
${days.map(d => `- ${d.date} (${d.weekday}, ${d.kind}): ${DAY_TEXT[d.kind]}`).join("\n")}

Leaning: ${likes.join(", ") || "a bit of everything"}. Pace: ${slow ? "slow, one main thing a day" : "two or three things a day, plus meals worth planning around"}.

Guide: ${JSON.stringify({ bases: guide.bases, getting_around: guide.getting_around, items: guide.items.map(({ why: _, sources: __, ...i }) => i) })}

For these dates: ${JSON.stringify({ season: events.season, forecast: events.weather, events: events.events.map(({ sources: _, ...e }) => e), conditions: events.conditions })}

- Use only things from the guide and events. Skip anything closed that weekday (see open) or ruled out by conditions; put events on their dates and, with a forecast, outdoor things on good days.
- Keep each day in one area. Move base only if the guide says part of the place is worth its own nights.
- book_now: only what sells out. what in under 8 words ("Manta night swim, Fri Feb 12"), by when ("now", "2 weeks before"). Empty if nothing.
- days: exactly ${days.map(d => d.date).join(", ")}, kind as given. base is where they sleep that night (leaving day: where they leave from). title is the day's main thing, under 6 words. It's all they see until they open the day.
- slots in time order: time like "7:30" or "after work"; what as an action, under 8 words; where the spot's name and town, to look up on a map, or "" if what already says it all; how only what they couldn't guess (cost, parking, what to bring), under 15 words, or "".
- rainy: a backup in under 10 words, or "".`,
    ITINERARY_SCHEMA,
    { maxTokens: 32000, effort: "medium" },
  );
}

const planned = (made: Omit<Itinerary, "v" | "reason">, reason: string): Itinerary => ({ v: PLAN_VERSION, reason, ...made });

// ---- the shapes, as JSON schema (structured outputs) ----

const str = { type: "string" };
const day = { type: "string", format: "date" }; // YYYY-MM-DD
const arr = (items: unknown) => ({ type: "array", items });
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const SOURCES = arr(obj({ title: str, url: str, who: str }));

const GUIDE_SCHEMA = obj({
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
      open: str,
      sources: SOURCES,
    }),
  ),
  skip: arr(obj({ what: str, why: str })),
});

const EVENTS_SCHEMA = obj({
  season: str,
  weather: str,
  events: arr(obj({ title: str, when: str, what: str, how: str, sources: SOURCES })),
  conditions: arr(obj({ what: str, note: str })),
});

const ITINERARY_SCHEMA = obj({
  book_now: arr(obj({ what: str, by: str })),
  days: arr(
    obj({
      date: day,
      kind: { type: "string", enum: ["arrive", "off", "wfh", "leave"] },
      base: str,
      title: str,
      slots: arr(obj({ time: str, what: str, where: str, how: str })),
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
