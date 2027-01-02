import { notFound } from "next/navigation";
import { Out } from "@/components/out";
import { TopBar } from "@/components/top-bar";
import { plural } from "@/lib/text";
import { requireApp } from "@/server/auth";
import { briefFor, briefsEnabled, topUp, tripPlaces, type Category, type Events, type Guide, type GuideItem, type Itinerary, type Source } from "@/features/flights/server/briefs";
import { loadFlights } from "@/features/flights/server/flights";
import { fmt, md, mdRange, wd } from "@/features/flights/lib/days";
import { BriefControls } from "./brief-controls";
import { BriefTabs, type Panel } from "./brief-tabs";
import "@/features/flights/flights.css";
import "@/features/flights/brief.css";

const CATEGORY_LABEL: Record<Category, string> = { food: "food & drink", outdoors: "outdoors", neighbourhoods: "neighbourhoods" };

// One place on one trip, a tab each: a day-by-day plan, the things worth doing
// there (backed by what people actually said, with links), what's on during
// the dates, and the basics. What it leans towards is at the bottom. Made in the background by features/flights/server/briefs.ts. Friends can read it;
// only I can change what it leans towards or start it over.
export async function BriefPage({ params }: { params: Promise<{ trip: string; code: string }> }) {
  const { trip: tripId, code } = await params;
  const who = await requireApp("deals", `/flights/brief/${tripId}/${code}`);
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
  const panels: Panel[] = [];
  if (b.itinerary?.days.length) panels.push({ key: "plan", label: "plan", body: <Plan it={b.itinerary} plannedAt={b.plannedAt} today={meta.today} /> });
  if (items.length) panels.push({ key: "ideas", label: "ideas", count: items.length, body: <Ideas items={items} /> });
  if (b.events) panels.push({ key: "on", label: "what’s on", count: b.events.events.length, body: <WhatsOn events={b.events} /> });
  if (g) panels.push({ key: "know", label: "good to know", body: <Basics g={g} /> });
  const making = b.status === "pending" || b.status === "working";

  return (
    <div className="flights-page shell">
      <TopBar title={place.name} parent={{ href: `/flights#${trip.id}`, label: "flights" }} />
      <main className="brief column">
        <p className="sub apart">
          <span>{mdRange(trip.depart, trip.return)}</span>
          <span>{plural(trip.nights, "night")}</span>
        </p>

        {!briefsEnabled() && b.status === "none" && (
          <p className="note">plans need ANTHROPIC_API_KEY on the server.</p>
        )}
        {making && (
          <p className="note">
            {g ? "updating this brief…" : "making this brief, give it a few minutes"}
          </p>
        )}
        {!making && !b.planned && !b.itinerary && !owner && briefsEnabled() && <p className="note">no day-by-day plan for this one yet.</p>}
        {b.status === "failed" && <p className="err">this one didn&rsquo;t work ({b.error}). it tries again in a few hours.</p>}

        <BriefTabs panels={panels} />

        <BriefControls trip={trip.id} code={place.code} interests={b.interests} owner={owner} making={making} hasPlan={!!b.itinerary} />

        {g && (
          <p className="hint">
            from what people wrote online{b.madeAt && `, ${md(b.madeAt.slice(0, 10))}`}. double-check hours.
          </p>
        )}
      </main>
    </div>
  );
}

// Things to do, by kind: the best-backed few of each, the rest folded. A line
// each, opening to why, how and who said so.
const IDEAS_SHOWN = 4;

function Ideas({ items }: { items: GuideItem[] }) {
  return (Object.keys(CATEGORY_LABEL) as Category[]).map(c => {
    const list = items.filter(i => i.category === c);
    const shown = list.length === IDEAS_SHOWN + 1 ? list.length : IDEAS_SHOWN; // no "1 more"
    const rest = list.slice(shown);
    return (
      list.length > 0 && (
        <section key={c}>
          <h2 className="shead">{CATEGORY_LABEL[c]}</h2>
          <IdeaRows items={list.slice(0, shown)} />
          {rest.length > 0 && (
            <details className="fold">
              <summary>{rest.length} more</summary>
              <IdeaRows items={rest} />
            </details>
          )}
        </section>
      )
    );
  });
}

