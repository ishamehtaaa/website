"use client";
import { useState } from "react";
import { attempt, flash } from "@/components/Flash";
import { Tabs } from "@/components/Tabs";
import { TopBar } from "@/components/TopBar";
import { api } from "@/lib/api";
import { plural } from "@/lib/text";
import { okToLeave } from "@/lib/unsaved";
import type { Destination, SettingsPayload, TravelWindow } from "@/server/flights";
import { addDays, daysBetween, isoOf, wmd } from "../days";
import { marksFor, ptoIn, type PtoYear } from "../timeoff";
import { Rules, Stays } from "./Booking";
import { Places } from "./Places";
import { Pto, ptoLeft } from "./Pto";
import { TripForm } from "./TripForm";
import { shortName, type HaulOf } from "./hauls";
import type { Commit } from "./section";

// Flights settings, a tab each for trips, places, pto and booking. Trips are a
// plain list like the bookshelf, each opening in place to a small form with its
// own save. Places are a grid of names, each opening its own options.
// Every save goes straight to the scanner (which starts a fresh scan).

const TABS = ["trips", "places", "pto", "booking"] as const;

// What's open, at most one thing: a new trip at the top, or one trip by its
// place in travel_windows.
type Panel = { kind: "new"; key: number } | { kind: "trip"; index: number } | null;

