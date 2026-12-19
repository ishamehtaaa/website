import type { Metadata } from "next";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { loadFlights, type Fare, type FlexPoint, type FlightsData, type Health, type Level, type Trip } from "@/server/flights";
import { daysBetween, DAY, fmt, isoOf, LEVEL_LABEL, md, ms, wd } from "./days";
import { OpenOnHash } from "./OpenOnHash";
import "./flights.css";

// Unlisted, for me and friends (the friend link; settings stay mine). Also
// served as the root of deals.ishamehta.ca (see the host rewrite in
// next.config.ts).
export const metadata: Metadata = { title: { absolute: "flights" }, robots: { index: false, follow: false } };

const OTHER_SHOWN = 10; // other fares listed before "+N"
const OPEN: Level[] = ["book", "soon"]; // trips open on load

export default async function FlightsPage() {
  const who = await requireViewer("friend", "/flights");
  const loaded = await loadFlights();
  const settingsLink = who === "owner" && (
    <Link href="/flights/settings" className="btn">
      edit trips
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
            <span key={i} className={`hchip ${h.level}`}>
              {healthText(h)}
            </span>
          ))}
        </div>
      )}

      <Summary data={data} />

      {windows.length > 0 ? (
        <section className="trips">
          {windows.map(w => (
            <TripRow key={w.id} trip={w} open={OPEN.includes(w.level)} today={meta.today} />
          ))}
        </section>
      ) : (
        <p className="note">
          no trips yet.{" "}
          {who === "owner" && (
            <Link href="/flights/settings" className="textlink">
              add one
            </Link>
          )}
        </p>
      )}

      {other.length > 0 && (
        <section className="other">
          <h2 className="shead">
            {windows.length ? "other fares" : "fares"} <span>{other.length}</span>
          </h2>
          <OtherList fares={other.slice(0, OTHER_SHOWN)} />
          {other.length > OTHER_SHOWN && (
            <details className="more">
              <summary>+{other.length - OTHER_SHOWN}</summary>
              <OtherList fares={other.slice(OTHER_SHOWN)} />
            </details>
          )}
        </section>
      )}
    </div>
  );
}

// "3 hours ago": the page renders per request, so the server's clock is the
// viewer's moment
function ago(iso: string): string {
  const mins = (Date.now() - Date.parse(iso)) / 60000;
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (mins < 60) return rtf.format(-Math.round(mins), "minute");
  if (mins < 60 * 36) return rtf.format(-Math.round(mins / 60), "hour");
  return rtf.format(-Math.round(mins / 1440), "day");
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
    .filter(w => w.cheapest)
    .sort((a, b) => a.cheapest!.price_num - b.cheapest!.price_num)[0];
  if (!c.book && !c.soon && !c.watch && !c.other_deals && !best) return null;
  return (
    <p className="summary">
      {c.book > 0 && (
        <span className="book">
          <b>{c.book}</b> to book
        </span>
      )}
      {c.soon > 0 && (
        <span className="soon">
          <b>{c.soon}</b> to decide soon
        </span>
      )}
      {c.watch > 0 && (
        <span className="watch">
          <b>{c.watch}</b> watching
        </span>
      )}
      {c.other_deals > 0 && (
        <span>
          <b>{c.other_deals}</b> other deals
        </span>
      )}
      {best && (
        <span>
          <a href={`#${best.id}`}>
            from <b>{best.cheapest!.price}</b> · {best.name}
          </a>
        </span>
      )}
    </p>
  );
}

