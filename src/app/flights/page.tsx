import type { Metadata } from "next";
import Link from "next/link";
import { Out } from "@/components/Out";
import { Status, Sun, type SunAt } from "@/components/Sun";
import { TopBar } from "@/components/TopBar";
import { cx, plural } from "@/lib/text";
import { requireViewer } from "@/server/auth";
import { briefFor, briefsEnabled, topUp } from "@/server/briefs";
import { loadFlights, type Fare, type FlightsData, type Health, type Level, type Stay, type StayGroup, type Trip } from "@/server/flights";
import { DAY, fmt, isoOf, LEVEL_AT, LEVEL_LABEL, md, ms, wd } from "./days";
import { DayPrices, type DayPoint } from "./DayPrices";
import { weekdaysOf } from "./timeoff";
import { OpenOnHash } from "./OpenOnHash";
import "./flights.css";

// Unlisted, for me and friends (the friend link; settings stay mine). Also
// served as the root of deals.ishamehta.ca (see the host rewrite in
// next.config.ts).
export const metadata: Metadata = { title: { absolute: "flights" }, robots: { index: false, follow: false } };

const OTHER_SHOWN = 5; // other fares listed before "N more"
const PLACES_SHOWN = 4; // a trip's cheapest places, before "N more places"

// Trips are listed by what to do about them, most pressing first. The last
// group has nothing to decide yet, so it's folded.
const GROUPS: { label: string; at: SunAt; levels: Level[] }[] = [
  { label: LEVEL_LABEL.soon, at: LEVEL_AT.soon, levels: ["soon"] },
  { label: "good price now", at: LEVEL_AT.book, levels: ["book"] },
  { label: "watching", at: LEVEL_AT.watch, levels: ["watch"] },
];
const LATER: Level[] = ["none", "closed"];

export default async function FlightsPage() {
  const who = await requireViewer("friend", "/flights");
  const loaded = await loadFlights();
  const settingsLink = who === "owner" && (
    <Link href="/flights/settings" className="btn">
      settings
    </Link>
  );

  if ("error" in loaded) {
    return (
      <div className="flights-page shell">
        <TopBar title="flights">{settingsLink}</TopBar>
        <p className="note">{loaded.error}</p>
      </div>
    );
  }

  const data = loaded.data;
  const { meta, windows, other } = data;
  const later = windows.filter(w => LATER.includes(w.level));
  // trip briefs: start making any that upcoming trips are missing
  topUp(windows, meta.today);
  // a partial scan is normal (some routes have no fares): only the pip says so
  const alerts = meta.health.filter(h => h.level === "bad" || h.kind === "stale");
  const status = [`from ${meta.origins.join(" · ")}`, `${meta.queries} queries`, ...meta.health.map(healthText)].join(" · ");
  return (
    <div className="flights-page shell">
      <OpenOnHash />
      <TopBar title="flights">
        <span className="stamp" title={status}>
          <span className={`pip ${meta.status}`} aria-hidden="true" />
          <time dateTime={meta.scanned_at} title={md(meta.scanned_at)}>
            {ago(meta.scanned_at)}
          </time>
        </span>
        {settingsLink}
      </TopBar>

      {alerts.length > 0 && (
        <div className="health" role="status">
          {alerts.map((h, i) => (
            <Status key={i} at={h.level === "bad" ? "rain" : "cloud"}>
              {healthText(h)}
            </Status>
          ))}
        </div>
      )}

      {GROUPS.map(g => {
        const trips = windows.filter(w => g.levels.includes(w.level));
        return (
          trips.length > 0 && (
            <section key={g.label} className="tgroup">
              <h2 className="shead">
                <Sun at={g.at} />
                {g.label}
              </h2>
              <Trips trips={trips} />
            </section>
          )
        );
      })}

      {later.length > 0 && (
        <details className="fold sect" open={later.length === windows.length}>
          <summary className="shead">
            nothing to book yet <span>{later.length}</span>
          </summary>
          <Trips trips={later} />
        </details>
      )}

      {windows.length > 0 && (
        <details className="fold sect">
          <summary className="shead">calendar</summary>
          <Calendar data={data} />
        </details>
      )}

      {other.length > 0 && (
        <details className="fold sect" open={!windows.length}>
          <summary className="shead">
            {windows.length ? "other fares" : "fares"} <span>{other.length}</span>
          </summary>
          <FareList nights fares={other.slice(0, OTHER_SHOWN)} />
          {other.length > OTHER_SHOWN && (
            <details className="fold">
              <summary>{other.length - OTHER_SHOWN} more</summary>
              <FareList nights fares={other.slice(OTHER_SHOWN)} />
            </details>
          )}
        </details>
      )}
    </div>
  );
}