const IdeaRows = ({ items }: { items: GuideItem[] }) => (
  <ul className="rows">
    {items.map(i => (
      <li key={i.title} className="entry">
        <details>
          <summary className="row">
            <span className="r-title">{i.title}</span>
            <span className="r-meta">
              {i.area} · {i.time_needed}
              {i.book_ahead && ` · book ${i.book_ahead} ahead`}
            </span>
          </summary>
          <p className="c-how">{i.why}</p>
          <p className="c-how">{i.how}</p>
          {i.open && <p className="c-how">open: {i.open}</p>}
          <Sources list={i.sources} />
        </details>
      </li>
    ))}
  </ul>
);

function WhatsOn({ events: e }: { events: Events }) {
  return (
    <section>
      <p className="note">{e.season}</p>
      {e.weather && <p className="note">forecast: {e.weather}</p>}
      {e.conditions.map(c => (
        <p key={c.what} className="note">
          heads up: {c.what}: {c.note}
        </p>
      ))}
      {e.events.length === 0 ? (
        <p className="note">nothing big on those dates.</p>
      ) : (
        <ul className="rows">
          {e.events.map(x => (
            <li key={x.title} className="entry">
              <details>
                <summary className="row">
                  <span className="r-title">{x.title}</span>
                  <span className="r-meta">{x.when}</span>
                </summary>
                <p className="c-how">{x.what}</p>
                <p className="c-how">{x.how}</p>
                <Sources list={x.sources} />
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Basics({ g }: { g: Guide }) {
  return (
    <section className="basics">
      <h2 className="shead">stay in</h2>
      <ul>
        {g.bases.map(x => (
          <li key={x.area}>
            <b>{x.area}</b>: {x.why} <span className="faint">({x.good_for})</span>
          </li>
        ))}
      </ul>
      <h2 className="shead">getting around</h2>
      <p>{g.getting_around}</p>
      {g.skip.length > 0 && (
        <>
          <h2 className="shead">skip</h2>
          <ul>
            {g.skip.map(s => (
              <li key={s.what}>
                <b>{s.what}</b>: {s.why}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

// The plan: a line per day, opening to its times and spots (today starts
// open), then what to book. Where I sleep shows on the days it changes.
const mapLink = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

function Plan({ it, plannedAt, today }: { it: Itinerary; plannedAt: string | null; today: string }) {
  return (
    <>
      <ol className="days lines">
        {it.days.map((d, i) => (
          <li key={d.date}>
            <details open={d.date === today}>
              <summary>
                <span className="d-date">
                  {wd(d.date)} {fmt(d.date, { day: "numeric" })}
                </span>
                <span className="d-title">{d.title}</span>
                <span className="d-base">{d.kind === "wfh" ? "work day" : d.kind !== "leave" && d.base !== it.days[i - 1]?.base && d.base}</span>
              </summary>
              <ul className="slots">
                {d.slots.map((x, n) => (
                  <li key={n}>
                    <span className="d-time">{x.time}</span>
                    <div>
                      {x.what}
                      {x.where && (
                        <p>
                          <Out href={mapLink(x.where)}>{x.where}</Out>
                        </p>
                      )}
                      {x.how && <p>{x.how}</p>}
                    </div>
                  </li>
                ))}
                {d.rainy && (
                  <li>
                    <span className="d-time">if wet</span>
                    <div>{d.rainy}</div>
                  </li>
                )}
              </ul>
            </details>
          </li>
        ))}
      </ol>
      {it.book_now.length > 0 && (
        <section>
          <h2 className="shead">to book</h2>
          <ul className="to-book">
            {it.book_now.map((x, i) => (
              <li key={i}>
                {x.what} <span>{x.by}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {plannedAt && it.reason && (
        <p className="hint">
          re-planned {md(plannedAt.slice(0, 10))}: {it.reason}
        </p>
      )}
    </>
  );
}

function Sources({ list }: { list: Source[] }) {
  if (!list.length) return null;
  return (
    <p className="c-src">
      {list.map((s, i) => (
        <Out key={i} href={s.url} title={s.title}>
          {s.who}
        </Out>
      ))}
    </p>
  );
}