// ---- trips: a plain list, each opening in place to its places and prices ----
function TripRow({ trip: w, open, today }: { trip: Trip; open: boolean; today: string }) {
  const c = w.cheapest;
  return (
    <details className={`trip ${w.level}`} id={w.id} open={open}>
      <summary>
        <span className="tmain">
          <span className="tname">{w.name}</span>
          <span className="tmeta">
            {wd(w.depart)} {md(w.depart)} → {wd(w.return)} {md(w.return)} · {w.nights} nights · {away(w.days_away)}
          </span>
        </span>
        <span className="tright">
          {c && <span className="tprice">{c.price}</span>}
          <span className={`chip ${w.level}`}>{LEVEL_LABEL[w.level]}</span>
        </span>
      </summary>

      <div className="tbody">
        <p className="when">{bookingAdvice(w, today)}</p>
        {w.fares.length > 0 && (
          <div className="fares">
            {w.fares.map(f => (
              <FareRow key={`${f.origin}-${f.dest}`} fare={f} />
            ))}
          </div>
        )}
        {w.missing.length > 0 && <p className="missing">no prices yet for {w.missing.map(m => m.dest_name).join(", ")}</p>}
        {w.flex_days > 0 && w.fares.length > 0 && (
          <details className="alldays">
            <summary>compare every day</summary>
            <PriceKey />
            <PriceGrid trip={w} today={today} />
          </details>
        )}
      </div>
    </details>
  );
}

function away(days: number): string {
  if (days <= 0) return "now";
  if (days === 1) return "tomorrow";
  if (days < 14) return `in ${days} days`;
  if (days < 60) return `in ${Math.round(days / 7)} weeks`;
  return `in ${Math.round(days / 30)} months`;
}

// When to book, in words, from the scanner's best-booking window.
function bookingAdvice(w: Trip, t: string): string {
  const { sweet_from: from, sweet_to: to, opens } = w.booking;
  if (opens > t) return `not on sale yet: fares open around ${md(opens)}.`;
  if (t < from) return `no rush: the best time to book starts ${md(from)}.`;
  if (t <= to) {
    const left = daysBetween(t, to);
    return left === 0 ? "a good time to book: today is the last good day." : `a good time to book: best until ${md(to)}, ${left} ${left === 1 ? "day" : "days"} left.`;
  }
  return `book soon: the best time to book was until ${md(to)}.`;
}

// One place on a trip: its price on your dates, and a cheaper day nearby if
// there is one. Each price opens that exact trip on Google Flights.
function FareRow({ fare: f }: { fare: Fare }) {
  const flex = f.flex ?? [];
  const mine = flex.find(p => p.shift === 0);
  const best = flex.reduce<FlexPoint | null>((a, p) => (!a || p.price_num < a.price_num ? p : a), null);
  const cheaper = best && best.shift !== 0 && (!mine || best.price_num < mine.price_num) ? best : null;
  return (
    <div className={`fare${f.is_deal ? " deal" : ""}`}>
      <span className="dest">
        <span className="dn">{f.dest_name}</span>
        <span className="dc">
          {f.stops !== null && (f.stops === 0 ? "nonstop" : `${f.stops} stop`)}
          {f.airline && ` · ${f.airline}`}
          <Moves f={f} />
        </span>
      </span>
      <span className="fprices">
        <a className="fp" href={f.link} target="_blank" rel="noopener noreferrer" title="your dates, on Google Flights">
          {f.price} ↗
        </a>
        {f.is_deal && <span className="chip book">deal</span>}
        {cheaper && (
          <a className="cheaper" href={cheaper.link} target="_blank" rel="noopener noreferrer">
            or {cheaper.price} leaving {wd(cheaper.depart)} {md(cheaper.depart)}
          </a>
        )}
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
        {w.fares.map(f => {
          const at = new Map((f.flex ?? []).map(p => [p.shift, p]));
          const low = Math.min(...(f.flex ?? []).map(p => p.price_num));
          return (
            <div key={`${f.origin}-${f.dest}`} className="prow">
              <span className="pdest" title={`${f.origin}–${f.dest}${f.airline ? ` · ${f.airline}` : ""}`}>
                <span className="dn">{f.dest_name}</span>
                <span className="dc">
                  {f.stops !== null && (f.stops === 0 ? "nonstop" : `${f.stops} stop`)}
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
