import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { briefFor, briefsEnabled, topUp, tripPlaces, type Category, type Source } from "@/server/briefs";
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
      <main className="brief">
        <p className="b-trip">
          {trip.name} · {wd(trip.depart)} {md(trip.depart)} → {wd(trip.return)} {md(trip.return)} · {trip.nights} nights
        </p>

        <BriefControls code={place.code} interests={b.interests} owner={owner} making={making} />

        {!briefsEnabled() && b.status === "none" && (
          <p className="note">plans need ANTHROPIC_API_KEY on the server.</p>
        )}
        {making && (
          <p className="b-state">
            {g ? "updating this brief…" : "making this brief: it reads what people say about the place, so it takes a few minutes."}
          </p>
        )}
        {b.status === "failed" && <p className="b-state err">this one didn&rsquo;t work ({b.error}). it tries again in a few hours.</p>}

        {g && <p className="b-sum">{g.summary}</p>}

        {b.itinerary && b.itinerary.days.length > 0 && (
          <section>
            <h2 className="shead">the plan</h2>
            <ol className="days">
              {b.itinerary.days.map(d => (
                <li key={d.date}>
                  <div className="d-head">
                    <span className="d-date">
                      {fmt(d.date, { weekday: "short" })} {fmt(d.date, { day: "numeric" })}
                    </span>
                    <span className="d-title">{d.title}</span>
                  </div>
                  <ul>
                    {d.plan.map((p, i) => (
                      <li key={i}>
                        <span className="d-when">{p.when}</span>
                        {p.what}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </section>
        )}

        {b.events && (
          <section>
            <h2 className="shead">what&rsquo;s on</h2>
            <p className="b-season">{b.events.season}</p>
            {b.events.events.length === 0 ? (
              <p className="note">nothing big on those dates.</p>
            ) : (
              <ul className="cards">
                {b.events.events.map(e => (
                  <li key={e.title}>
                    <details>
                      <summary>
                        <span className="c-title">{e.title}</span>
                        <span className="c-meta">{e.when}</span>
                        <span className="c-why">{e.what}</span>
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
            <h2 className="shead">things to do</h2>
            <ul className="cards">
              {items.map(i => (
                <li key={i.title}>
                  <details>
                    <summary>
                      <span className="c-title">{i.title}</span>
                      <span className="c-meta">
                        {CATEGORY_LABEL[i.category]} · {i.time_needed}
                      </span>
                      <span className="c-why">{i.why}</span>
                    </summary>
                    <p className="c-how">{i.how}</p>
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
                <b>{g.stay.area}</b>: {g.stay.why}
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
          <p className="b-foot">
            from what people wrote online{b.madeAt && `, as of ${md(b.madeAt.slice(0, 10))}`}. check hours and dates before you go.
          </p>
        )}
      </main>
    </div>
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
