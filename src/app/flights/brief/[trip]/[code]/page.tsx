import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { briefFor, briefsEnabled, topUp, tripPlaces, type Category, type DayKind, type Itinerary, type Source } from "@/server/briefs";
import { loadFlights } from "@/server/flights";
import { fmt, md, wd } from "../../../days";
import { BriefControls } from "./BriefControls";
import "../../../flights.css";
import "./brief.css";

// One place on one trip: what's on during the dates, a day-by-day plan, and
// the things worth doing there (backed by what people actually said, with
// links). Made in the background by server/briefs.ts. Friends can read it;
// only I can change what it leans towards or start it over.
export const metadata: Metadata = { title: { absolute: "flights · plans" }, robots: { index: false, follow: false } };

const CATEGORY_LABEL: Record<Category, string> = { food: "food & drink", outdoors: "outdoors", neighbourhoods: "neighbourhoods" };

export default async function BriefPage({ params }: { params: Promise<{ trip: string; code: string }> }) {
  const { trip: tripId, code } = await params;
  const who = await requireViewer("friend", `/flights/brief/${tripId}/${code}`);
  const loaded = await loadFlights();
  if ("error" in loaded) {
    return (
      <div className="flights-page shell">
        <TopBar title="plans" parent={{ href: "/flights", label: "flights" }} />
        <p className="note">{loaded.error}</p>
      </div>
    );
  }
  const { windows, meta } = loaded.data;
  const trip = windows.find(w => w.id === decodeURIComponent(tripId));
  const place = trip && tripPlaces(trip).find(p => p.code === code.toUpperCase());
  if (!trip || !place) notFound();

  topUp(windows, meta.today);
  const b = briefFor(trip, place.code);
  const g = b.guide;
  const owner = who === "owner";
  // the categories it leans towards; none ticked shows everything
  const shown = b.interests.filter((i): i is Category => i !== "slow");
  const items = g ? g.items.filter(i => !shown.length || shown.includes(i.category)) : [];
  const making = b.status === "pending" || b.status === "working";

  return (
    <div className="flights-page shell">
      <TopBar title={place.name} parent={{ href: `/flights#${trip.id}`, label: "flights" }} />
      <main className="brief column">
        <p className="sub">
          {trip.name} · {wd(trip.depart)} {md(trip.depart)} → {wd(trip.return)} {md(trip.return)} · {trip.nights} nights
        </p>

        <BriefControls trip={trip.id} code={place.code} interests={b.interests} owner={owner} making={making} hasPlan={!!b.itinerary} />

        {!briefsEnabled() && b.status === "none" && (
          <p className="note">plans need ANTHROPIC_API_KEY on the server.</p>
        )}
        {making && (
          <p className="note">
            {g ? "updating this brief…" : "making this brief: it reads what people say about the place, so it takes a few minutes."}
          </p>
        )}
        {!making && !b.planned && !b.itinerary && !owner && briefsEnabled() && <p className="note">no day-by-day plan for this one yet.</p>}
        {b.status === "failed" && <p className="err">this one didn&rsquo;t work ({b.error}). it tries again in a few hours.</p>}

        {g && <p className="b-sum">{g.summary}</p>}

        {b.itinerary && b.itinerary.days.length > 0 && <Plan it={b.itinerary} plannedAt={b.plannedAt} />}

        {b.events && (
          <section>
            <h2 className="shead">what&rsquo;s on</h2>
            <p className="note">{b.events.season}</p>
            {b.events.weather && <p className="note">forecast: {b.events.weather}</p>}
            {b.events.conditions.map(c => (
              <p key={c.what} className="note">
                heads up: {c.what}: {c.note}
              </p>
            ))}
            {b.events.events.length === 0 ? (
              <p className="note">nothing big on those dates.</p>
            ) : (
              <ul className="rows">
                {b.events.events.map(e => (
                  <li key={e.title} className="entry">
                    <details>
                      <summary className="row">
                        <span className="r-title">{e.title}</span>
                        <span className="r-meta">{e.when}</span>
                        <span className="r-excerpt">{e.what}</span>
                      </summary>
                      <p className="c-how">{e.how}</p>
                      <Sources list={e.sources} />
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {g && (
          <section>
            <h2 className="shead">{b.itinerary ? "more ideas" : "things to do"}</h2>
            <ul className="rows">
              {items.map(i => (
                <li key={i.title} className="entry">
                  <details>
                    <summary className="row">
                      <span className="r-title">{i.title}</span>
                      <span className="r-meta">
                        {i.area} · {CATEGORY_LABEL[i.category]} · {i.time_needed}
                        {i.book_ahead && ` · book ${i.book_ahead} ahead`}
                      </span>
                      <span className="r-excerpt">{i.why}</span>
                    </summary>
                    <p className="c-how">{i.how}</p>
                    {i.open && <p className="c-how">open: {i.open}</p>}
                    <Sources list={i.sources} />
                  </details>
                </li>
              ))}
            </ul>
          </section>
        )}

        {g && (
          <section className="basics">
            <h2 className="shead">good to know</h2>
            <dl>
              <dt>stay in</dt>
              <dd>
                <ul>
                  {g.bases.map(x => (
                    <li key={x.area}>
                      <b>{x.area}</b>: {x.why} <span className="faint">({x.good_for})</span>
                    </li>
                  ))}
                </ul>
              </dd>
              <dt>getting around</dt>
              <dd>{g.getting_around}</dd>
              {g.skip.length > 0 && (
                <>
                  <dt>skip</dt>
                  <dd>
                    <ul>
                      {g.skip.map(s => (
                        <li key={s.what}>
                          <b>{s.what}</b>: {s.why}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </>
              )}
            </dl>
          </section>
        )}

        {g && (
          <p className="hint">
            from what people wrote online{b.madeAt && `, as of ${md(b.madeAt.slice(0, 10))}`}. check hours and dates before you go.
          </p>
        )}
      </main>
    </div>
  );
}

// The plan: where to sleep, what to book now, then a card per day with
// rough times, the exact spot and the practical how.
const KIND_LABEL: Record<DayKind, string> = { arrive: "arrive", off: "", wfh: "work day", leave: "fly home" };

function Plan({ it, plannedAt }: { it: Itinerary; plannedAt: string | null }) {
  return (
    <section>
      <h2 className="shead">the plan</h2>
      {plannedAt && (
        <p className="note">
          {it.reason ? `re-planned ${md(plannedAt.slice(0, 10))}: ${it.reason}` : `planned ${md(plannedAt.slice(0, 10))}`}
        </p>
      )}
      {it.bases.length > 0 && (
        <p className="p-bases">
          <span className="d-when">sleep</span>
          {it.bases.map((x, i) => (
            <span key={i} title={x.why}>
              {i > 0 && " → "}
              <b>{x.area}</b> {md(x.from)}–{md(x.to)}
            </span>
          ))}
        </p>
      )}
      {it.book_now.length > 0 && (
        <div className="p-book">
          <span className="d-when">book</span>
          <ul>
            {it.book_now.map((x, i) => (
              <li key={i}>
                <b>{x.what}</b> <span className="faint">· {x.by}</span> · {x.why}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ol className="days">
        {it.days.map(d => (
          <li key={d.date} className={d.kind}>
            <div className="d-head">
              <span className="d-date">
                {fmt(d.date, { weekday: "short" })} {fmt(d.date, { day: "numeric" })}
              </span>
              <span className="d-title">{d.title}</span>
              <span className="d-base">
                {KIND_LABEL[d.kind] && <span className="d-kind">{KIND_LABEL[d.kind]}</span>}
                {d.base}
              </span>
            </div>
            <ul>
              {d.slots.map((x, i) => (
                <li key={i}>
                  <span className="d-time">{x.time}</span>
                  <span className="d-slot">
                    <b>{x.what}</b>
                    {x.where && <span className="faint"> · {x.where}</span>}
                    <span className="d-how">
                      {x.how}
                      {x.source && (
                        <>
                          {" "}
                          <a href={x.source} target="_blank" rel="noopener noreferrer">
                            source
                          </a>
                        </>
                      )}
                    </span>
                  </span>
                </li>
              ))}
              {d.rainy && (
                <li className="d-rainy">
                  <span className="d-time">if wet</span>
                  <span className="d-slot">{d.rainy}</span>
                </li>
              )}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Sources({ list }: { list: Source[] }) {
  if (!list.length) return null;
  return (
    <p className="c-src">
      {list.map((s, i) => (
        <a key={i} href={s.url} target="_blank" rel="noopener noreferrer" title={s.title}>
          {s.who}
        </a>
      ))}
    </p>
  );
}
