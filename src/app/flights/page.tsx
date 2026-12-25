import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { briefFor, briefsEnabled, topUp, tripPlaces } from "@/server/briefs";
import { loadFlights, type Fare, type FlightsData, type Health, type Stay, type StayGroup, type Trip } from "@/server/flights";
import { Status } from "@/components/Sun";
import { DAY, fmt, isoOf, LEVEL_AT, LEVEL_LABEL, md, ms, wd } from "./days";
import { weekdaysOf } from "./timeoff";
import { OpenOnHash } from "./OpenOnHash";
import "./flights.css";

// Unlisted, for me and friends (the friend link; settings stay mine). Also
// served as the root of deals.ishamehta.ca (see the host rewrite in
// next.config.ts).
export const metadata: Metadata = { title: { absolute: "flights" }, robots: { index: false, follow: false } };

const OTHER_SHOWN = 10; // other fares listed before "N more"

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

      {windows.length > 0 && (
        <section className="trips">
          {windows.map(w => (
            <TripCard key={w.id} trip={w} today={meta.today} />
          ))}
        </section>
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
          <OtherList fares={other.slice(0, OTHER_SHOWN)} />
          {other.length > OTHER_SHOWN && (
            <details className="fold">
              <summary>{other.length - OTHER_SHOWN} more</summary>
              <OtherList fares={other.slice(OTHER_SHOWN)} />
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
  return `${priced}/${h.planned} priced · ${h.failed} failed · ${h.empty} empty${shown}`;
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
    const cls = [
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
    ]
      .filter(Boolean)
      .join(" ");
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
function TripCard({ trip: w, today }: { trip: Trip; today: string }) {
  const c = w.cheapest;
  const surprises = w.surprises ?? [];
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
          <span className="tmeta" title={`in ${w.days_away}d${w.flex_days ? ` · ±${w.flex_days}d flex` : ""}`}>
            {w.nights} nights{w.pto.length > 0 && ` · ${w.pto.length} pto`}
            {surprises.length > 0 && <span className="tsur"> · {surprises.length} surprise{surprises.length > 1 && "s"}</span>}
          </span>
        </span>
        <span className="tright">
          {c && (
            <span className="tprice" title={`${c.dest_name} · ${wd(c.depart)} ${md(c.depart)} → ${md(c.return)}`}>
              {c.price}
            </span>
          )}
          <Status at={LEVEL_AT[w.level]}>{LEVEL_LABEL[w.level]}</Status>
        </span>
      </summary>

      <div className="tbody">
        <WorkDays trip={w} />
        {w.fares.length > 0 && <PriceGrid trip={w} today={today} />}
        {w.missing.length > 0 && (
          <p className="missing">no prices for {w.missing.map(m => m.dest_name).join(", ")}</p>
        )}
        {surprises.length > 0 && <Surprises fares={surprises} />}
        {w.stays && w.stays.length > 0 && <Stays groups={w.stays} />}
        <Plans trip={w} />
      </div>
    </details>
  );
}

// Places I didn't pick for this trip that Google says are well under their
// usual price around its dates.
function Surprises({ fares }: { fares: Fare[] }) {
  return (
    <div>
      <div className="label" title="places not on this trip's list, unusually cheap on its dates">
        surprises
      </div>
      <div className="olist">
        {fares.map(f => (
          <div key={`${f.origin}-${f.dest}`} className="orow srow">
            <span className="dest">
              <span className="dn">{f.dest_name}</span>
              <span className="dc">
                {f.origin}–{f.dest}
              </span>
            </span>
            <span className="odates">
              {wd(f.depart)} {md(f.depart)} → {md(f.return)}
            </span>
            <span className="dp">{f.price}</span>
            <span className="badges">
              <Moves f={f} />
              {f.usual && <span className="was">usually {f.usual}</span>}
            </span>
            <a className="go" href={f.link} target="_blank" rel="noopener noreferrer" aria-label={`${f.dest_name} on Google Flights`}>
              ↗
            </a>
          </div>
        ))}
      </div>
    </div>
  );
}

// What the trip takes from work, day by day: "pto Wed 10, Fri 12 · wfh Thu 11
// · off Mon 15 (Family Day)".
function WorkDays({ trip }: { trip: Trip }) {
  const days = weekdaysOf({ ...trip, return_on: trip.return });
  if (!days.length) return null;
  return (
    <p className="workline">
      {(["pto", "wfh", "off"] as const).map(use => {
        const mine = days.filter(d => d.use === use);
        if (!mine.length) return null;
        return (
          <span key={use}>
            <b>{use}</b> {mine.map(d => `${wd(d.date)} ${fmt(d.date, { day: "numeric" })}${d.holiday ? ` (${d.holiday})` : ""}`).join(", ")}
          </span>
        );
      })}
    </p>
  );
}

// What to do: a link per place to its brief (what's on, a day-by-day plan
// and things to do), with how far along it is. "guide" has no plan until I open it.
const PLAN_STATE = { none: "not started", pending: "queued", working: "making…", ready: "", failed: "didn't work" } as const;

function Plans({ trip }: { trip: Trip }) {
  const places = tripPlaces(trip).map(p => ({ ...p, brief: briefFor(trip, p.code) }));
  if (!briefsEnabled() && places.every(p => p.brief.status === "none")) return null;
  return (
    <div className="plans">
      <div className="label">plans</div>
      <div className="chips">
        {places.map(p => (
          <Link key={p.code} href={`/flights/brief/${encodeURIComponent(trip.id)}/${p.code}`} className="chip">
            {p.name}
            {p.brief.status !== "ready" ? (
              <span className={p.brief.status === "failed" ? "hint failed" : "hint"}>{PLAN_STATE[p.brief.status]}</span>
            ) : (
              !p.brief.itinerary && <span className="hint">guide</span>
            )}
            <span className="hint" aria-hidden="true">
              →
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

// Where to stay: per place, the cheapest 4★+ hotel and rental on the trip's
// own dates, with a few more folded under each.
const STAY_SHOWN = 3;

function Stays({ groups }: { groups: StayGroup[] }) {
  const places = [...new Map(groups.map(g => [g.dest, g.dest_name])).entries()];
  const at = groups.map(g => g.searched_at).sort()[0];
  return (
    <div className="stays">
      <div className="label" title={`for ${groups[0].guests} · checked ${md(at)}`}>
        stays
      </div>
      {places.map(([dest, name]) => (
        <div key={dest} className="st-place">
          <span className="st-name">{name}</span>
          {(["hotel", "rental"] as const).map(kind => {
            const g = groups.find(x => x.dest === dest && x.kind === kind);
            return <StayList key={kind} kind={kind} items={g?.items ?? []} searched={!!g} />;
          })}
        </div>
      ))}
    </div>
  );
}

function StayList({ kind, items, searched }: { kind: "hotel" | "rental"; items: Stay[]; searched: boolean }) {
  const label = kind === "hotel" ? "hotels" : "rentals";
  if (!items.length) return <span className="st-kind none">{searched ? `no ${label} 4★+` : `${label} not checked yet`}</span>;
  return (
    <details className="fold st-kind">
      <summary>
        {label} from <b>{items[0].night}</b>
        <span className="st-n">/night</span>
      </summary>
      <ul>
        {items.slice(0, STAY_SHOWN).map(s => (
          <li key={s.name}>
            <a href={s.link} target="_blank" rel="noopener noreferrer" title={`${s.name} · ${s.total} total`}>
              <span className="st-sn">{s.name}</span>
              <span className="st-meta">
                {s.rating != null && `${s.rating}★`}
                {s.reviews != null && ` · ${s.reviews.toLocaleString("en")}`}
              </span>
              <span className="st-p">{s.night}</span>
            </a>
          </li>
        ))}
      </ul>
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

// The trip's prices as a grid: one row per place, one column per departure
// day in the flex range (same number of nights), your own dates outlined.
// Every price opens that exact trip on Google Flights.
function PriceGrid({ trip: w, today }: { trip: Trip; today: string }) {
  const shifts = Array.from({ length: w.flex_days * 2 + 1 }, (_, i) => i - w.flex_days);
  const dayOf = (s: number) => isoOf(ms(w.depart) + s * DAY);
  const top = w.cheapest?.price_num;
  return (
    <div className="pgrid-wrap">
      <div className={`pgrid${shifts.length > 11 ? " swipe" : shifts.length > 7 ? " wide" : ""}`} style={{ "--n": shifts.length } as React.CSSProperties}>
        <div className="prow phead">
          <span className="pdest">leave</span>
          {shifts.map((s, i) => {
            const d = dayOf(s);
            const newMonth = i === 0 || d.slice(8) === "01";
            return (
              <span
                key={s}
                className={`ph${s === 0 ? " zero" : ""}${d < today ? " past" : ""}`}
                title={`${wd(d)} ${md(d)} → ${md(isoOf(ms(d) + w.nights * DAY))}`}
              >
                <span className="phw">{wd(d)}</span>
                <span className="phd">{newMonth ? md(d) : fmt(d, { day: "numeric" })}</span>
              </span>
            );
          })}
        </div>
        {w.fares.map(f => {
          const at = new Map((f.flex ?? []).map(p => [p.shift, p]));
          const low = Math.min(...(f.flex ?? []).map(p => p.price_num));
          return (
            <div key={`${f.origin}-${f.dest}`} className="prow">
              <span className="pdest" title={`${f.origin}–${f.dest}`}>
                <span className="dn">{f.dest_name}</span>
                {f.usual && <span className="dc">usually {f.usual}</span>}
                <span className="dc">
                  <Moves f={f} />
                </span>
              </span>
              {shifts.map(s => {
                const p = at.get(s);
                const cls = [
                  "pc",
                  s === 0 && "zero",
                  p?.is_deal && "deal",
                  p && at.size > 1 && p.price_num === low && "low",
                  p && p.price_num === top && "top",
                ]
                  .filter(Boolean)
                  .join(" ");
                if (!p) return <span key={s} className={cls} aria-hidden="true" />;
                const why = `${p.usual ? ` · usually ${p.usual}` : ""}${p.is_deal ? " · deal" : ""}`;
                return (
                  <a
                    key={s}
                    className={cls}
                    href={p.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`${f.dest_name} · ${wd(p.depart)} ${md(p.depart)} → ${wd(p.return)} ${md(p.return)} · ${p.price}${why}`}
                  >
                    <Price n={p.price_num} />
                  </a>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// "1,611", with the comma in its own span so tight phone grids can drop it
function Price({ n }: { n: number }) {
  const [head, ...rest] = Math.round(n).toLocaleString("en").split(",");
  return (
    <span>
      {head}
      {rest.map((r, i) => (
        <Fragment key={i}>
          <span className="comma">,</span>
          {r}
        </Fragment>
      ))}
    </span>
  );
}

// Price movement on the exact dates: since the last scan, and against usual.
function Moves({ f }: { f: Fare }) {
  return (
    <>
      {f.change && (
        <span className={`mv ${f.change.dir}`} title={`since ${md(f.change.since)}`}>
          {" "}
          {f.change.dir === "down" ? "↓" : "↑"}
          {f.change.amount}
        </span>
      )}
      {f.vs_median !== null && Math.abs(f.vs_median) >= 1 && (
        <span className={`mv ${f.vs_median >= 0 ? "down" : "up"}`} title="vs usual price">
          {" "}
          {f.vs_median >= 0 ? "−" : "+"}
          {Math.abs(f.vs_median).toFixed(0)}%
        </span>
      )}
    </>
  );
}

function OtherList({ fares }: { fares: Fare[] }) {
  return (
    <div className="olist">
      {fares.map(f => (
        <div key={`${f.origin}-${f.dest}-${f.depart}`} className={`orow${f.is_deal ? " deal" : ""}`}>
          <span className="dest">
            <span className="dn">{f.dest_name}</span>
            <span className="dc">
              {f.origin}–{f.dest}
            </span>
          </span>
          <span className="odates">
            {wd(f.depart)} {md(f.depart)} → {md(f.return)} · {f.nights}n
          </span>
          <span className="dp">{f.price}</span>
          <span className="badges">
            <Moves f={f} />
            {f.usual ? <span className="was">usually {f.usual}</span> : f.is_deal && <Status at="noon">deal</Status>}
          </span>
          <a className="go" href={f.link} target="_blank" rel="noopener noreferrer" aria-label={`${f.dest_name} on Google Flights`}>
            ↗
          </a>
        </div>
      ))}
    </div>
  );
}
