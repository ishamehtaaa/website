"use client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { flash } from "@/components/Flash";
import { TopBar } from "@/components/TopBar";
import { api, errorMessage } from "@/lib/api";
import { submitOnModEnter } from "@/lib/hooks";
import { plural } from "@/lib/text";
import type { Airport, Destination, FlightSettings, Haul, SettingsPayload, StaySettings, TravelWindow } from "@/server/flights";
import { addDays, daysBetween, fmt, isoOf, md } from "../days";
import { marksFor, ptoIn, weekdaysOf, type DayUse, type PtoYear } from "../timeoff";
import { PlacePicker, placeName } from "./PlacePicker";

// Flights settings, in the shape of the bookshelf: a plain list of trips, each
// opening in place to a small form with its own save. Places are chips. The
// booking windows work fine as they are, so they're folded away at the bottom.
// Every save goes straight to the scanner (which starts a fresh scan).

const DAY_USES: DayUse[] = ["pto", "wfh", "off"];
const HAULS: Haul[] = ["short", "medium", "long"];

const wmd = (iso: string) => fmt(iso, { weekday: "short", month: "short", day: "numeric" }); // Sat, Mar 14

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
  const s = saved.settings;
  const places = s.destinations.curated;
  const nameOf = (code: string) => places.find(p => p.code === code)?.name ?? code;

  // Save a whole new settings object: null if the scanner took it, else why not.
  async function commit(next: FlightSettings, done = "saved · scanning soon"): Promise<string | null> {
    try {
      setSaved(await api<SettingsPayload>("/api/flights/settings", { method: "PUT", body: next }));
      flash(done);
      return null;
    } catch (e) {
      return errorMessage(e, "couldn't save");
    }
  }

  // A trip form's save: its new places join your places too.
  async function saveTrip(index: number | null, trip: TravelWindow, added: Destination[]) {
    const known = new Set(places.map(p => p.code));
    const curated = [...places, ...added.filter(p => !known.has(p.code) && trip.destinations.includes(p.code))];
    const travel_windows =
      index === null ? [...s.travel_windows, trip] : s.travel_windows.map((w, i) => (i === index ? trip : w));
    const err = await commit({ ...s, destinations: { curated }, travel_windows }, index === null ? "trip added · scanning soon" : undefined);
    if (!err) setPanel(null);
    return err;
  }

  async function savePto(years: PtoYear[]): Promise<string | null> {
    try {
      setPto(await api<PtoYear[]>("/api/flights/pto", { method: "PUT", body: { years } }));
      flash("saved");
      return null;
    } catch (e) {
      return errorMessage(e, "couldn't save");
    }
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

  async function removeTrip(index: number) {
    const err = await commit({ ...s, travel_windows: s.travel_windows.filter((_, i) => i !== index) }, "trip removed");
    if (err) flash(err);
    else setPanel(null);
  }

  function startAdd() {
    setPanel({ kind: "new", key: Date.now() });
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
        <button type="button" className="btn primary add" onClick={startAdd}>
          + trip
        </button>
      </TopBar>

      <main className="settings form">
        <Pto trips={s.travel_windows} years={pto} today={today} onSave={savePto} />

        <section>
          <h2 className="shead">trips</h2>
          {panel?.kind === "new" && (
            <div className="addslot">
              <TripForm
                key={panel.key}
                initial={blank}
                places={places}
                others={s.travel_windows}
                ptoNote={t => ptoNote(t, s.travel_windows)}
                hauls={saved.hauls}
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
                    onClick={() => setPanel(open ? null : { kind: "trip", index: i })}
                  >
                    <span className="r-title">{w.name || "untitled trip"}</span>
                    <span className="r-meta">
                      {wmd(w.depart)} → {wmd(w.return_on)} · {plural(nights, "night")}
                      {w.flex_days > 0 && ` · ±${plural(w.flex_days, "day")}`} · {w.pto.length} pto
                    </span>
                    <span className="r-excerpt">{w.destinations.map(nameOf).join(", ") || "no places yet"}</span>
                  </button>
                  {open && (
                    <TripForm
                      initial={w}
                      places={places}
                      others={s.travel_windows.filter((_, j) => j !== i)}
                      ptoNote={t => ptoNote(t, s.travel_windows.filter((_, j) => j !== i))}
                      hauls={saved.hauls}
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

        <Places settings={s} hauls={saved.hauls} commit={commit} />

        {s.stays && (
          <Stays settings={s} stays={s.stays} used={saved.stays_used ?? 0} hasKey={saved.stays_key ?? false} commit={commit} />
        )}

        <Rules settings={s} hauls={saved.hauls} currency={saved.currency} commit={commit} />

        <p className="hint">
          flying from {saved.origin} · prices in {saved.currency}
        </p>
      </main>

      {!panel && (
        <button type="button" className="btn primary addbar" onClick={startAdd}>
          + trip
        </button>
      )}
    </>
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

const ptoLeft = (n: number) => (n < 0 ? `${-n} over` : `${n} left`);

// ---- pto: a line per year, what trips take and what's left ----
function Pto({
  trips,
  years,
  today,
  onSave,
}: {
  trips: TravelWindow[];
  years: PtoYear[];
  today: string;
  onSave: (years: PtoYear[]) => Promise<string | null>;
}) {
  const thisYear = Number(today.slice(0, 4));
  // from this year on: every year with a pto day on a trip, or one I've
  // filled in (just this year when there's neither)
  const known = [...trips.flatMap(t => t.pto.map(d => Number(d.slice(0, 4)))), ...years.map(y => y.year)].filter(y => y >= thisYear);
  const shown = known.length ? [...new Set(known)].sort((a, b) => a - b) : [thisYear];
  const rowFor = (list: PtoYear[], year: number) => list.find(y => y.year === year) ?? { year, allowance: null, other: 0 };
  const section = useSection(years, draft => onSave(shown.map(y => rowFor(draft, y))));
  const set = (row: PtoYear) => section.setDraft([...section.draft.filter(y => y.year !== row.year), row].sort((a, b) => a.year - b.year));

  return (
    <section className="ptoyears">
      <h2 className="shead">pto</h2>
      {shown.map(year => {
        const row = rowFor(section.draft, year);
        const used = ptoIn(trips, year);
        const left = row.allowance === null ? null : row.allowance - row.other - used;
        return (
          <div key={year} className="ptoyear">
            <b className="py">{year}</b>
            <span className="rline">
              <Num value={row.allowance} step={0.5} label={`pto days in ${year}`} onChange={allowance => set({ ...row, allowance })} />
              days a year
            </span>
            <span className="rline">{used} on trips</span>
            <span className="rline">
              <Num value={row.other} step={0.5} label={`pto used on other things in ${year}`} onChange={v => set({ ...row, other: v ?? 0 })} />
              on other things
            </span>
            <span className={left !== null && left < 0 ? "pleft over" : "pleft"}>{left === null ? "" : ptoLeft(left)}</span>
          </div>
        );
      })}
      <SectionSave section={section} label="save pto" />
    </section>
  );
}

// ---- one trip: name, dates, places, then the optional bits ----
function TripForm({
  initial,
  places,
  others,
  ptoNote,
  hauls,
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
  hauls: Record<string, Haul>;
  isNew?: boolean;
  onSave: (t: TravelWindow, added: Destination[]) => Promise<string | null>;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [w, setTrip] = useState(initial);
  // the trip as of its last good dates, for carrying the day marks over
  const [marked, setMarked] = useState(initial);
  // any change clears the last complaint
  const setW = (t: TravelWindow) => {
    setTrip(t);
    setError(null);
  };
  // places picked here that aren't yours yet: they're added on save
  const [added, setAdded] = useState<Destination[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!w.name.trim()) return setError("give the trip a name");
    if (!ok) return setError("a trip is 1 to 60 nights");
    if (!w.destinations.length) return setError("add at least one place");
    setBusy(true);
    setError(null);
    const err = await onSave({ ...w, name: w.name.trim() }, added);
    setBusy(false);
    if (err) setError(err);
  }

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
              {byCode.get(code)?.name ?? code}
              <button
                type="button"
                aria-label={`remove ${byCode.get(code)?.name ?? code}`}
                onClick={() => setW({ ...w, destinations: w.destinations.filter(c => c !== code) })}
              >
                ×
              </button>
            </span>
          ))}
          <PlacePicker
            places={all}
            chosen={w.destinations}
            haulOf={p => p.haul ?? hauls[p.code] ?? null}
            onPick={code => setW({ ...w, destinations: [...w.destinations, code] })}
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
            <ul className="workdays">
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
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? "saving…" : isNew ? "add trip" : "save"}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          cancel
        </button>
        {onDelete && (
          <button
            type="button"
            className={armed ? "btn armed del" : "btn del"}
            disabled={busy}
            onClick={() => (armed ? onDelete() : setArmed(true))}
          >
            {armed ? "delete?" : "delete"}
          </button>
        )}
      </div>
    </form>
  );
}

// ---- places: every place you watch, as chips ----
// Trips add their places here on their own. These are also checked on any
// dates, for "other fares".
function Places({
  settings: s,
  hauls,
  commit,
}: {
  settings: FlightSettings;
  hauls: Record<string, Haul>;
  commit: (next: FlightSettings, done?: string) => Promise<string | null>;
}) {
  const [armed, setArmed] = useState<string | null>(null);
  const places = s.destinations.curated;
  const tripsWith = (code: string) => s.travel_windows.filter(w => w.destinations.includes(code));

  async function remove(code: string) {
    const using = tripsWith(code);
    const only = using.find(w => w.destinations.length === 1);
    if (only) return flash(`it's the only place on “${only.name}”: change the trip first`);
    if (using.length && armed !== code) return setArmed(code);
    setArmed(null);
    const err = await commit(
      {
        ...s,
        destinations: { curated: places.filter(p => p.code !== code) },
        travel_windows: s.travel_windows.map(w => ({ ...w, destinations: w.destinations.filter(c => c !== code) })),
      },
      "removed",
    );
    if (err) flash(err);
  }

  async function add(a: Airport) {
    const err = await commit({ ...s, destinations: { curated: [...places, { code: a.iata, name: placeName(a) }] } }, "added · scanning soon");
    if (err) flash(err);
  }

  // the scanner's hauls already include your own picks; a place it hasn't
  // seen yet counts as medium, as it does there
  const haulOf = (p: Destination): Haul => p.haul ?? hauls[p.code] ?? "medium";

  return (
    <section>
      <h2 className="shead">places</h2>
      <p className="note column">
        watched on any dates, as well as on your trips. a good fare to one shows under other fares. tap a place to move
        it between short, medium and long: that decides when to book.
        </p>
      <div className="hauls">
        {HAULS.map(h => {
          const here = places.filter(p => haulOf(p) === h);
          return (
            <div key={h} className="haulrow">
              <span className="hl">{h}</span>
              <div className="chips">
                {here.map(p => {
                  const n = tripsWith(p.code).length;
                  const isArmed = armed === p.code;
                  return (
                    <span key={p.code} className={isArmed ? "chip place armed" : "chip place"}>
                      {isArmed ? (
                        `remove from ${plural(n, "trip")} too?`
                      ) : (
                        <HaulPicker
                          place={p}
                          haul={h}
                          trips={n}
                          onPick={haul =>
                            commit(
                              { ...s, destinations: { curated: places.map(x => (x.code === p.code ? { ...x, haul } : x)) } },
                              haul ? `${p.name} is ${haul} haul now` : `${p.name} goes by distance now`,
                            )
                          }
                        />
                      )}
                      <button type="button" aria-label={`remove ${p.name}`} onClick={() => remove(p.code)}>
                        {isArmed ? "✓" : "×"}
                      </button>
                    </span>
                  );
                })}
                {!here.length && <span className="hint">none</span>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="chips">
        <PlacePicker
          places={[]}
          known={places.map(p => p.code)}
          chosen={[]}
          haulOf={() => null}
          onPick={() => {}}
          onNew={add}
        />
      </div>
    </section>
  );
}

// A place chip's name: tap it for short / medium / long. A popover, so a
// bottom sheet on phones and pinned under the chip on desktop, like "+ add".
// Picking saves straight away.
function HaulPicker({
  place: p,
  haul,
  trips,
  onPick,
}: {
  place: Destination;
  haul: Haul;
  trips: number;
  onPick: (h: Haul | null) => Promise<string | null>;
}) {
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const anchor = `--haul${id.replace(/[^\w-]/g, "")}`;

  async function pick(h: Haul | null) {
    // already so: nothing to save (tapping the highlighted one just closes)
    if (h === (p.haul ?? null) || (h === haul && !p.haul)) return pop.current?.hidePopover();
    setBusy(true);
    setError(null);
    const err = await onPick(h);
    setBusy(false);
    if (err) setError(err);
    else pop.current?.hidePopover();
  }

  return (
    <>
      <button
        type="button"
        className="dname"
        popoverTarget={id}
        aria-label={`${p.name}: ${haul} haul${p.haul ? "" : " by distance"}. change`}
        title={`${p.code} · ${haul} haul${p.haul ? " (your pick)" : " by distance"} · tap to change`}
        style={{ anchorName: anchor } as React.CSSProperties}
      >
        {p.name}
      </button>
      <div
        id={id}
        ref={pop}
        popover="auto"
        className="pop haulpop"
        style={{ "--a": anchor } as React.CSSProperties}
        onToggle={e => e.newState === "closed" && setError(null)}
      >
        <p className="hp-head">
          <b>{p.name}</b> <i>{p.code}</i>
          {trips > 0 && <span> · on {plural(trips, "trip")}</span>}
        </p>
        <div className="switch" role="group" aria-label={`${p.name} is a`}>
          {HAULS.map(h => (
            <button
              key={h}
              type="button"
              aria-pressed={h === haul}
              disabled={busy}
              onClick={() => pick(h)}
            >
              {h}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="chip"
          aria-pressed={!p.haul}
          disabled={busy}
          onClick={() => pick(null)}
        >
          {p.haul ? "go back to by distance" : `${haul}, by distance from home`}
        </button>
        {busy && <p className="hint">saving…</p>}
        {error && <p className="err">{error}</p>}
      </div>
    </>
  );
}

// ---- when to book: per haul, how far ahead (what counts as a deal is
// Google's call, so there's nothing to set) ----
function Rules({
  settings: s,
  hauls,
  currency,
  commit,
}: {
  settings: FlightSettings;
  hauls: Record<string, Haul>;
  currency: string;
  commit: (next: FlightSettings, done?: string) => Promise<string | null>;
}) {
  // only the numbers: trips and places save on their own
  const section = useSection(s.dashboard, r => commit({ ...s, dashboard: r }));
  const { draft: r, setDraft: setR } = section;

  // a few of your places per haul, so the rows read as "Mexico City, Cancún…" not "medium"
  const examples = (h: Haul) => {
    const mine = s.destinations.curated.filter(p => (p.haul ?? hauls[p.code]) === h).map(p => p.name);
    return mine.length ? mine.slice(0, 3).join(", ") + (mine.length > 3 ? ` +${mine.length - 3}` : "") : "none of your places";
  };
  const setD = (d: Partial<FlightSettings["dashboard"]>) => setR({ ...r, ...d });

  return (
    <details className="fold rules">
      <summary className="shead">
        when to book
        <span>a deal is 20% under what Google says it usually costs</span>
      </summary>

      <div className="rtable">
        {HAULS.map(h => {
          const range = r.sweet_spot[h] ?? { min: 0, max: 0 };
          const setRange = (k: "min" | "max", v: number | null) =>
            setD({ sweet_spot: { ...r.sweet_spot, [h]: { ...range, [k]: v ?? 0 } } });
          return (
            <div key={h} className="rrow">
              <span className="rl">
                {h} flights
                <i>{examples(h)}</i>
              </span>
              <span className="rline">
                book
                <Num value={range.max} label={`${h} book from`} onChange={v => setRange("max", v)} />
                to
                <Num value={range.min} label={`${h} book until`} onChange={v => setRange("min", v)} />
                days before
              </span>
            </div>
          );
        })}
      </div>

      <details className="fold">
        <summary>fine-tuning</summary>
        <div className="rtable">
          <span className="rline">
            warn when the last scan is over
            <Num value={r.stale_after_hours} label="hours" onChange={v => setD({ stale_after_hours: v ?? 12 })} />
            hours old
          </span>
          <span className="rline">
            ignore price moves under
            <Num value={r.min_change} label="smallest move" onChange={v => setD({ min_change: v ?? 0 })} />
            {currency}
          </span>
        </div>
      </details>

      <SectionSave section={section} label="save" />
    </details>
  );
}

// ---- stays: hotels and rentals, rationed to SerpApi's monthly searches ----
function Stays({
  settings: s,
  stays,
  used,
  hasKey,
  commit,
}: {
  settings: FlightSettings;
  stays: StaySettings;
  used: number;
  hasKey: boolean;
  commit: (next: FlightSettings, done?: string) => Promise<string | null>;
}) {
  const section = useSection(stays, r => commit({ ...s, stays: r }));
  const r = section.draft;
  const set = (x: Partial<StaySettings>) => section.setDraft({ ...r, ...x });

  return (
    <details className="fold rules">
      <summary className="shead">
        stays
        <span>
          {!stays.enabled
            ? "off"
            : !hasKey
              ? "add SERPAPI_KEY to the scanner's .env to turn these on"
              : `hotels and rentals for ${plural(stays.guests, "guest")} · ${used} of ${stays.monthly_searches} searches this month`}
        </span>
      </summary>

      <div className="rtable">
        <label className="check">
          <input type="checkbox" checked={r.enabled} onChange={e => set({ enabled: e.target.checked })} />
          look up hotels and rentals for each trip&rsquo;s places
        </label>
        <span className="rline">
          for
          <Num value={r.guests} label="guests" onChange={v => set({ guests: Math.min(Math.max(v ?? 2, 1), 6) })} />
          {r.guests === 1 ? "guest" : "guests"}
        </span>
        <span className="rline">
          check again every
          <Num value={r.refresh_days} label="days between checks" onChange={v => set({ refresh_days: Math.max(v ?? 3, 1) })} />
          days
        </span>
        <span className="rline">
          use at most
          <Num value={r.monthly_searches} step={10} label="searches a month" onChange={v => set({ monthly_searches: v ?? 0 })} />
          searches a month, deals elsewhere included (the free plan has 250)
        </span>
      </div>

      <SectionSave section={section} label="save stays" />
    </details>
  );
}

// A folded section's own copy of its settings, saved together or put back.
// `saved` is what the scanner has now.
function useSection<T>(saved: T, save: (draft: T) => Promise<string | null>) {
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return {
    draft,
    setDraft,
    busy,
    error,
    dirty: JSON.stringify(draft) !== JSON.stringify(saved),
    async save() {
      setBusy(true);
      setError(null);
      const err = await save(draft);
      setBusy(false);
      if (err) setError(err);
    },
    cancel() {
      setDraft(saved);
      setError(null);
    },
  };
}

// The section's complaint, and save / cancel once something's changed.
function SectionSave({ section, label }: { section: Omit<ReturnType<typeof useSection>, "draft" | "setDraft">; label: string }) {
  return (
    <>
      {section.error && <p className="err">{section.error}</p>}
      {section.dirty && (
        <div className="form-actions">
          <button type="button" className="btn primary" disabled={section.busy} onClick={section.save}>
            {section.busy ? "saving…" : label}
          </button>
          <button type="button" className="btn" disabled={section.busy} onClick={section.cancel}>
            cancel
          </button>
        </div>
      )}
    </>
  );
}

function Num({
  value,
  onChange,
  label,
  step = 1,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label: string;
  step?: number;
}) {
  return (
    <input
      className="num"
      type="number"
      inputMode="numeric"
      min={0}
      step={step}
      aria-label={label}
      value={value ?? ""}
      onChange={e => onChange(e.target.value === "" ? null : Number(e.target.value))}
    />
  );
}