// "3h ago", short enough to sit beside settings on a phone: the page renders
// per request, so the server's clock is the viewer's moment
function ago(iso: string): string {
  const mins = Math.max((Date.now() - Date.parse(iso)) / 60000, 0);
  if (mins < 1) return "just now";
  if (mins < 60) return `${Math.round(mins)}m ago`;
  if (mins < 60 * 36) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
}

function healthText(h: Health): string {
  if (h.kind === "stale") return `last scan ${Math.round(h.hours)}h ago`;
  const priced = h.planned - h.failed - h.empty;
  const shown = h.kind === "no_prices" && h.shown_at ? ` · showing ${md(h.shown_at)}` : "";
  return `found ${priced} of ${h.planned} prices · ${h.failed} didn't load · ${h.empty} had no flights${shown}`;
}

// ---- calendar: months ahead, trips painted on as coloured spans ----
type DayMark = { trip: Trip; start: boolean; end: boolean; pto: boolean; wfh: boolean };

function Calendar({ data }: { data: FlightsData }) {
  const { meta, windows, other } = data;
  const today = meta.today;
  const first = new Date(ms(today));
  first.setUTCDate(1);
  // through the last priced day or the last trip, whichever is later
  const last = new Date(ms([meta.priced_until, ...windows.map(w => w.return)].sort().at(-1)!));
  const count = (last.getUTCFullYear() - first.getUTCFullYear()) * 12 + last.getUTCMonth() - first.getUTCMonth() + 1;

  const marks = new Map<string, DayMark>();
  for (const w of windows) {
    for (let t = ms(w.depart); t <= ms(w.return); t += DAY) {
      const iso = isoOf(t);
      marks.set(iso, {
        trip: w,
        start: iso === w.depart,
        end: iso === w.return,
        pto: w.pto.includes(iso),
        wfh: w.wfh.includes(iso),
      });
    }
  }
  const dealDays = new Set(other.filter(f => f.is_deal).map(f => f.depart));

  // months with nothing on them are left out (this month stays, for "today")
  const busy = new Set([...marks.keys(), ...dealDays].map(iso => iso.slice(0, 7)));
  const months = Array.from({ length: count }, (_, i) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1))).filter(
    (m, i) => i === 0 || busy.has(m.toISOString().slice(0, 7)),
  );

  return (
    <section className="calendar" aria-label="calendar">
      <p className="ckey">
        <span className="pto">pto</span>
        <span className="wfh">wfh</span>
        <span>weekend or off</span>
        {dealDays.size > 0 && <span className="cheap">cheap fare</span>}
      </p>
      <div className="months">
        {months.map((m, i) => (
          <Month
            key={m.toISOString()}
            month={m}
            showYear={i === 0 || m.getUTCMonth() === 0 || m.getUTCFullYear() !== months[i - 1].getUTCFullYear()}
            today={today}
            pricedUntil={meta.priced_until}
            marks={marks}
            dealDays={dealDays}
          />
        ))}
      </div>
    </section>
  );
}

function Month({
  month,
  showYear,
  today,
  pricedUntil,
  marks,
  dealDays,
}: {
  month: Date;
  showYear: boolean;
  today: string;
  pricedUntil: string;
  marks: Map<string, DayMark>;
  dealDays: Set<string>;
}) {
  const y = month.getUTCFullYear();
  const mo = month.getUTCMonth();
  const n = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  const lead = (month.getUTCDay() + 6) % 7; // Monday first
  // a week whose Sunday has gone by: phones leave it out to save the rows
  const over = (d: number) => isoOf(Date.UTC(y, mo, d + 6 - ((lead + d - 1) % 7))) < today;
  const cells: React.ReactNode[] = Array.from({ length: lead }, (_, i) => (
    <span key={`b${i}`} className={over(1) ? "gone" : undefined} />
  ));
  for (let d = 1; d <= n; d++) {
    const iso = isoOf(Date.UTC(y, mo, d));
    const m = marks.get(iso);
    const cls = cx(
      "d",
      over(d) && "gone",
      iso < today && "past",
      iso === today && "today",
      iso > pricedUntil && "beyond",
      m && `in ${m.trip.level}`,
      m?.start && "s",
      m?.end && "e",
      m?.pto && "pto",
      m?.wfh && "wfh",
      dealDays.has(iso) && "dot",
    );
    cells.push(
      m ? (
        <a
          key={iso}
          href={`#${m.trip.id}`}
          className={cls}
          title={`${m.trip.name}${m.trip.cheapest ? ` · ${m.trip.cheapest.price}` : ""}${m.pto ? " · pto" : m.wfh ? " · wfh" : ""}`}
        >
          {d}
        </a>
      ) : (
        <span key={iso} className={cls} title={iso > pricedUntil ? "not priced yet" : undefined}>
          {d}
        </span>
      ),
    );
  }
  return (
    <div className="month">
      <div className="mhead">
        {month.toLocaleString("en", { month: "short", timeZone: "UTC" })}
        {showYear && <span> {y}</span>}
      </div>
      <div className="grid">
        {["M", "T", "W", "T", "F", "S", "S"].map((w, i) => (
          <span key={i} className="wd">
            {w}
          </span>
        ))}
        {cells}
      </div>
    </div>
  );
}

