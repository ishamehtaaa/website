"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ConfirmButton } from "@/components/ConfirmButton";
import { submitOnModEnter, useSave } from "@/lib/hooks";
import { plural } from "@/lib/text";
import type { Destination, TravelWindow } from "@/server/flights";
import { addDays, daysBetween, md, wmd } from "../days";
import { marksFor, weekdaysOf, type DayUse } from "../timeoff";
import { PlacePicker } from "./PlacePicker";
import { placeName, shortName, type HaulOf } from "./hauls";

const DAY_USES: DayUse[] = ["pto", "wfh", "off"];

// One trip: name, dates, places, then the optional bits.
export function TripForm({
  initial,
  places,
  others,
  ptoNote,
  haulOf,
  isNew,
  onSave,
  onCancel,
  onDelete,
}: {
  initial: TravelWindow;
  places: Destination[];
  /** the other trips, to copy places from */
  others: TravelWindow[];
  ptoNote: (t: TravelWindow) => string;
  haulOf: HaulOf;
  isNew?: boolean;
  onSave: (t: TravelWindow, added: Destination[]) => Promise<void>;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [w, setTrip] = useState(initial);
  // the trip as of its last good dates, for carrying the day marks over
  const [marked, setMarked] = useState(initial);
  // any change clears the last complaint
  const setW = (t: TravelWindow) => {
    setTrip(t);
    setError("");
  };
  // places picked here that aren't yours yet: they're added on save
  const [added, setAdded] = useState<Destination[]>([]);
  const { busy, error, setError, save } = useSave();
  const name = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(w) !== JSON.stringify(initial);

  useEffect(() => {
    if (isNew) name.current?.focus({ preventScroll: true });
  }, [isNew]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const all = [...places, ...added];
  const byCode = new Map(all.map(p => [p.code, p]));
  const nights = daysBetween(w.depart, w.return_on);
  const ok = nights >= 1 && nights <= 60;

  function setDates(depart: string, return_on: string) {
    // keeping the trip's length when the leaving day moves is what you'd want
    // nearly every time; the coming-home day can still be changed after
    if (depart !== w.depart && ok) return_on = addDays(depart, nights);
    // measured from the trip as last valid, so passing through a bad date
    // on the way to a good one doesn't lose what you'd marked
    const length = daysBetween(depart, return_on);
    if (length < 1 || length > 60) return setW({ ...w, depart, return_on });
    const next = { ...w, depart, return_on, ...marksFor(depart, return_on, marked) };
    setMarked(next);
    setW(next);
  }

  function mark(d: string, use: DayUse) {
    const without = (list: string[]) => list.filter(x => x !== d);
    const next = {
      ...w,
      pto: use === "pto" ? [...without(w.pto), d].sort() : without(w.pto),
      wfh: use === "wfh" ? [...without(w.wfh), d].sort() : without(w.wfh),
    };
    setMarked(next);
    setW(next);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!w.name.trim()) return setError("give the trip a name");
    if (!ok) return setError("a trip is 1 to 60 nights");
    if (!w.destinations.length) return setError("add at least one place");
    save("couldn't save", () => onSave({ ...w, name: w.name.trim() }, added));
  }

  // picking a place that's already on the trip takes it off
  const has = (code: string) => w.destinations.includes(code);
  const toggle = (code: string) =>
    setW({ ...w, destinations: has(code) ? w.destinations.filter(c => c !== code) : [...w.destinations, code] });

  const weekdays = ok ? weekdaysOf(w) : [];

  return (
    <form className="tripform column" onSubmit={submit} onKeyDown={submitOnModEnter}>
      <label className="frow full">
        <span className="label">name</span>
        <input
          ref={name}
          value={w.name}
          placeholder="e.g. spring long weekend"
          onChange={e => setW({ ...w, name: e.target.value })}
        />
      </label>

      <label className="frow">
        <span className="label">leave</span>
        <input type="date" value={w.depart} onChange={e => e.target.value && setDates(e.target.value, w.return_on)} />
      </label>
      <label className="frow">
        <span className="label">come home</span>
        <input type="date" value={w.return_on} onChange={e => e.target.value && setDates(w.depart, e.target.value)} />
        <span className="hint">{ok ? plural(nights, "night") : "a trip is 1 to 60 nights"}</span>
      </label>

      <div className="frow full">
        <span className="label">where to</span>
        <div className="chips">
          {w.destinations.map(code => (
            <span key={code} className="chip place">
              {shortName(byCode.get(code)?.name ?? code)}
              <button
                type="button"
                aria-label={`remove ${byCode.get(code)?.name ?? code}`}
                onClick={() => toggle(code)}
              >
                ×
              </button>
            </span>
          ))}
          <PlacePicker
            places={all}
            chosen={w.destinations}
            haulOf={haulOf}
            many
            onPick={toggle}
            onNew={a => {
              setAdded([...added, { code: a.iata, name: placeName(a) }]);
              setW({ ...w, destinations: [...w.destinations, a.iata] });
            }}
          />
          <CopyPlaces
            trips={others}
            chosen={w.destinations}
            nameOf={code => byCode.get(code)?.name ?? code}
            onCopy={codes => setW({ ...w, destinations: [...w.destinations, ...codes] })}
          />
        </div>
      </div>

      <label className="frow">
        <span className="label">dates are</span>
        <select value={w.flex_days} onChange={e => setW({ ...w, flex_days: Number(e.target.value) })}>
          <option value={0}>exact</option>
          {[1, 2, 3, 4, 5, 6, 7].map(n => (
            <option key={n} value={n}>
              flexible by {plural(n, "day")}
            </option>
          ))}
        </select>
        {w.flex_days > 0 && ok && (
          <span className="hint">
            also checks leaving {md(addDays(w.depart, -w.flex_days))} to{" "}
            {md(addDays(w.depart, w.flex_days))}
          </span>
        )}
      </label>
      <label className="frow">
        <span className="label">stops</span>
        <select value={w.max_stops} onChange={e => setW({ ...w, max_stops: Number(e.target.value) })}>
          <option value={0}>nonstop only</option>
          <option value={1}>up to 1 stop</option>
          <option value={2}>up to 2 stops</option>
        </select>
      </label>

      {ok && (
        <div className="full frow">
          <span className="label">work days</span>
          {weekdays.length > 0 && (
            <ul className="workdays lines">
              {weekdays.map(d => (
                <li key={d.date}>
                  <span className="wday">
                    {wmd(d.date)}
                    {d.holiday && <i>{d.holiday}</i>}
                  </span>
                  <span className="switch" role="group" aria-label={wmd(d.date)}>
                    {DAY_USES.map(use => (
                      <button
                        key={use}
                        type="button"
                        aria-pressed={d.use === use}
                        onClick={() => mark(d.date, use)}
                      >
                        {use}
                      </button>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <span className="hint">{weekdays.length ? ptoNote(w) : "all weekend, so no pto needed"}</span>
        </div>
      )}

      {error && <p className="full err">{error}</p>}

      <div className="full form-actions stick">
        <button type="submit" className={`btn primary ${isNew ? "towel" : "plank"}`} disabled={busy}>
          {busy ? "saving…" : isNew ? "add trip" : "save"}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          cancel
        </button>
        {onDelete && <ConfirmButton disabled={busy} onConfirm={onDelete} />}
      </div>
    </form>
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
        <option key={i} value={i}>
          {o.t.name || "untitled trip"}: {o.codes.map(nameOf).join(", ")}
        </option>
      ))}
    </select>
  );
}
