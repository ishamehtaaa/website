"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { attempt } from "@/components/flash";
import { Field, Modal } from "@/components/modal";
import { api, errorMessage } from "@/lib/api";
import { flip } from "@/lib/lists";
import { plural } from "@/lib/text";
import { useUnsaved } from "@/lib/unsaved";
import type { Destination, SettingsPayload, TravelWindow } from "@/features/flights/server/flights";
import { DateInput } from "@/components/date-input";
import { addDays, daysBetween, isoOf } from "@/lib/dates";
import { fmt, md, wd, wmd } from "@/features/flights/lib/days";
import { addTrip, changeTrip, loadSettings, removeTrip } from "@/features/flights/lib/save-settings";
import { placeName, shortName } from "@/features/flights/lib/hauls";
import { PlacePicker } from "@/features/flights/components/settings/place-picker";
import { marksFor, ptoIn, ptoLeft, weekdaysOf, yearOf, type DayUse, type PtoYear } from "@/features/flights/lib/timeoff";

// "edit" on a trip, and "+ trip" in the top bar: the same small panel, over
// the page, and the only place trips are changed: where, when, and which place is
// booked. Booking one stops the prices and plans for the rest, on these dates.

const NEXT_USE: Record<DayUse, DayUse> = { pto: "wfh", wfh: "off", off: "pto" };

// What the panel needs: my settings as they are now, and my pto by year.
type Loaded = { mine: SettingsPayload; years: PtoYear[] };

function useTripPanel() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const open = () =>
    attempt("couldn't open that", async () => {
      const [mine, years] = await Promise.all([loadSettings(), api<PtoYear[]>("/api/flights/pto")]);
      setLoaded({ mine, years });
    });
  return { loaded, open, close: () => setLoaded(null) };
}

export function EditTrip({ depart }: { depart: string }) {
  const { loaded, open, close } = useTripPanel();
  const trip = loaded?.mine.settings.travel_windows.find(w => w.depart === depart);
  return (
    <>
      <button type="button" className="textlink tedit" onClick={open}>
        edit
      </button>
      {loaded && trip && <TripPanel {...loaded} old={trip} onClose={close} />}
    </>
  );
}

export function NewTrip() {
  const { loaded, open, close } = useTripPanel();
  return (
    <>
      <button type="button" className="btn primary towel" onClick={open}>
        + trip
      </button>
      {loaded && <TripPanel {...loaded} onClose={close} />}
    </>
  );
}

// a new trip starts two weeks after the last one comes home, or a couple of
// months from now
function blankTrip(trips: TravelWindow[], years: PtoYear[]): TravelWindow {
  const last = trips.map(w => w.return_on).sort().at(-1);
  const today = isoOf(Date.now());
  const depart = last && last > today ? addDays(last, 14) : addDays(today, 60);
  const return_on = addDays(depart, 5);
  return { name: "", depart, return_on, destinations: [], max_stops: 1, flex_days: 2, ...marksFor(years, depart, return_on) };
}