// ---- trips ----
const Trips = ({ trips }: { trips: Trip[] }) => (
  <div className="trips">
    {trips.map(w => (
      <TripCard key={w.id} trip={w} />
    ))}
  </div>
);

// One of a trip's places with everything about it: its prices, where to stay.
type PlaceInfo = { code: string; name: string; points: DayPoint[]; best?: DayPoint; stays: StayGroup[] };

// Every place on the trip, cheapest first, the ones without prices last. From
// more than one airport, each day keeps its cheapest.
function placesOf(w: Trip): PlaceInfo[] {
  const manyOrigins = new Set(w.fares.map(f => f.origin)).size > 1;
  const names = new Map([...w.fares, ...w.missing].map(p => [p.dest, p.dest_name]));
  return [...names]
    .map(([code, name]) => {
      const byDay = new Map<number, DayPoint>();
      for (const f of w.fares.filter(f => f.dest === code)) {
        for (const p of f.flex ?? []) {
          const had = byDay.get(p.shift);
          if (!had || p.price_num < had.price_num) byDay.set(p.shift, manyOrigins ? { ...p, from: f.origin } : p);
        }
      }
      const points = [...byDay.values()];
      const best = points.length ? points.reduce((a, b) => (b.price_num < a.price_num ? b : a)) : undefined;
      return { code, name, points, best, stays: (w.stays ?? []).filter(g => g.dest === code) };
    })
    .sort((a, b) => (a.best?.price_num ?? 1e9) - (b.best?.price_num ?? 1e9));
}

// Closed: when, and the best price. Open: a line per place, one open at a
// time, starting with the cheapest.
function TripCard({ trip: w }: { trip: Trip }) {
  const c = w.cheapest;
  const surprises = w.surprises ?? [];
  const places = placesOf(w);
  const row = (p: PlaceInfo, i: number) => <PlaceRow key={p.code} trip={w} place={p} open={i === 0 && !!p.best} />;
  return (
    <details className={`card trip ${w.level}`} id={w.id}>
      <summary>
        <span className="dates" aria-label={`${wd(w.depart)} ${md(w.depart)} to ${wd(w.return)} ${md(w.return)}`}>
          <TripDay iso={w.depart} />
          <span className="to" aria-hidden="true">–</span>
          <TripDay iso={w.return} />
        </span>
        <span className="tmain">
          <span className="tname">{w.name}</span>
          <span className="tmeta">
            {w.nights} nights{w.pto.length > 0 && ` · ${w.pto.length} pto`}
          </span>
        </span>
        <span className="tright">
          {c ? (
            <>
              <span className="tprice amount" title={`${wd(c.depart)} ${md(c.depart)} → ${md(c.return)}`}>
                {c.price}
              </span>
              <span className="tmeta">{c.dest_name}</span>
            </>
          ) : (
            <Status at={LEVEL_AT[w.level]}>{LEVEL_LABEL[w.level]}</Status>
          )}
        </span>
      </summary>

      <div className="tbody">
        <WorkDays trip={w} />
        <div>
          {places.slice(0, PLACES_SHOWN).map(row)}
          {places.length > PLACES_SHOWN && (
            <details className="fold">
              <summary>{plural(places.length - PLACES_SHOWN, "more place")}</summary>
              {places.slice(PLACES_SHOWN).map(p => row(p, PLACES_SHOWN))}
            </details>
          )}
          {/* places I didn't pick that Google says are well under their usual price */}
          {surprises.length > 0 && (
            <details className="fold">
              <summary>{plural(surprises.length, "surprise")}, cheap but not on your list</summary>
              <FareList fares={surprises} />
            </details>
          )}
        </div>
      </div>
    </details>
  );
}

