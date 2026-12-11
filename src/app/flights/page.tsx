import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MenuButton } from "@/components/SideNavDrawer";
import { viewer } from "@/server/auth";
import { loadFlights, type Fare, type FlightsData, type Health, type Level, type Trip } from "@/server/flights";
import { Ago } from "./Ago";
import { OpenOnHash } from "./OpenOnHash";
import "./flights.css";

// Unlisted, for me and friends (the friend link; settings stay mine). Also served as the root of
// deals.ishamehta.ca (see the host rewrite in next.config.ts). Every limit on
// this page comes from the scanner's config ([dashboard] in airplane's
// config.toml), delivered as data.settings.
export const metadata: Metadata = { title: { absolute: "flights" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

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
  const who = await viewer();
  if (!who) redirect(`/login?next=${encodeURIComponent("/flights")}`);
  const loaded = await loadFlights();

  if ("error" in loaded) {
    return (
      <div className="flights-page">
        <main className="shell">
          <header className="mast">
            <span className="mast-l">
              <MenuButton />
              <h1 className="title">flights</h1>
            </span>
          </header>
          <p className="fl-error">{loaded.error}</p>
        </main>
      </div>
    );
  }

  const data = loaded.data;
  const { meta, settings, windows, other } = data;
  // a partial scan is normal (some routes have no fares): only the pip says so
  const alerts = meta.health.filter((h) => h.level === "bad" || h.kind === "stale");
  const status = [`from ${meta.origins.join(" · ")}`, `${meta.queries} queries`, ...meta.health.map(healthText)].join(" · ");
  return (
    <div className="flights-page">
      <OpenOnHash />
      <main className="shell">
        <header className="mast">
          <span className="mast-l">
            <MenuButton />
            <h1 className="title">flights</h1>
          </span>
          <span className="stamp" title={status}>
            <span className={`pip ${meta.status}`} aria-hidden="true" />
            <Ago iso={meta.scanned_at} fallback={md(meta.scanned_at)} />
            {who === "owner" && (
              <Link href="/flights/settings" className="btn">
                settings
              </Link>
            )}
          </span>
        </header>

        {alerts.length > 0 && (
          <div className="health" role="status">
            {alerts.map((h, i) => (
              <span key={i} className={`hchip ${h.level}`}>
                {healthText(h)}
              </span>
            ))}
          </div>
        )}

        <Summary data={data} />
        {windows.length > 0 && <Calendar data={data} />}

        {windows.length > 0 && (
          <section className="trips">
            <PriceKey />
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

function healthText(h: Health): string {
  if (h.kind === "stale") return `last scan ${Math.round(h.hours)}h ago`;
  const priced = h.planned - h.failed - h.empty;
  const shown = h.kind === "no_prices" && h.shown_at ? ` · showing ${md(h.shown_at)}` : "";
  return `${priced}/${h.planned} priced · ${h.failed} failed · ${h.empty} empty${shown}`;
}

// One line instead of a row of tiles: what needs doing, then the best price.
// Zero counts are left out.
function Summary({ data }: { data: FlightsData }) {
  const c = data.meta.counts;
  const best = data.windows
    .filter((w) => w.cheapest)
    .sort((a, b) => a.cheapest!.price_num - b.cheapest!.price_num)[0];
  const parts: [string, React.ReactNode][] = [];
  if (c.book) parts.push(["book", <><b>{c.book}</b> to book</>]);
  if (c.soon) parts.push(["soon", <><b>{c.soon}</b> to decide soon</>]);
  if (c.watch) parts.push(["watch", <><b>{c.watch}</b> watching</>]);
  if (c.other_deals) parts.push(["other", <><b>{c.other_deals}</b> other deals</>]);
  if (best) {
    parts.push([
      "low",
      <a href={`#${best.id}`}>
        from <b>{best.cheapest!.price}</b> · {best.name}
      </a>,
    ]);
  }
  if (!parts.length) return null;
  return (
    <p className="summary">
      {parts.map(([k, node]) => (
        <span key={k} className={k}>
          {node}
        </span>
      ))}
    </p>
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

  // months with nothing on them are left out (this month stays, for "today")
  const busy = new Set([...marks.keys(), ...dealDays].map((iso) => iso.slice(0, 7)));
  const months = Array.from({ length: count }, (_, i) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1))).filter(
    (m, i) => i === 0 || busy.has(m.toISOString().slice(0, 7)),
  );
  // the legend names only what's on the calendar
  const levels = (["book", "soon", "watch", "closed"] as Level[]).filter((l) => windows.some((w) => w.level === l));
  const has = {
    pto: windows.some((w) => w.pto.length),
    wfh: windows.some((w) => w.wfh.length),
    flex: windows.some((w) => w.flex_days > 0),
  };

  return (
    <section className="calendar" aria-label="calendar">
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
      <div className="legend">
        {levels.map((l) => (
          <span key={l}>
            <i className={`sw ${l}`} />
            {LABEL[l]}
          </span>
        ))}
        {has.pto && (
          <span>
            <i className="sw pto" />
            pto
          </span>
        )}
        {has.wfh && (
          <span>
            <i className="sw wfh" />
            wfh
          </span>
        )}
        {has.flex && (
          <span className="wide">
            <i className="sw flex" />
            flex
          </span>
        )}
        <span className="wide">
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
          <span
            className="tmeta"
            title={`${wd(w.depart)} ${md(w.depart)} → ${wd(w.return)} ${md(w.return)} · in ${w.days_away}d${w.pto.length ? ` · ${w.pto.length} pto` : ""}${w.flex_days ? ` · ±${w.flex_days}d flex` : ""}`}
          >
            → {wd(w.return)} {md(w.return)} · {w.nights}n
          </span>
        </span>
        <span className="tright">
          {c && (
            <span className="tprice" title={`${c.dest_name} · ${wd(c.depart)} ${md(c.depart)} → ${md(c.return)}`}>
              {c.price}
            </span>
          )}
          <span className={`chip ${w.level}`}>{LABEL[w.level]}</span>
        </span>
      </summary>

      <div className="tbody">
        <BookingLine trip={w} today={today} />
        {w.fares.length > 0 && <PriceGrid trip={w} today={today} />}
        {w.missing.length > 0 && (
          <p className="missing">no prices for {w.missing.map((m) => m.dest_name).join(", ")}</p>
        )}
      </div>
    </details>
  );
}

// When to book, on one line: the best-booking window as a span on a track
// that runs from today (or the window's start) to departure (the track's end).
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
              <span className="pdest" title={`${f.origin}–${f.dest}${f.airline ? ` · ${f.airline}` : ""}`}>
                <span className="dn">{f.dest_name}</span>
                <span className="dc">
                  {f.stops !== null && (f.stops === 0 ? "nonstop" : `${f.stops} stop`)}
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
    </div>
  );
}

// What the price grids' cells mean, once above all the trips.
function PriceKey() {
  return (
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
        <i className="k top" />
        trip&apos;s cheapest
      </span>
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
            {f.is_deal && <span className="chip book">deal</span>}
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