function TripPanel({ mine, years, old, onClose }: Loaded & { old?: TravelWindow; onClose: () => void }) {
  const router = useRouter();
  const others = mine.settings.travel_windows.filter(t => t !== old);
  const [initial] = useState(() => old ?? blankTrip(others, years));
  const [w, setW] = useState(initial);
  // the trip as of its last good dates, for carrying the day marks over
  const [marked, setMarked] = useState(initial);
  const [added, setAdded] = useState<Destination[]>([]);
  const [gone, setGone] = useState<string | null>(null); // the last place taken off, to put back
  const [error, setError] = useState("");
  useUnsaved(JSON.stringify(w) !== JSON.stringify(initial));

  const nights = daysBetween(w.depart, w.return_on);
  const ok = nights >= 1 && nights <= 60;
  const places = [...mine.settings.destinations.curated, ...added];
  const nameOf = (code: string) => shortName(places.find(p => p.code === code)?.name ?? code);
  const setPlaces = (destinations: string[]) =>
    setW({ ...w, destinations, booked: w.booked && destinations.includes(w.booked) ? w.booked : null });

  function setDates(depart: string, return_on: string) {
    // moving the day it leaves moves the whole trip
    if (depart !== w.depart && ok) return_on = addDays(depart, nights);
    const length = daysBetween(depart, return_on);
    if (length < 1 || length > 60) return setW({ ...w, depart, return_on });
    const next = { ...w, depart, return_on, ...marksFor(years, depart, return_on, marked) };
    setMarked(next);
    setW(next);
  }

  function turn(day: string, from: DayUse) {
    const use = NEXT_USE[from];
    const list = (kind: DayUse, days: string[]) => [...days.filter(d => d !== day), ...(use === kind ? [day] : [])].sort();
    const next = { ...w, pto: list("pto", w.pto), wfh: list("wfh", w.wfh) };
    setMarked(next);
    setW(next);
  }

  // what it costs, and what that leaves for the year
  const left = [...new Set(w.pto.map(yearOf))].flatMap(year => {
    const y = years.find(p => p.year === year);
    return y?.allowance == null ? [] : `${ptoLeft(y.allowance - y.other - ptoIn([...others, w], year))} for ${year}`;
  });

  // saved: show the page as it is now, with this trip open (open-on-hash.tsx)
  async function send(work: () => Promise<unknown>, hash: string) {
    try {
      await work();
    } catch (e) {
      return setError(errorMessage(e, "couldn't save"));
    }
    history.replaceState(null, "", hash || location.pathname + location.search);
    router.refresh();
    onClose();
  }

  function submit() {
    const next = { ...w, name: w.name.trim() };
    if (!next.name) return setError("give the trip a name");
    if (!ok) return setError("a trip is 1 to 60 nights");
    if (!w.destinations.length) return setError("pick at least one place");
    const fresh = added.filter(p => w.destinations.includes(p.code));
    const said = next.booked ? (next.booked === old?.booked ? "saved" : `booked, ${nameOf(next.booked)} it is`) : undefined;
    return send(
      () => (old ? changeTrip(old.depart, () => next, fresh, said) : addTrip(next, fresh, said)),
      `#w-${w.depart}`,
    );
  }

  return (
    <Modal
      title={old ? "edit trip" : "new trip"}
      okLabel={old ? "save" : "add"}
      look={old ? "primary plank" : "primary towel"}
      start={old && <ConfirmButton onConfirm={() => send(() => removeTrip(old.depart), "")} />}
      onSubmit={submit}
      onCancel={onClose}
    >
      <Field label="name">
        <input value={w.name} placeholder="spring long weekend" onChange={e => setW({ ...w, name: e.target.value })} />
      </Field>
      <div className="field">
        <span>where</span>
        <div className="chips">
          {w.destinations.length > 0 && (
            <ul className="chips">
              {w.destinations.map(code => (
                <li key={code} className="chip place">
                  {nameOf(code)}
                  <button
                    type="button"
                    aria-label={`take ${nameOf(code)} off`}
                    onClick={() => {
                      setPlaces(w.destinations.filter(c => c !== code));
                      setGone(code);
                    }}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <PlacePicker
            label="+ add places"
            title="add places"
            many
            places={places}
            chosen={w.destinations}
            haulOf={p => p.haul ?? mine.hauls[p.code] ?? "medium"}
            onPick={code => setPlaces(flip(w.destinations, code))}
            onNew={a => {
              setAdded([...added, { code: a.iata, name: placeName(a) }]);
              setPlaces([...w.destinations, a.iata]);
            }}
          />
          {gone && !w.destinations.includes(gone) && (
            <button type="button" className="textlink" onClick={() => setPlaces([...w.destinations, gone])}>
              put {nameOf(gone)} back
            </button>
          )}
          {!old && <CopyPlaces trips={others} chosen={w.destinations} nameOf={nameOf} onCopy={codes => setPlaces([...w.destinations, ...codes])} />}
        </div>
      </div>
      {w.destinations.length > 0 && (
        <Field label="booked">
          <select value={w.booked ?? ""} onChange={e => setW({ ...w, booked: e.target.value || null })}>
            <option value="">not yet</option>
            {w.destinations.map(code => (
              <option key={code} value={code}>
                {nameOf(code)}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="tdates">
        <Field label="leave">
          <DateInput value={w.depart} onChange={e => e.target.value && setDates(e.target.value, w.return_on)} />
        </Field>
        <Field label="come home">
          <DateInput value={w.return_on} onChange={e => e.target.value && setDates(w.depart, e.target.value)} />
        </Field>
        {!w.booked && (
          <>
            <Field label="flexible">
              <select value={w.flex_days} onChange={e => setW({ ...w, flex_days: Number(e.target.value) })}>
                <option value={0}>no, these dates</option>
                {[1, 2, 3, 4, 5, 6, 7].map(n => (
                  <option key={n} value={n}>
                    ± {plural(n, "day")}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="stops">
              <select value={w.max_stops} onChange={e => setW({ ...w, max_stops: Number(e.target.value) })}>
                <option value={0}>nonstop only</option>
                <option value={1}>up to 1</option>
                <option value={2}>up to 2</option>
              </select>
            </Field>
          </>
        )}
      </div>
      {ok && (
        <div className="field">
          <span className="ecost">
            tap a day to change it
            {[`${w.pto.length} pto`, ...left].map(said => (
              <b key={said}>{said}</b>
            ))}
          </span>
          <div className="tdays">
            {weekdaysOf(w, years).map(d => (
              <button
                key={d.date}
                type="button"
                className={d.use}
                title={d.holiday ?? undefined}
                aria-label={`${wmd(d.date)}${d.holiday ? `, ${d.holiday}` : ""}: ${d.use}`}
                onClick={() => turn(d.date, d.use)}
              >
                <span>
                  {wd(d.date)} {fmt(d.date, { day: "numeric" })}
                </span>
                <b>{d.use === "off" && d.holiday ? "holiday" : d.use}</b>
              </button>
            ))}
          </div>
        </div>
      )}
      {error && <p className="err">{error}</p>}
    </Modal>
  );
}

// "copy from a trip…": adds another trip's places that this one doesn't have
// yet. Only trips with something left to add are offered.
function CopyPlaces({
  trips,
  chosen,
  nameOf,
  onCopy,
}: {
  trips: TravelWindow[];
  chosen: string[];
  nameOf: (code: string) => string;
  onCopy: (codes: string[]) => void;
}) {
  const offers = trips
    .map(t => ({ t, codes: t.destinations.filter(c => !chosen.includes(c)) }))
    .filter(o => o.codes.length)
    .sort((a, b) => b.t.depart.localeCompare(a.t.depart));
  if (!offers.length) return null;
  return (
    <select
      className="dcopy"
      aria-label="copy places from another trip"
      value=""
      onChange={e => {
        const o = offers[Number(e.target.value)];
        if (o) onCopy(o.codes);
      }}
    >
      <option value="" disabled>
        copy from a trip…
      </option>
      {offers.map((o, i) => (
        <option key={o.t.depart} value={i}>
          {o.t.name}, {md(o.t.depart)}: {o.codes.map(nameOf).join(", ")}
        </option>
      ))}
    </select>
  );
}
