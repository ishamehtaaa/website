import Link from "next/link";
import { Out } from "@/components/out";
import { Status } from "@/components/sun";
import { TopBar } from "@/components/top-bar";
import { cx, plural } from "@/lib/text";
import { requireApp } from "@/server/auth";
import { briefFor, briefsEnabled, topUp } from "@/features/flights/server/briefs";
import { loadFlights, type Fare, type FlightsData, type Health, type Level, type Stay, type StayGroup, type Trip } from "@/features/flights/server/flights";
import { DAY, isoOf, dayMs } from "@/lib/dates";
import { LEVEL_AT, LEVEL_LABEL, md, mdRange, wd, wday } from "@/features/flights/lib/days";
import { DayPrices, type DayPoint } from "./day-prices";
import { EditTrip, NewTrip } from "./trip-edit";
import { HideFare } from "./hide-fare";
import { AddPlace, TripPlaces } from "./trip-places";
import { shortName } from "@/features/flights/lib/hauls";
import { OpenOnHash } from "./open-on-hash";
import "@/features/flights/flights.css";

const OTHER_SHOWN = 5; // other fares listed before "N more"

// The trips to do something about, and what their rows say. They come first.
const NOW: Partial<Record<Level, string>> = { soon: LEVEL_LABEL.soon, book: "good price" };

// Unlisted, for me and friends (the friend link; settings stay mine). Also
// served as the root of deals.ishamehta.ca (see the host rewrite in
// next.config.ts).
export async function FlightsPage() {
  const who = await requireApp("deals");
  const loaded = await loadFlights();
  const mine = who === "owner";
  const settingsLink = mine && (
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
  const trips = [...windows].sort((a, b) => Number(b.level in NOW) - Number(a.level in NOW) || a.depart.localeCompare(b.depart));
  // trip briefs: start making any that upcoming trips are missing
  topUp(windows, meta.today);
  // a partial scan is normal (some routes have no fares): only the pip says so
  const alerts = meta.health.filter(h => h.level === "bad" || h.kind === "stale");
  const status = [`from ${meta.origins.join(" · ")}`, `${meta.queries} queries`, ...meta.health.map(healthText)].join(" · ");
  return (
    <div className="flights-page shell">
      <OpenOnHash trips={windows.map(w => w.id).join()} />
      <TopBar title="flights">
        {mine && <NewTrip />}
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

      {trips.length > 0 && (
        <div className="rows trips">
          {trips.map(w => (
            <TripRow key={w.id} trip={w} mine={mine} />
          ))}
        </div>
      )}

      <div className="extras">
        {trips.length > 0 && (
          <details className="fold">
            <summary>calendar</summary>
            <Calendar data={data} />
          </details>
        )}
        {other.length > 0 && (
          <details className="fold" open={!trips.length}>
            <summary>{trips.length ? plural(other.length, "other fare") : plural(other.length, "fare")}</summary>
            <FareList nights mine={mine} fares={other.slice(0, OTHER_SHOWN)} />
            {other.length > OTHER_SHOWN && (
              <details className="fold">
                <summary>{other.length - OTHER_SHOWN} more</summary>
                <FareList nights mine={mine} fares={other.slice(OTHER_SHOWN)} />
              </details>
            )}
          </details>
        )}
      </div>

      <p className="stamp" title={status}>
        <span className={`pip ${meta.status}`} aria-hidden="true" />
        prices from <time dateTime={meta.scanned_at}>{ago(meta.scanned_at)}</time>
      </p>
    </div>
  );
}

// "3h ago": the page renders per request, so the server's clock is the
// viewer's moment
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
  const first = new Date(dayMs(today));
  first.setUTCDate(1);
  // through the last priced day or the last trip, whichever is later
  const last = new Date(dayMs([meta.priced_until, ...windows.map(w => w.return)].sort().at(-1)!));
  const count = (last.getUTCFullYear() - first.getUTCFullYear()) * 12 + last.getUTCMonth() - first.getUTCMonth() + 1;

  const marks = new Map<string, DayMark>();
  for (const w of windows) {
    for (let t = dayMs(w.depart); t <= dayMs(w.return); t += DAY) {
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
// One of a trip's places with everything about it: its prices, where to stay.
type PlaceInfo = { code: string; name: string; points: DayPoint[]; best?: DayPoint; stays: StayGroup[] };

// Every place on the trip, cheapest first, the ones without prices last. From
// more than one airport, each day keeps its cheapest. Between days at the same
// price, the one nearest the trip's own dates is best.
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
      const best = points.length ? points.reduce((a, b) => (b.price_num - a.price_num || Math.abs(b.shift) - Math.abs(a.shift)) < 0 ? b : a) : undefined;
      return { code, name, points, best, stays: (w.stays ?? []).filter(g => g.dest === code) };
    })
    .sort((a, b) => (a.best?.price_num ?? 1e9) - (b.best?.price_num ?? 1e9));
}

