"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmButton } from "@/components/ConfirmButton";
import { attempt } from "@/components/Flash";
import { Field, Modal } from "@/components/Modal";
import { errorMessage } from "@/lib/api";
import { plural } from "@/lib/text";
import { useUnsaved } from "@/lib/unsaved";
import type { Destination, SettingsPayload, TravelWindow } from "@/server/flights";
import { addDays, daysBetween, fmt, isoOf, wd, wmd } from "./days";
import { addTrip, changeTrip, loadTripSettings, removeTrip } from "./saveTrips";
import { placeName, shortName } from "./settings/hauls";
import { PlacePicker } from "./settings/PlacePicker";
import { marksFor, weekdaysOf, type DayUse } from "./timeoff";

// "edit" on a trip, and "+ trip" in the top bar: the same small panel, over
// the page. An open trip's places change in its own row (TripPlaces.tsx), so
// only a new one asks for them here. Stops are in settings.
type Draft = Pick<TravelWindow, "name" | "depart" | "return_on" | "flex_days" | "pto" | "wfh">;

const NEXT_USE: Record<DayUse, DayUse> = { pto: "wfh", wfh: "off", off: "pto" };

export function EditTrip({ trip }: { trip: Draft }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="textlink tedit" onClick={() => setOpen(true)}>
        edit
      </button>
      {open && <TripPanel initial={trip} onClose={() => setOpen(false)} />}
    </>
  );
}

export function NewTrip({ lastReturn }: { lastReturn?: string }) {
  const [mine, setMine] = useState<SettingsPayload | null>(null);
  // two weeks after the last one comes home, or a couple of months from now
  const depart = lastReturn ? addDays(lastReturn, 14) : addDays(isoOf(Date.now()), 60);
  const return_on = addDays(depart, 5);
  return (
    <>
      <button
        type="button"
        className="btn primary towel"
        onClick={() => attempt("couldn't open that", async () => setMine(await loadTripSettings()))}
      >
        + trip
      </button>
      {mine && (
        <TripPanel
          initial={{ name: "", depart, return_on, flex_days: 2, ...marksFor(depart, return_on) }}
          mine={mine}
          onClose={() => setMine(null)}
        />
      )}
    </>
  );
}

function TripPanel({ initial, mine, onClose }: { initial: Draft; mine?: SettingsPayload; onClose: () => void }) {
  const router = useRouter();
  const [w, setW] = useState(initial);
  // the trip as of its last good dates, for carrying the day marks over
  const [marked, setMarked] = useState(initial);
  const [codes, setCodes] = useState<string[]>([]);
  const [added, setAdded] = useState<Destination[]>([]);
  const [error, setError] = useState("");
  useUnsaved(codes.length > 0 || JSON.stringify(w) !== JSON.stringify(initial));

  const nights = daysBetween(w.depart, w.return_on);
  const ok = nights >= 1 && nights <= 60;
  const places = [...(mine?.settings.destinations.curated ?? []), ...added];

  function setDates(depart: string, return_on: string) {
    // moving the day it leaves moves the whole trip
    if (depart !== w.depart && ok) return_on = addDays(depart, nights);
    const length = daysBetween(depart, return_on);
    if (length < 1 || length > 60) return setW({ ...w, depart, return_on });
    const next = { ...w, depart, return_on, ...marksFor(depart, return_on, marked) };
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

  // saved: show the page as it is now, with this trip open (OpenOnHash.tsx)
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
    const name = w.name.trim();
    if (!name) return setError("give the trip a name");
    if (!ok) return setError("a trip is 1 to 60 nights");
    if (mine && !codes.length) return setError("pick at least one place");
    const next = { ...w, name };
    return send(
      () =>
        mine
          ? addTrip({ ...next, destinations: codes, max_stops: 1 }, added.filter(p => codes.includes(p.code)))
          : changeTrip(initial.depart, old => ({ ...old, ...next })),
      `#w-${w.depart}`,
    );
  }

  return (
    <Modal
      title={mine ? "new trip" : "edit trip"}
      okLabel={mine ? "add" : "save"}
      look={mine ? "primary towel" : "primary plank"}
      start={!mine && <ConfirmButton onConfirm={() => send(() => removeTrip(initial.depart), "")} />}
      onSubmit={submit}
      onCancel={onClose}
    >
      <Field label="name">
        <input value={w.name} placeholder="spring long weekend" onChange={e => setW({ ...w, name: e.target.value })} />
      </Field>
      {mine && (
        <div className="field">
          <span>where</span>
          <div className="chips">
            {codes.length > 0 && codes.map(c => shortName(places.find(p => p.code === c)?.name ?? c)).join(", ")}
            <PlacePicker
              label={codes.length ? "change" : "+ place"}
              many
              places={places}
              chosen={codes}
              haulOf={p => p.haul ?? mine.hauls[p.code] ?? "medium"}
              onPick={code => setCodes(codes.includes(code) ? codes.filter(c => c !== code) : [...codes, code])}
              onNew={a => {
                setAdded([...added, { code: a.iata, name: placeName(a) }]);
                setCodes([...codes, a.iata]);
              }}
            />
          </div>
        </div>
      )}
      <div className="tdates">
        <Field label="leave">
          <input type="date" value={w.depart} onChange={e => e.target.value && setDates(e.target.value, w.return_on)} />
        </Field>
        <Field label="come home">
          <input type="date" value={w.return_on} onChange={e => e.target.value && setDates(w.depart, e.target.value)} />
        </Field>
      </div>
      <Field label="flexible">
        <select value={w.flex_days} onChange={e => setW({ ...w, flex_days: Number(e.target.value) })}>
          <option value={0}>no, these dates</option>
          {[1, 2, 3, 4, 5, 6, 7].map(n => (
            <option key={n} value={n}>
              {plural(n, "day")} either way
            </option>
          ))}
        </select>
      </Field>
      {ok && (
        <div className="field">
          <span>tap a day to change it, {w.pto.length} pto</span>
          <div className="tdays">
            {weekdaysOf(w).map(d => (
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
