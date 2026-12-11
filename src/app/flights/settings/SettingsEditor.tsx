"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type {
  Airport,
  Destination,
  FlightSettings,
  Haul,
  Level,
  SettingsPayload,
  TravelWindow,
} from "@/server/flights";

const HAULS: Haul[] = ["short", "medium", "long"];
const LEVELS: [Level, string][] = [
  ["book", "book"],
  ["soon", "decide soon"],
  ["watch", "watch"],
  ["closed", "not on sale"],
  ["none", "no prices"],
];

// ---- dates (calendar days, UTC) ----
const DAY = 86_400_000;
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const isoOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => isoOf(ms(iso) + n * DAY);
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en", { timeZone: "UTC", ...o }).format(ms(iso));
const md = (iso: string) => fmt(iso, { weekday: "short", month: "short", day: "numeric" });
const weeks = (d: number) => (d >= 60 ? `${Math.round(d / 30)} mo` : `${Math.round(d / 7)} wk`);

export function SettingsEditor({ initial }: { initial: SettingsPayload }) {
  const [saved, setSaved] = useState(initial);
  const [s, setS] = useState<FlightSettings>(initial.settings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const dirty = useMemo(() => JSON.stringify(s) !== JSON.stringify(saved.settings), [s, saved]);
  const [names, setNames] = useState<Record<string, string | null>>(initial.airports);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const next = await api<SettingsPayload>("/api/flights/settings", { method: "PUT", body: s });
      setSaved(next);
      setS(next.settings);
      setNames((n) => ({ ...n, ...next.airports }));
      setFlash("saved · scanning soon");
      setTimeout(() => setFlash(null), 4000);
    } catch (e) {
      setError(errorMessage(e, "couldn't save"));
    } finally {
      setBusy(false);
    }
  }

  const places = s.destinations.curated;
  const setPlaces = (curated: Destination[]) => setS({ ...s, destinations: { curated } });
  const setTrips = (travel_windows: TravelWindow[]) => setS({ ...s, travel_windows });
  // a few of your places per haul, so the limits read as "Mexico, Hawaii…" not "medium"
  const byHaul = Object.fromEntries(
    HAULS.map((h) => {
      const mine = places.filter((p) => (p.haul ?? saved.hauls[p.code]) === h).map((p) => p.name);
      return [h, mine.length ? mine.slice(0, 3).join(", ") + (mine.length > 3 ? ` +${mine.length - 3}` : "") : ""];
    }),
  ) as Record<Haul, string>;
  const usage = (code: string) => s.travel_windows.filter((w) => w.destinations.includes(code)).length;

  function removePlace(code: string) {
    setS({
      ...s,
      destinations: { curated: places.filter((p) => p.code !== code) },
      travel_windows: s.travel_windows.map((w) => ({ ...w, destinations: w.destinations.filter((c) => c !== code) })),
    });
  }

  const [fresh, setFresh] = useState<number | null>(null); // the trip just added opens
  function addTrip() {
    setFresh(s.travel_windows.length);
    const last = [...s.travel_windows].sort((a, b) => a.depart.localeCompare(b.depart)).at(-1);
    const depart = last ? addDays(last.return_on, 14) : addDays(isoOf(Date.now()), 60);
    setTrips([
      ...s.travel_windows,
      { name: "New trip", depart, return_on: addDays(depart, 5), destinations: [], max_stops: 1, flex_days: 3, pto: [], wfh: [] },
    ]);
  }

  const order = s.travel_windows
    .map((w, i) => [w, i] as const)
    .sort(([a], [b]) => a.depart.localeCompare(b.depart));

  return (
    <div className="settings">
      <section>
        <h2 className="shead">
          trips <span>{s.travel_windows.length}</span>
          <button type="button" className="btn add" onClick={addTrip}>
            + trip
          </button>
        </h2>
        <div className="trips">
          {order.map(([w, i]) => (
            <TripEditor
              key={i}
              trip={w}
              open={i === fresh}
              places={places}
              hauls={saved.hauls}
              onChange={(t) => setTrips(s.travel_windows.map((x, j) => (j === i ? t : x)))}
              onRemove={() => {
                setFresh(null);
                setTrips(s.travel_windows.filter((_, j) => j !== i));
              }}
              onAddPlace={(a) => {
                setNames((n) => ({ ...n, [a.iata]: `${a.name}, ${a.country}` }));
                setS({
                  ...s,
                  destinations: { curated: [...places, { code: a.iata, name: a.city || a.name }] },
                  travel_windows: s.travel_windows.map((x, j) =>
                    j === i ? { ...x, destinations: [...x.destinations, a.iata] } : x,
                  ),
                });
              }}
            />
          ))}
        </div>
      </section>

      <section>
        <h2 className="shead">
          places <span>{places.length}</span>
        </h2>
        <AddPlace
          known={new Set(places.map((p) => p.code))}
          onAdd={(a) => {
            setNames((n) => ({ ...n, [a.iata]: `${a.name}, ${a.country}` }));
            setPlaces([...places, { code: a.iata, name: a.city || a.name }]);
          }}
        />
        <div className="places">
          {places.map((p, i) => (
            <div key={p.code} className="place">
              <span className="code" title={names[p.code] ?? undefined}>
                {p.code}
              </span>
              <input
                className="pname"
                value={p.name}
                aria-label={`${p.code} name`}
                onChange={(e) => setPlaces(places.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
              />
              <select
                value={p.haul ?? ""}
                aria-label={`${p.code} haul`}
                onChange={(e) =>
                  setPlaces(places.map((x, j) => (j === i ? { ...x, haul: (e.target.value || null) as Haul | null } : x)))
                }
              >
                <option value="">{saved.hauls[p.code] ? `auto · ${saved.hauls[p.code]}` : "auto"}</option>
                {HAULS.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
              <span className="uses" title="trips using this place">
                {usage(p.code) || ""}
              </span>
              <button type="button" className="x" aria-label={`remove ${p.code}`} onClick={() => removePlace(p.code)}>
                ×
              </button>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="shead">what counts as a deal</h2>
        <div className="fields">
          {HAULS.map((h) => (
            <Num
              key={h}
              label={`${h} haul · under`}
              suffix={saved.currency}
              hint={byHaul[h]}
              value={s.thresholds.max_price[h] ?? null}
              step={10}
              onChange={(v) => {
                const max_price = { ...s.thresholds.max_price };
                if (v === null) delete max_price[h];
                else max_price[h] = v;
                setS({ ...s, thresholds: { ...s.thresholds, max_price } });
              }}
            />
          ))}
          <Num
            label="or under its usual price by"
            suffix="%"
            value={s.thresholds.below_median_pct}
            onChange={(v) => setS({ ...s, thresholds: { ...s.thresholds, below_median_pct: v ?? 25 } })}
          />
        </div>
      </section>

      <section>
        <h2 className="shead">best time to book</h2>
        <div className="fields col">
          {HAULS.map((h) => {
            const r = s.dashboard.sweet_spot[h] ?? { min: 0, max: 0 };
            const set = (k: "min" | "max", v: number | null) =>
              setS({ ...s, dashboard: { ...s.dashboard, sweet_spot: { ...s.dashboard.sweet_spot, [h]: { ...r, [k]: v ?? 0 } } } });
            return (
              <div key={h} className="range">
                <span className="rl">
                  {h}
                  {byHaul[h] && <i>{byHaul[h]}</i>}
                </span>
                <Num label="from" suffix="days before" value={r.max} onChange={(v) => set("max", v)} />
                <Num label="until" suffix="days before" value={r.min} onChange={(v) => set("min", v)} />
                <span className="rhint">{weeks(r.max)} → {weeks(r.min)} out</span>
              </div>
            );
          })}
        </div>
      </section>

      <details className="advanced">
        <summary>more settings</summary>
        <div className="fields">
          <Num
            label="usual price needs"
            suffix="days of history"
            value={s.thresholds.min_history_points}
            onChange={(v) => setS({ ...s, thresholds: { ...s.thresholds, min_history_points: v ?? 5 } })}
          />
          <Num label="stale after" suffix="h" value={s.dashboard.stale_after_hours} onChange={(v) => setS({ ...s, dashboard: { ...s.dashboard, stale_after_hours: v ?? 12 } })} />
          <Num label="ignore moves under" suffix={saved.currency} value={s.dashboard.min_change} onChange={(v) => setS({ ...s, dashboard: { ...s.dashboard, min_change: v ?? 0 } })} />
          <Num label="“low” after" suffix="prices" value={s.dashboard.lowest_after_scans} onChange={(v) => setS({ ...s, dashboard: { ...s.dashboard, lowest_after_scans: v ?? 3 } })} />
          <Num label="other fares shown" value={s.dashboard.other_shown} onChange={(v) => setS({ ...s, dashboard: { ...s.dashboard, other_shown: v ?? 0 } })} />
          <Num label="other fares max" value={s.dashboard.other_max} onChange={(v) => setS({ ...s, dashboard: { ...s.dashboard, other_max: v ?? 0 } })} />
          <Num label="calendar months" suffix="0 = auto" value={s.dashboard.calendar_months} onChange={(v) => setS({ ...s, dashboard: { ...s.dashboard, calendar_months: v ?? 0 } })} />
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={s.thresholds.abs_requires_history_ok}
            onChange={(e) => setS({ ...s, thresholds: { ...s.thresholds, abs_requires_history_ok: e.target.checked } })}
          />
          a price under the limit isn’t a deal if it’s above its usual price
        </label>
        <div className="toggles">
          <span className="tl">trip cards open on load</span>
          {LEVELS.map(([l, label]) => {
            const on = s.dashboard.open_levels.includes(l);
            return (
              <button
                key={l}
                type="button"
                className={`tog ${l}${on ? " on" : ""}`}
                aria-pressed={on}
                onClick={() =>
                  setS({
                    ...s,
                    dashboard: {
                      ...s.dashboard,
                      open_levels: on ? s.dashboard.open_levels.filter((x) => x !== l) : [...s.dashboard.open_levels, l],
                    },
                  })
                }
              >
                {label}
              </button>
            );
          })}
        </div>
      </details>

      <div className={`savebar${dirty || error || flash ? " show" : ""}`}>
        <span className={error ? "err" : "msg"}>{error ?? flash ?? (dirty ? "unsaved changes" : "")}</span>
        {dirty && (
          <>
            <button type="button" className="btn" disabled={busy} onClick={() => { setS(saved.settings); setError(null); }}>
              discard
            </button>
            <button type="button" className="btn primary" disabled={busy} onClick={save}>
              {busy ? "saving…" : "save"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function Num({
  label,
  value,
  onChange,
  suffix,
  hint,
  step = 1,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  suffix?: string;
  hint?: string;
  step?: number;
}) {
  return (
    <label className="num">
      <span className="nl">{label}</span>
      <span className="nbox">
        <input
          type="number"
          inputMode="decimal"
          step={step}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        />
        {suffix && <span className="sfx">{suffix}</span>}
      </span>
      {hint && <span className="nhint">{hint}</span>}
    </label>
  );
}

function TripEditor({
  trip: w,
  open,
  places,
  hauls,
  onChange,
  onRemove,
  onAddPlace,
}: {
  trip: TravelWindow;
  open: boolean;
  places: Destination[];
  hauls: Record<string, Haul>;
  onChange: (t: TravelWindow) => void;
  onRemove: () => void;
  onAddPlace: (a: Airport) => void;
}) {
  const nights = Math.round((ms(w.return_on) - ms(w.depart)) / DAY);
  const ok = nights >= 1 && nights <= 60;
  const flex = ok ? w.flex_days : 0;
  // the trip's days, plus its flex days either side (prices are also checked
  // for leaving that many days earlier or later, same number of nights)
  const days = ok ? Array.from({ length: nights + 1 + flex * 2 }, (_, i) => addDays(w.depart, i - flex)) : [];

  function setDates(depart: string, return_on: string) {
    const inside = (d: string) => d >= depart && d <= return_on;
    onChange({ ...w, depart, return_on, pto: w.pto.filter(inside), wfh: w.wfh.filter(inside) });
  }

  function cycle(d: string) {
    if (w.pto.includes(d)) onChange({ ...w, pto: w.pto.filter((x) => x !== d), wfh: [...w.wfh, d].sort() });
    else if (w.wfh.includes(d)) onChange({ ...w, wfh: w.wfh.filter((x) => x !== d) });
    else onChange({ ...w, pto: [...w.pto, d].sort() });
  }

  const setFlex = (n: number) => onChange({ ...w, flex_days: Math.min(Math.max(n, 0), 7) });
  const byCode = new Map(places.map((p) => [p.code, p]));
  const haulOf = (p: Destination) => p.haul ?? hauls[p.code] ?? null;

  return (
    <details className="tedit" open={open}>
      <summary>
        <span className="tsum-name">{w.name || "untitled"}</span>
        <span className="tsum">
          <span>
            {md(w.depart)} → {md(w.return_on)}
          </span>
          {ok && <span>{nights}n</span>}
          {w.flex_days > 0 && <span>±{w.flex_days}d</span>}
          {w.pto.length > 0 && <span>{w.pto.length} pto</span>}
          <span className={w.destinations.length ? "" : "warn"}>
            {w.destinations.length ? w.destinations.join(" ") : "no places"}
          </span>
        </span>
      </summary>

      <div className="tbody-edit">
        <div className="trow">
          <input className="tname" value={w.name} aria-label="trip name" onChange={(e) => onChange({ ...w, name: e.target.value })} />
          <button type="button" className="x" aria-label={`remove ${w.name}`} onClick={onRemove}>
            ×
          </button>
        </div>
        <div className="trow dates-row">
          <label className="num">
            <span className="nl">leave</span>
            <input type="date" value={w.depart} onChange={(e) => e.target.value && setDates(e.target.value, w.return_on)} />
          </label>
          <label className="num">
            <span className="nl">fly home</span>
            <input type="date" value={w.return_on} onChange={(e) => e.target.value && setDates(w.depart, e.target.value)} />
          </label>
          <div className="num">
            <span className="nl">flexible by</span>
            <span className="stepper">
              <button type="button" aria-label="less flexible" disabled={w.flex_days <= 0} onClick={() => setFlex(w.flex_days - 1)}>
                −
              </button>
              <span>{w.flex_days ? `±${w.flex_days} days` : "exact"}</span>
              <button type="button" aria-label="more flexible" disabled={w.flex_days >= 7} onClick={() => setFlex(w.flex_days + 1)}>
                +
              </button>
            </span>
          </div>
          <label className="num">
            <span className="nl">stops</span>
            <select value={w.max_stops} onChange={(e) => onChange({ ...w, max_stops: Number(e.target.value) })}>
              <option value={0}>nonstop</option>
              <option value={1}>≤ 1</option>
              <option value={2}>≤ 2</option>
            </select>
          </label>
        </div>
        {!ok && <p className="terr">a trip is 1–60 nights</p>}
        {days.length > 0 && (
          <div className="daystrip-wrap">
            <div className="daystrip" role="group" aria-label="your days: tap a trip day to mark pto, wfh or off">
              {days.map((d) => {
                const wk = new Date(ms(d)).getUTCDay();
                const we = wk === 0 || wk === 6 ? " we" : "";
                if (d < w.depart || d > w.return_on) {
                  return (
                    <span key={d} className={`day flex${we}`} title="flex: a shifted trip could cover this day">
                      <span className="dw">{fmt(d, { weekday: "narrow" })}</span>
                      <span className="dn">{fmt(d, { day: "numeric" })}</span>
                      <span className="dk" />
                    </span>
                  );
                }
                const kind = w.pto.includes(d) ? "pto" : w.wfh.includes(d) ? "wfh" : "";
                return (
                  <button
                    key={d}
                    type="button"
                    className={`day ${kind}${we}`}
                    onClick={() => cycle(d)}
                    title={`${kind || "off"} · tap to change`}
                  >
                    <span className="dw">{fmt(d, { weekday: "narrow" })}</span>
                    <span className="dn">{fmt(d, { day: "numeric" })}</span>
                    <span className="dk">{kind}</span>
                  </button>
                );
              })}
            </div>
            <p className="dhint">
              tap a day: pto → wfh → off
              {flex > 0 && (
                <>
                  {" "}
                  · also prices leaving {md(addDays(w.depart, -flex))} – {md(addDays(w.depart, flex))}, {nights} nights each
                </>
              )}
            </p>
          </div>
        )}
        <div className="dests">
          {w.destinations.map((code) => {
            const p = byCode.get(code);
            return (
              <span key={code} className="dsel">
                {p?.name ?? code} <i>{code}</i>
                <button
                  type="button"
                  aria-label={`remove ${p?.name ?? code}`}
                  onClick={() => onChange({ ...w, destinations: w.destinations.filter((c) => c !== code) })}
                >
                  ×
                </button>
              </span>
            );
          })}
          <PlacePicker
            places={places.filter((p) => !w.destinations.includes(p.code))}
            haulOf={haulOf}
            onPick={(code) => onChange({ ...w, destinations: [...w.destinations, code] })}
            onNew={onAddPlace}
          />
        </div>
      </div>
    </details>
  );
}

function useAirportSearch(q: string) {
  const [results, setResults] = useState<Airport[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const query = q.trim();
    const n = ++seq.current;
    if (query.length < 2) return;
    const t = setTimeout(async () => {
      try {
        const r = await api<Airport[]>(`/api/flights/airports?q=${encodeURIComponent(query)}`);
        if (n === seq.current) {
          setResults(r);
          setErr(null);
        }
      } catch (e) {
        if (n === seq.current) setErr(errorMessage(e, "search failed"));
      }
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  return { results: q.trim().length < 2 ? [] : results, err };
}

// "+ add" on a trip: your places first (by name), then any airport.
function PlacePicker({
  places,
  haulOf,
  onPick,
  onNew,
}: {
  places: Destination[];
  haulOf: (p: Destination) => Haul | null;
  onPick: (code: string) => void;
  onNew: (a: Airport) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const { results, err } = useAirportSearch(q);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const needle = q.trim().toLowerCase();
  const mine = places
    .filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.code.toLowerCase().includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name));
  const known = new Set(places.map((p) => p.code));
  const others = results.filter((a) => !known.has(a.iata));
  const done = () => {
    setQ("");
    setOpen(false);
  };

  return (
    <div className="picker" ref={box}>
      <button type="button" className="dadd" onClick={() => setOpen(!open)}>
        + add
      </button>
      {open && (
        <div className="pop">
          <input
            autoFocus
            type="search"
            placeholder="city or code"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
          />
          <div className="plist">
            {mine.map((p) => (
              <button key={p.code} type="button" onClick={() => { onPick(p.code); done(); }}>
                {p.name} <i>{p.code}</i>
                <span>{haulOf(p) ?? ""}</span>
              </button>
            ))}
            {others.map((a) => (
              <button key={a.iata} type="button" className="new" onClick={() => { onNew(a); done(); }}>
                {a.city || a.name} <i>{a.iata}</i>
                <span>new · {a.country}</span>
              </button>
            ))}
            {!mine.length && !others.length && (
              <p className="none">{err ?? (needle.length < 2 ? "type a city" : "no match")}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AddPlace({ known, onAdd }: { known: Set<string>; onAdd: (a: Airport) => void }) {
  const [q, setQ] = useState("");
  const { results, err } = useAirportSearch(q);
  const shown = results;
  return (
    <div className="addplace">
      <input
        type="search"
        placeholder="+ add a place: city or airport code"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label="add a place"
      />
      {err && <span className="err">{err}</span>}
      {shown.length > 0 && (
        <div className="results">
          {shown.map((a) => (
            <button
              key={a.iata}
              type="button"
              disabled={known.has(a.iata)}
              onClick={() => {
                onAdd(a);
                setQ("");
              }}
            >
              <b>{a.iata}</b> {a.city} <span>{a.name} · {a.country}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
