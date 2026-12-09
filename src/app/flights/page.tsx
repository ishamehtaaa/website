import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isOwner } from "@/server/auth";
import { loadFlights, type Fare, type Trip } from "@/server/flights";
import { Ago } from "./Ago";
import "./flights.css";

// Owner-only and unlisted: nothing links here. Also served as the root of
// deals.ishamehta.ca (see the host rewrite in next.config.ts).
export const metadata: Metadata = { title: { absolute: "flights" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const OTHER_SHOWN = 10;

export default async function FlightsPage() {
  if (!(await isOwner())) redirect(`/login?next=${encodeURIComponent("/flights")}`);
  const loaded = await loadFlights();

  if ("error" in loaded) {
    return (
      <div className="flights-page">
        <main>
          <header className="mast">
            <span className="brand">flights</span>
          </header>
          <p className="fl-error">{loaded.error}</p>
        </main>
      </div>
    );
  }

  const { meta, windows, other } = loaded.data;
  return (
    <div className="flights-page">
      <main>
        <header className="mast">
          <span className="brand">
            flights <span className="from">from {meta.origins.join(" & ")}</span>
          </span>
          <span className="stamp">
            <span className={`pip ${meta.status}`} aria-hidden="true" />
            prices from <Ago iso={meta.scanned_iso} fallback={meta.scanned_at} />
          </span>
        </header>

        <section className="hero">
          <h1>{meta.headline}</h1>
          {meta.lede && <p>{meta.lede}</p>}
        </section>

        {meta.health.map((h) => (
          <p key={h.text} className={`note ${h.level}`} role="status">
            <b>{h.level === "bad" ? "scan problem." : "heads up."}</b> {h.text}
          </p>
        ))}

        {windows.length > 0 && (
          <section>
            <div className="shead">
              <span>your trips</span>
              <span>round trip · {meta.currency}</span>
            </div>
            {windows.map((w, i) => (
              <TripRow key={w.id} trip={w} open={w.verdict.level === "book" || w.verdict.level === "soon" || (i === 0 && !!w.best)} />
            ))}
          </section>
        )}

        {other.length > 0 && (
          <section className="other">
            <div className="shead">
              <span>{windows.length ? "other fares" : "all fares"}</span>
              <span>best first</span>
            </div>
            <OtherList fares={other.slice(0, OTHER_SHOWN)} />
            {other.length > OTHER_SHOWN && (
              <details className="more">
                <summary>show all {other.length}</summary>
                <OtherList fares={other.slice(OTHER_SHOWN)} />
              </details>
            )}
          </section>
        )}

        <footer>
          Round trip, one adult, economy, in {meta.currency}. A fare is a deal when it&apos;s under your price limit for
          its distance, or at least {meta.pct}% below what the route usually costs once a few scans of history exist. Each
          trip also checks departures a few days either side. Google Flights prices trips up to about 330 days ahead.
          Booking-time advice is a rule of thumb, not a forecast. Last scan attempt {meta.latest_at} ({meta.queries}{" "}
          queries).
        </footer>
      </main>
    </div>
  );
}

function TripRow({ trip: w, open }: { trip: Trip; open: boolean }) {
  return (
    <details className="trip" id={w.id} open={open}>
      <summary>
        <span className="cal">
          <span className="m">{w.mon}</span>
          <span className="d">{w.day}</span>
        </span>
        <span className="tmain">
          <span className="tname">{w.name}</span>
          <span className="tmeta">
            <span>{w.span}</span>
            <span>{w.nights} nights</span>
            <span>in {w.days_away} days</span>
          </span>
        </span>
        <span className="tright">
          {w.best && (
            <span className="tprice">
              <small>from</small>
              {w.best.price}
            </span>
          )}
          <span className={`chip ${w.verdict.level}`}>{w.verdict.label.toLowerCase()}</span>
        </span>
      </summary>

      <div className="tbody">
        <p className="verdict">{w.verdict.text}</p>
        {w.best && <p className="timing">{w.timing.text}</p>}
        {w.fares.map((f, i) => (
          <FareRow key={`${f.origin}-${f.dest}-${f.dates}`} fare={f} best={i === 0} />
        ))}
        {w.fares.length > 0 && w.missing.length > 0 && (
          <p className="missing">no price yet for {w.missing.join(", ")}.</p>
        )}
      </div>
    </details>
  );
}

function Signal({ f }: { f: Fare }) {
  const lines: React.ReactNode[] = [];
  if (f.is_deal) lines.push(<span key="d" className="deal">deal</span>);
  if (f.lowest) lines.push(<span key="l" className="down">lowest tracked</span>);
  else if (f.change)
    lines.push(
      <span key="c" className={f.change.dir}>
        {f.change.dir === "down" ? "↓" : "↑"} {f.change.amount} since {f.change.since}
      </span>,
    );
  if (f.vs_median !== null)
    lines.push(
      <span key="m">
        {Math.abs(f.vs_median).toFixed(0)}% {f.vs_median >= 0 ? "under" : "over"} usual
      </span>,
    );
  else if (!lines.length) lines.push(<span key="f">{f.tracked <= 1 ? "first look" : "unchanged"}</span>);
  return <span className="sig">{lines}</span>;
}

function FareRow({ fare: f, best }: { fare: Fare; best: boolean }) {
  return (
    <div className={best ? "fare best" : "fare"}>
      <span>
        <span className="dn">{f.dest_name}</span>
        <span className="dr">
          {f.route}
          {f.alt && (
            <em>
              {" "}
              · {f.alt}: {f.dates}
            </em>
          )}
        </span>
      </span>
      <span className="track" title={`${f.dest_name}: ${f.price}`}>
        <span style={{ width: `${f.bar_pct ?? 0}%` }} />
      </span>
      <span className="dp">{f.price}</span>
      <Signal f={f} />
      <a className="go" href={f.google_link} target="_blank" rel="noopener noreferrer">
        flights ↗
      </a>
      {f.flex && (
        <p className="flex">
          leave {f.flex.shift} ({f.flex.dates}) for {f.flex.price}, <b>saving {f.flex.save}</b>.{" "}
          <a href={f.flex.link} target="_blank" rel="noopener noreferrer">
            see those dates ↗
          </a>
        </p>
      )}
    </div>
  );
}

function OtherList({ fares }: { fares: Fare[] }) {
  return (
    <div className="olist">
      {fares.map((f) => (
        <div key={`${f.origin}-${f.dest}-${f.dates}`} className="orow">
          <span>
            <span className="dn">{f.dest_name}</span>
            {f.is_deal && <span className="chip book">deal</span>}
            <span className="dr">
              {f.route} · {f.dates} · {f.nights} nights
            </span>
          </span>
          <span className="dp">{f.price}</span>
          <span className="sig">
            {f.vs_median === null ? (
              <span>–</span>
            ) : (
              <span className={f.vs_median >= 0 ? "down" : "up"}>
                {Math.abs(f.vs_median).toFixed(0)}% {f.vs_median >= 0 ? "under" : "over"}
              </span>
            )}
          </span>
          <a className="go" href={f.google_link} target="_blank" rel="noopener noreferrer">
            flights ↗
          </a>
        </div>
      ))}
    </div>
  );
}
