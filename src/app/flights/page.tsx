import type { Metadata } from "next";
import { Geist } from "next/font/google";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isOwner } from "@/server/auth";
import { loadFlights, type Fare, type FlightsData, type Health, type Level, type Trip } from "@/server/flights";
import { Ago } from "./Ago";
import { OpenOnHash } from "./OpenOnHash";
import "./flights.css";

// Owner-only and unlisted: nothing links here. Also served as the root of
// deals.ishamehta.ca (see the host rewrite in next.config.ts). Every limit on
// this page comes from the scanner's config ([dashboard] in airplane's
// config.toml), delivered as data.settings.
export const metadata: Metadata = { title: { absolute: "flights" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const geist = Geist({ subsets: ["latin"], variable: "--fl-font" });

const LABEL: Record<Level, string> = {
  book: "book",
  watch: "watch",
  soon: "decide soon",
  closed: "not on sale",
  none: "no prices",
};

// ---- dates: everything is a calendar day, kept in UTC so nothing shifts ----
const DAY = 86_400_000;
const ms = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const isoOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en", { timeZone: "UTC", ...o }).format(ms(iso));
const md = (iso: string) => fmt(iso, { month: "short", day: "numeric" });
const wd = (iso: string) => fmt(iso, { weekday: "short" });
const days = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY);

export default async function FlightsPage() {
  if (!(await isOwner())) redirect(`/login?next=${encodeURIComponent("/flights")}`);
  const loaded = await loadFlights();

  if ("error" in loaded) {
    return (
      <div className={`flights-page ${geist.variable}`}>
        <main>
          <header className="mast">
            <span className="brand">flights</span>
          </header>
          <p className="fl-error">{loaded.error}</p>
        </main>
      </div>
    );
  }

  const data = loaded.data;
  const { meta, settings, windows, other } = data;
  return (
    <div className={`flights-page ${geist.variable}`}>
      <OpenOnHash />
      <main>
        <header className="mast">
          <span className="brand">
            flights <span className="from">{meta.origins.join(" · ")}</span>
          </span>
          <span className="stamp">
            <span className={`pip ${meta.status}`} aria-hidden="true" />
            <Ago iso={meta.scanned_at} fallback={md(meta.scanned_at)} />
            <span className="faint">
              · {meta.queries} queries · {meta.currency}
            </span>
            <Link href="/flights/settings" className="gear" aria-label="settings">
              settings
            </Link>
          </span>
        </header>

        {meta.health.length > 0 && (
          <div className="health" role="status">
            {meta.health.map((h, i) => (
              <HealthChip key={i} h={h} />
            ))}
          </div>
        )}

        <Stats data={data} />
        {windows.length > 0 && <Calendar data={data} />}

        {windows.length > 0 && (
          <section className="trips">
            {windows.map((w) => (
              <TripCard key={w.id} trip={w} open={settings.open_levels.includes(w.level)} today={meta.today} />
            ))}
          </section>
        )}

        {other.length > 0 && (
          <section className="other">
            <h2 className="shead">
              {windows.length ? "other fares" : "fares"} <span>{other.length}</span>
            </h2>
            <OtherList fares={other.slice(0, settings.other_shown)} />
            {other.length > settings.other_shown && (
              <details className="more">
                <summary>+{other.length - settings.other_shown}</summary>
                <OtherList fares={other.slice(settings.other_shown)} />
              </details>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

function HealthChip({ h }: { h: Health }) {
  if (h.kind === "stale") return <span className="hchip warn">last scan {Math.round(h.hours)}h ago</span>;
  const priced = h.planned - h.failed - h.empty;
  return (
    <span className={`hchip ${h.level}`}>
      <b>
        {priced}/{h.planned}
      </b>{" "}
      priced · {h.failed} failed · {h.empty} empty
      {h.kind === "no_prices" && h.shown_at && <span className="faint"> · showing {md(h.shown_at)}</span>}
    </span>
  );
}

function Stats({ data }: { data: FlightsData }) {
  const c = data.meta.counts;
  const cheapest = data.windows
    .map((w) => w.cheapest)
    .filter((f) => !!f)
    .sort((a, b) => a.price_num - b.price_num)[0];
  const tiles: [string, React.ReactNode, string][] = [
    ["book", c.book, LABEL.book],
    ["soon", c.soon, LABEL.soon],
    ["watch", c.watch, LABEL.watch],
    ["closed", c.closed, LABEL.closed],
  ];
  if (c.other) tiles.push(["other", c.other_deals, "other deals"]);
  if (cheapest) tiles.push(["low", cheapest.price, `lowest · ${cheapest.dest}`]);
  return (
    <div className="stats">
      {tiles.map(([k, n, label]) => (
        <div key={k} className={`stat ${k}`}>
          <span className="n">{n}</span>
          <span className="l">{label}</span>
        </div>
      ))}
    </div>
  );
}

// ---- calendar: months ahead, trips painted on as coloured spans ----
type DayMark = { trip: Trip; start: boolean; end: boolean; pto: boolean; wfh: boolean; flex: boolean };

function Calendar({ data }: { data: FlightsData }) {
  const { meta, settings, windows, other } = data;
  const today = meta.today;
  const first = new Date(ms(today));
  first.setUTCDate(1);
  let count = settings.calendar_months;
  if (!count) {
    const last = [meta.priced_until, ...windows.map((w) => w.return)].sort().at(-1)!;
    const l = new Date(ms(last));
    count = (l.getUTCFullYear() - first.getUTCFullYear()) * 12 + l.getUTCMonth() - first.getUTCMonth() + 1;
  }

  const marks = new Map<string, DayMark>();
  // flex days first (the days a shifted trip could cover), so trips paint over them
  for (const w of windows) {
    for (let t = ms(w.depart) - w.flex_days * DAY; t <= ms(w.return) + w.flex_days * DAY; t += DAY) {
      const iso = isoOf(t);
      if (iso < w.depart || iso > w.return)
        marks.set(iso, { trip: w, start: false, end: false, pto: false, wfh: false, flex: true });
    }
  }
  for (const w of windows) {
    for (let t = ms(w.depart); t <= ms(w.return); t += DAY) {
      const iso = isoOf(t);
      marks.set(iso, {
        trip: w,
        start: iso === w.depart,
        end: iso === w.return,
        pto: w.pto.includes(iso),
        wfh: w.wfh.includes(iso),
        flex: false,
      });
    }
  }
  const dealDays = new Set(other.filter((f) => f.is_deal).map((f) => f.depart));

  const months = Array.from({ length: count }, (_, i) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1)));

  return (
    <section className="calendar" aria-label="calendar">
      <div className="months">
        {months.map((m, i) => (
          <Month
            key={m.toISOString()}
            month={m}
            showYear={i === 0 || m.getUTCMonth() === 0}
            today={today}
            pricedUntil={meta.priced_until}
            marks={marks}
            dealDays={dealDays}
          />
        ))}
      </div>
      <div className="legend">
        {(["book", "soon", "watch", "closed"] as Level[]).map((l) => (
          <span key={l}>
            <i className={`sw ${l}`} />
            {LABEL[l]}
          </span>
        ))}
        <span>
          <i className="sw pto" />
          pto
        </span>
        <span>
          <i className="sw wfh" />
          wfh
        </span>
        <span>
          <i className="sw flex" />
          flex
        </span>
        <span>
          <i className="sw beyond" />
          not priced yet
        </span>
        {dealDays.size > 0 && (
          <span>
            <i className="sw dot" />
            other deal
          </span>
        )}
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
  const cells: React.ReactNode[] = Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />);
  for (let d = 1; d <= n; d++) {
    const iso = isoOf(Date.UTC(y, mo, d));
    const m = marks.get(iso);
    const cls = [
      "d",
      iso < today && "past",
      iso === today && "today",
      iso > pricedUntil && "beyond",
      m && (m.flex ? `flex ${m.trip.level}` : `in ${m.trip.level}`),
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
          title={`${m.trip.name}${m.flex ? " · flex" : m.trip.cheapest ? ` · ${m.trip.cheapest.price}` : ""}${m.pto ? " · pto" : m.wfh ? " · wfh" : ""}`}
        >
          {d}
        </a>
      ) : (
        <span key={iso} className={cls}>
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
function TripCard({ trip: w, open, today }: { trip: Trip; open: boolean; today: string }) {
  const c = w.cheapest;
  return (
    <details className={`trip ${w.level}`} id={w.id} open={open}>
      <summary>
        <span className="dates">
          <span className="m">{fmt(w.depart, { month: "short" })}</span>
          <span className="dd">{fmt(w.depart, { day: "numeric" })}</span>
        </span>
        <span className="tmain">
          <span className="tname">{w.name}</span>
          <span className="tmeta">
            <span>
              {wd(w.depart)} {md(w.depart)} → {wd(w.return)} {md(w.return)}
            </span>
            <span>{w.nights}n</span>
            {w.flex_days > 0 && <span>±{w.flex_days}d</span>}
            <span>in {w.days_away}d</span>
            {w.pto.length > 0 && <span>{w.pto.length} pto</span>}
          </span>
        </span>
        <span className="tright">
          <span className="tline">
            <span className={`chip ${w.level}`}>{LABEL[w.level]}</span>
            {c && <span className="tprice">{c.price}</span>}
          </span>
          {c && (
            <span className="tdest">
              {c.dest}
              {c.shift !== 0 && (
                <em>
                  {" "}
                  · {wd(c.depart)} {md(c.depart)}
                </em>
              )}
            </span>
          )}
        </span>
      </summary>

      <div className="tbody">
        <BookingLine trip={w} today={today} />
        {w.fares.length > 0 && <PriceGrid trip={w} today={today} />}
        {w.missing.length > 0 && (
          <div className="missing">
            <span className="ml">no prices</span>
            {w.missing.map((m) => (
              <span key={m.dest} className="mchip" title={m.dest_name}>
                {m.dest_name}
              </span>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

// When to book, on one line: the best-booking window as a span on a track
// that runs from today (or the window's start) to departure.
function BookingLine({ trip: w, today }: { trip: Trip; today: string }) {
  const { sweet_from: from, sweet_to: to, opens } = w.booking;
  const start = [today, from].sort()[0];
  const span = Math.max(days(start, w.depart), 1);
  const pos = (iso: string) => Math.min(Math.max((days(start, iso) / span) * 100, 0), 100);
  const a = pos(from);
  const b = pos(to);
  const now = pos(today);
  const sale = opens > today ? pos(opens) : null;
  const inWindow = sale === null && today >= from && today <= to;
  const state =
    sale !== null
      ? `on sale ${md(opens)}`
      : today < from
        ? `best from ${md(from)}`
        : inWindow
          ? `best now · ${days(today, to)}d left`
          : `best was by ${md(to)}`;
  return (
    <div className="booking" title={`best time to book: ${md(from)} – ${md(to)}`}>
      <span className={`bk-state${inWindow ? " on" : ""}`}>{state}</span>
      <span className="track">
        {sale !== null && <span className="closed" style={{ left: `${now}%`, width: `${sale - now}%` }} />}
        {b > a && <span className="sweet" style={{ left: `${a}%`, width: `${b - a}%` }} />}
        {now > 0 && <span className="past" style={{ width: `${now}%` }} />}
        <span className="now" style={{ left: `${now}%` }} />
      </span>
      <span className="bk-end">✈ {md(w.depart)}</span>
    </div>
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
      <div className="pgrid" style={{ "--n": shifts.length } as React.CSSProperties}>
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
        {w.fares.map((f) => {
          const at = new Map((f.flex ?? []).map((p) => [p.shift, p]));
          const low = Math.min(...(f.flex ?? []).map((p) => p.price_num));
          return (
            <div key={`${f.origin}-${f.dest}`} className="prow">
              <span className="pdest">
                <span className="dn">{f.dest_name}</span>
                <span className="dc">
                  {f.origin}–{f.dest}
                  {f.stops !== null && <> · {f.stops === 0 ? "nonstop" : `${f.stops} stop`}</>}
                  <Moves f={f} />
                </span>
              </span>
              {shifts.map((s) => {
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
                const why = p.is_deal ? (p.deal_by === "median" ? " · deal: under usual" : " · deal: under limit") : "";
                return (
                  <a
                    key={s}
                    className={cls}
                    href={p.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`${f.dest_name} · ${wd(p.depart)} ${md(p.depart)} → ${wd(p.return)} ${md(p.return)} · ${p.price}${why}`}
                  >
                    {Math.round(p.price_num).toLocaleString("en")}
                  </a>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="pkey" aria-hidden="true">
        <span>
          <i className="k zero" />
          your dates
        </span>
        <span>
          <i className="k deal" />
          deal
        </span>
        <span>
          <i className="k low" />
          cheapest day
        </span>
      </div>
    </div>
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
      {fares.map((f) => (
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
            {f.is_deal && <span className="b deal">deal</span>}
            <Moves f={f} />
          </span>
          <a className="go" href={f.link} target="_blank" rel="noopener noreferrer" aria-label={`${f.dest_name} on Google Flights`}>
            ↗
          </a>
        </div>
      ))}
    </div>
  );
}