export function SettingsEditor({
  initial,
  initialPto,
  today,
}: {
  initial: SettingsPayload;
  initialPto: PtoYear[];
  today: string;
}) {
  const [saved, setSaved] = useState(initial);
  const [pto, setPto] = useState(initialPto);
  const [panel, setPanel] = useState<Panel>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("trips");
  const s = saved.settings;
  const places = s.destinations.curated;
  const nameOf = (code: string) => shortName(places.find(p => p.code === code)?.name ?? code);

  // the scanner's hauls already include your own picks; a place it hasn't
  // seen yet counts as medium, as it does there
  const haulOf: HaulOf = p => p.haul ?? saved.hauls[p.code] ?? "medium";

  const commit: Commit = async (next, done = "saved · scanning soon") => {
    setSaved(await api<SettingsPayload>("/api/flights/settings", { method: "PUT", body: next }));
    flash(done);
  };

  // A trip form's save: its new places join your places too.
  async function saveTrip(index: number | null, trip: TravelWindow, added: Destination[]) {
    const known = new Set(places.map(p => p.code));
    const curated = [...places, ...added.filter(p => !known.has(p.code) && trip.destinations.includes(p.code))];
    const travel_windows =
      index === null ? [...s.travel_windows, trip] : s.travel_windows.map((w, i) => (i === index ? trip : w));
    await commit({ ...s, destinations: { curated }, travel_windows }, index === null ? "trip added · scanning soon" : undefined);
    setPanel(null);
  }

  async function savePto(years: PtoYear[]) {
    setPto(await api<PtoYear[]>("/api/flights/pto", { method: "PUT", body: { years } }));
    flash("saved");
  }

  // Under a trip's work days: what it costs, and what that leaves for the year.
  function ptoNote(trip: TravelWindow, others: TravelWindow[]): string {
    const left = [...new Set(trip.pto.map(d => Number(d.slice(0, 4))))].flatMap(year => {
      const y = pto.find(p => p.year === year);
      if (y?.allowance == null) return [];
      return `${ptoLeft(y.allowance - y.other - ptoIn([...others, trip], year))} for ${year}`;
    });
    return [`uses ${trip.pto.length} pto`, ...left].join(" · ");
  }

  const removeTrip = (index: number) =>
    attempt("couldn't remove that", async () => {
      await commit({ ...s, travel_windows: s.travel_windows.filter((_, i) => i !== index) }, "trip removed");
      setPanel(null);
    });

  function startAdd() {
    // a new trip already open keeps what's typed
    if (panel?.kind !== "new") {
      if (!okToLeave()) return;
      setPanel({ kind: "new", key: Date.now() });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const order = s.travel_windows
    .map((w, i) => [w, i] as const)
    .sort(([a], [b]) => a.depart.localeCompare(b.depart));

  // the next trip starts two weeks after your last one comes home
  const last = order.at(-1)?.[0];
  const newDepart = last ? addDays(last.return_on, 14) : addDays(isoOf(Date.now()), 60);
  const blank: TravelWindow = {
    name: "",
    depart: newDepart,
    return_on: addDays(newDepart, 5),
    destinations: [],
    max_stops: 1,
    flex_days: 2,
    ...marksFor(newDepart, addDays(newDepart, 5)),
  };

  return (
    <>
      <TopBar title="settings" parent={{ href: "/flights", label: "flights" }}>
        {tab === "trips" && (
          <button type="button" className="btn primary towel add" onClick={startAdd}>
            + trip
          </button>
        )}
      </TopBar>

      <Tabs label="settings" options={TABS} value={tab} onPick={setTab} />

      {/* every tab stays mounted, so switching keeps what you've typed */}
      <main className="settings form">
        <section hidden={tab !== "trips"}>
          {panel?.kind === "new" && (
            <div className="addslot">
              <TripForm
                key={panel.key}
                initial={blank}
                places={places}
                others={s.travel_windows}
                ptoNote={t => ptoNote(t, s.travel_windows)}
                haulOf={haulOf}
                isNew
                onSave={(t, added) => saveTrip(null, t, added)}
                onCancel={() => setPanel(null)}
              />
            </div>
          )}
          {order.length === 0 && panel?.kind !== "new" && <p className="note">no trips yet. + trip to add one.</p>}
          <div className="rows">
            {order.map(([w, i]) => {
              const open = panel?.kind === "trip" && panel.index === i;
              const nights = daysBetween(w.depart, w.return_on);
              return (
                <article key={`${i}-${w.depart}`} className={open ? "entry open" : "entry"}>
                  <button
                    type="button"
                    className="row"
                    aria-expanded={open}
                    onClick={() => okToLeave() && setPanel(open ? null : { kind: "trip", index: i })}
                  >
                    <span className="r-title">{w.name || "untitled trip"}</span>
                    <span className="r-meta">
                      {wmd(w.depart)} → {wmd(w.return_on)} · {plural(nights, "night")}
                      {w.flex_days > 0 && ` · ±${plural(w.flex_days, "day")}`} · {w.pto.length} pto
                    </span>
                    <span className="r-excerpt">{placesLine(w.destinations.map(nameOf))}</span>
                  </button>
                  {open && (
                    <TripForm
                      initial={w}
                      places={places}
                      others={s.travel_windows.filter((_, j) => j !== i)}
                      ptoNote={t => ptoNote(t, s.travel_windows.filter((_, j) => j !== i))}
                      haulOf={haulOf}
                      onSave={(t, added) => saveTrip(i, t, added)}
                      onCancel={() => setPanel(null)}
                      onDelete={() => removeTrip(i)}
                    />
                  )}
                </article>
              );
            })}
          </div>
        </section>

        <div hidden={tab !== "places"}>
          <Places settings={s} haulOf={haulOf} commit={commit} />
        </div>

        <div hidden={tab !== "pto"}>
          <Pto trips={s.travel_windows} years={pto} today={today} onSave={savePto} />
        </div>

        <div className="booking" hidden={tab !== "booking"}>
          <Rules settings={s} haulOf={haulOf} currency={saved.currency} commit={commit} />
          {s.stays && (
            <Stays settings={s} stays={s.stays} used={saved.stays_used ?? 0} hasKey={saved.stays_key ?? false} commit={commit} />
          )}
          <p className="hint">
            flying from {saved.origin} · prices in {saved.currency}
          </p>
        </div>
      </main>

      {tab === "trips" && !panel && (
        <button type="button" className="btn primary towel addbar" onClick={startAdd}>
          + trip
        </button>
      )}
    </>
  );
}

// the first few places, and how many more
function placesLine(names: string[]) {
  if (!names.length) return "no places yet";
  return names.length > 5 ? `${names.slice(0, 4).join(", ")} +${names.length - 4}` : names.join(", ");
}