function PlaceRow({ trip: w, place: p, open }: { trip: Trip; place: PlaceInfo; open: boolean }) {
  const hasPlan = briefsEnabled() || briefFor(w, p.code).status !== "none";
  const stays = (["hotel", "rental"] as const).flatMap(kind => p.stays.find(g => g.kind === kind) ?? []);
  return (
    <details className="place" name={`place-${w.id}`} open={open}>
      <summary>
        <span className="pname">{p.name}</span>
        <span className="pwhen">
          {p.best && `${wd(p.best.depart)} ${md(p.best.depart)} → ${md(p.best.return)}`}
          {p.best?.is_deal && <span className="pdeal"> · deal</span>}
        </span>
        {p.best ? <span className="amount">{p.best.price}</span> : <span className="pnone">no prices</span>}
      </summary>
      <div className="pbody">
        {p.best && <DayPrices depart={w.depart} flex={w.flex_days} points={p.points} best={p.best} />}
        {stays.length > 0 && (
          <div className="stays">
            {stays.map(g => (
              <StayList key={g.kind} group={g} />
            ))}
          </div>
        )}
        {hasPlan && (
          <Link href={`/flights/brief/${encodeURIComponent(w.id)}/${p.code}`} className="textlink pplan">
            plan for {p.name}
          </Link>
        )}
        {!p.best && !stays.length && !hasPlan && <p className="hint">nothing found here yet</p>}
      </div>
    </details>
  );
}

// What the trip takes from work, in a line: "pto Fri 12, Tue 16 · wfh Wed 17".
function WorkDays({ trip }: { trip: Trip }) {
  const uses = new Map<string, string[]>();
  for (const d of weekdaysOf({ ...trip, return_on: trip.return })) {
    const use = d.holiday || d.use;
    uses.set(use, [...(uses.get(use) ?? []), `${wd(d.date)} ${fmt(d.date, { day: "numeric" })}`]);
  }
  if (!uses.size) return null;
  return (
    <p className="workline">
      {[...uses].map(([use, days]) => (
        <span key={use}>
          <b>{use}</b> {days.join(", ")}
        </span>
      ))}
    </p>
  );
}

// Where to stay in a place: the cheapest 4★+ hotels (or rentals) on the trip's
// own dates, folded under the lowest price.
const STAY_SHOWN = 3;

function StayList({ group: { kind, items, guests, searched_at } }: { group: StayGroup }) {
  const label = kind === "hotel" ? "hotels" : "rentals";
  if (!items.length) return <span className="st-kind none">no {label} 4★+</span>;
  return (
    <details className="fold st-kind">
      <summary>
        {label} from <b>{items[0].night}</b>
        <span className="st-n">/night</span>
      </summary>
      <ul>
        {items.slice(0, STAY_SHOWN).map((s: Stay) => (
          <li key={s.name}>
            <Out href={s.link} title={`${s.name} · ${s.total} total`}>
              <span className="st-sn">{s.name}</span>
              <span className="st-meta">
                {s.rating != null && `${s.rating}★`}
                {s.reviews != null && ` · ${s.reviews.toLocaleString("en")}`}
              </span>
              <span className="st-p amount">{s.night}</span>
            </Out>
          </li>
        ))}
      </ul>
      <p className="hint">
        for {plural(guests, "guest")}, checked {md(searched_at)}
      </p>
    </details>
  );
}

// One end of a trip, like a ticket stub: month, day, weekday.
function TripDay({ iso }: { iso: string }) {
  return (
    <span className="tday" aria-hidden="true">
      <span className="m">{fmt(iso, { month: "short" })}</span>
      <span className="dd">{fmt(iso, { day: "numeric" })}</span>
      <span className="w">{wd(iso)}</span>
    </span>
  );
}

// The one thing worth knowing about a fare: how it compares with usual, or
// failing that, how it's moved since the last scan.
function Compared({ f }: { f: Fare }) {
  const pct = f.vs_median === null ? 0 : Math.round(f.vs_median);
  if (pct !== 0)
    return (
      <span className={pct > 0 ? "mv down" : "mv up"} title={f.usual ? `usually ${f.usual}` : undefined}>
        {Math.abs(pct)}% {pct > 0 ? "under" : "over"} usual
      </span>
    );
  if (f.change)
    return (
      <span className={`mv ${f.change.dir}`}>
        {f.change.dir} {f.change.amount} since {md(f.change.since)}
      </span>
    );
  return f.usual ? <span>usually {f.usual}</span> : null;
}

// Fares, a line each. Other fares say how many nights; a trip's surprises
// needn't, since they're all about its dates.
function FareList({ fares, nights }: { fares: Fare[]; nights?: boolean }) {
  return (
    <div className="olist">
      {fares.map(f => (
        <div key={`${f.origin}-${f.dest}-${f.depart}`} className="orow">
          <span className="dest" title={`${f.origin}–${f.dest}`}>
            {f.dest_name}
          </span>
          <span className="odates">
            {wd(f.depart)} {md(f.depart)} → {md(f.return)}
            {nights && ` · ${f.nights}n`}
          </span>
          <span className="dp amount">{f.price}</span>
          <span className="badges">
            <Compared f={f} />
          </span>
          <Out className="go" href={f.link} aria-label={`${f.dest_name} on Google Flights`}>
            ↗
          </Out>
        </div>
      ))}
    </div>
  );
}