// Closed: a line with its name, when, and the cheapest place. A price well
// under usual is green, and a trip to act on says so with a sun. The rest (how
// good, which days, pto) waits until it's open. I can change it there (`mine`).
function TripRow({ trip: w, mine }: { trip: Trip; mine: boolean }) {
  const surprises = w.surprises ?? [];
  const places = placesOf(w);
  const best = places[0]?.best;
  const now = NOW[w.level];
  return (
    <details className="entry trip" id={w.id}>
      <summary className="row">
        <span className="thead">
          <span className="r-title">{w.name}</span>
          {now && <Status at={LEVEL_AT[w.level]}>{now}</Status>}
        </span>
        <span className="r-meta twhen">{mdRange(w.depart, w.return)}</span>
        {!w.booked && (
          <span className="r-meta tfull">
            <span>
              {wday(w.depart)} to {wday(w.return)}
            </span>
            {w.pto.length > 0 && <span>{w.pto.length} pto</span>}
          </span>
        )}
        {(best || w.booked) && <span className="r-meta twhere">{places[0].name}</span>}
        {best ? (
          <span className={cx("amount tprice", best.is_deal && "in")}>{best.price}</span>
        ) : (
          <span className="r-meta tprice">{LEVEL_LABEL[w.level]}</span>
        )}
      </summary>

      <div className="tbody">
        {mine && <EditTrip depart={w.depart} />}
        {w.booked ? (
          <PlacePanel trip={w} place={places[0]} />
        ) : (
          <TripPlaces
            tabs={places.map(p => ({
              code: p.code,
              name: shortName(p.name),
              price: p.best?.price,
              deal: p.best?.is_deal,
              panel: <PlacePanel trip={w} place={p} />,
            }))}
          />
        )}
        {/* places I didn't pick that Google says are well under their usual price */}
        {surprises.length > 0 && (
          <details className="fold">
            <summary>{plural(surprises.length, "cheap surprise")}</summary>
            <FareList fares={surprises} mine={mine} addTo={w.depart} />
          </details>
        )}
      </div>
    </details>
  );
}

function PlacePanel({ trip: w, place: p }: { trip: Trip; place: PlaceInfo }) {
  const hasPlan = briefsEnabled() || briefFor(w, p.code).status !== "none";
  const stays = (["hotel", "rental"] as const).flatMap(kind => p.stays.find(g => g.kind === kind && g.items.length) ?? []);
  const plan = hasPlan && (
    <Link href={`/flights/brief/${encodeURIComponent(w.id)}/${p.code}`} className={w.booked ? "btn primary" : "btn"}>
      plan
    </Link>
  );
  return (
    <div className="pbody">
      {w.booked ? (
        <Going trip={w} name={shortName(p.name)} plan={plan} />
      ) : p.best ? (
        <DayPrices depart={w.depart} flex={w.flex_days} points={p.points} best={p.best} plan={plan} />
      ) : (
        plan
      )}
      {stays.length > 0 && (
        <div className="pmore">
          {stays.map(g => (
            <StayList key={g.kind} group={g} />
          ))}
        </div>
      )}
      {!p.best && !stays.length && !hasPlan && !w.booked && <p className="hint">nothing found here yet</p>}
    </div>
  );
}

// A booked trip: where, big as a price would be, then when and what it costs in
// days off, each under its own name.
function Going({ trip: w, name, plan }: { trip: Trip; name: string; plan: React.ReactNode }) {
  const facts = [
    ["leave", wday(w.depart)],
    ["come home", wday(w.return)],
    ["pto", w.pto.length ? plural(w.pto.length, "day") : "none"],
  ];
  return (
    <div className="dpick">
      <div className="dbuy">
        <b className="amount">{name}</b>
        <span className="deal">booked</span>
        <span className="dact">{plan}</span>
      </div>
      <dl className="facts">
        {facts.map(([what, value]) => (
          <div key={what}>
            <dt>{what}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// Where to stay in a place: the cheapest 4★+ hotels (or rentals) on the trip's
// own dates, folded under the lowest price.
const STAY_SHOWN = 3;

function StayList({ group: { kind, items, guests, searched_at } }: { group: StayGroup }) {
  return (
    <details className="st-kind">
      <summary title={`a night, for ${plural(guests, "guest")}, checked ${md(searched_at)}`}>
        <span className="textlink">{kind === "hotel" ? "hotels" : "rentals"}</span> from {items[0].night} a night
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
    </details>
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

// Fares, a line each. Other fares say when; a trip's surprises needn't, since
// they're all about its dates. When they're `mine` to change, I can add one to
// the trip that leaves on `addTo`, or hide one I didn't ask for.
function FareList({ fares, nights, mine, addTo }: { fares: Fare[]; nights?: boolean; mine: boolean; addTo?: string }) {
  return (
    <div className="olist">
      {fares.map(f => (
        <div key={`${f.origin}-${f.dest}-${f.depart}`} className="orow">
          <span className="dest" title={`${f.origin}–${f.dest}`}>
            {f.dest_name}
          </span>
          <span className="odates">
            {nights && `${wd(f.depart)} ${mdRange(f.depart, f.return)}`}
            {mine && addTo && <AddPlace depart={addTo} code={f.dest} name={f.dest_name} />}
            {mine && f.country && <HideFare code={f.dest} name={f.dest_name} country={f.country} />}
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
