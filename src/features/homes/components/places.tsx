"use client";
import { useRef, useState, type ReactNode } from "react";
import { Chip } from "@/components/chips";
import { ConfirmButton } from "@/components/confirm-button";
import { attempt, flash } from "@/components/flash";
import { Out } from "@/components/out";
import { sayFact, TOPIC_NAMES, type Check } from "@/features/homes/lib/reading";
import { creatureOf, GET_BY, MOST_PLACES, type GetBy, type Place, type Trip } from "@/features/homes/lib/trips";
import type { HomeView } from "@/features/homes/server/homes";
import { api } from "@/lib/api";
import { liftAboveKeyboard, PHONE, usePopover, useSave } from "@/lib/hooks";
import { cx, plural } from "@/lib/text";

const WAYS: Record<GetBy, ReactNode> = {
  transit: <path d="M5 16.5V6.5C5 4.5 8 3.5 12 3.5s7 1 7 3v10ZM5 11.5h14M7.5 16.5v3M16.5 16.5v3M8.2 14h.1M15.7 14h.1" />,
  bike: <path d="M6 18.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM18 18.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM6 15l3.5-6.5h6L18 15M9.5 8.5 12.5 15l3-6.5M8 8.5h2.5M15.5 8.5 14.7 6h2.3" />,
  walk: <path d="M13 5.5a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4ZM12.5 8.5 10.5 14l3.5 3 1 4.5M10.5 14 8.5 21.5M12.5 8.5 8.5 10.5 7.5 13.5M12.5 8.5l2 3 3 1" />,
};
const WayIcon = ({ by }: { by: GetBy }) => (
  <svg className="hm-by" viewBox="0 0 24 24" aria-hidden="true">
    {WAYS[by]}
  </svg>
);
const BY: Record<GetBy, string> = { transit: "by transit", bike: "by bike", walk: "on foot" };
const Creature = ({ of }: { of: string }) => <i className={cx("hm-creature", of)} aria-hidden="true" />;

// Who needs to get where, each with a creature of their own. Friends can add
// and change these too, but only I get shown an address.
export function PlacesToGo({ places, owner, onChange }: { places: Place[]; owner: boolean; onChange: () => void }) {
  return (
    <div className="hm-togo" role="group" aria-label="who needs to get where">
      {places.map(p => (
        <PlaceForm key={p.id} place={p} places={places} owner={owner} onChange={onChange}>
          <Creature of={creatureOf(p.who, places)} />
          <span>
            <b>{p.who}</b>
            <small>{p.what}</small>
          </span>
          <WayIcon by={p.by} />
        </PlaceForm>
      ))}
      {places.length < MOST_PLACES && (
        <PlaceForm places={places} owner={owner} onChange={onChange}>
          {places.length ? "+ add a place" : "+ add where you need to get to"}
        </PlaceForm>
      )}
    </div>
  );
}

function PlaceForm({ place, places, owner, onChange, children }: { place?: Place; places: Place[]; owner: boolean; onChange: () => void; children: ReactNode }) {
  const pop = usePopover();
  const start = { who: place?.who ?? "", what: place?.what ?? "", place: place?.place ?? "", by: place?.by ?? GET_BY[0] };
  const [draft, setDraft] = useState(start);
  const { busy, error, setError, save } = useSave();
  const first = useRef<HTMLInputElement>(null);
  const unlift = useRef<(() => void) | null>(null);
  const set = (part: Partial<typeof start>) => setDraft(d => ({ ...d, ...part }));
  const title = place ? `${place.who} to ${place.what}` : "add a place";

  const submit = () =>
    save("couldn't save that", async () => {
      // an address left as it was isn't looked up again
      const { place: where, ...rest } = draft;
      const body = where.trim() && where !== start.place ? draft : rest;
      const found = await api<{ place: string | null }>(`/api/homes/places${place ? `/${place.id}` : ""}`, { method: place ? "PATCH" : "POST", body });
      pop.close();
      onChange();
      // what it took the address to be, in case it's the wrong one
      flash(found.place ? `found ${found.place}` : "saved", found.place ? { ms: 6000 } : {});
    }, { stays: true });

  async function remove() {
    const done = await attempt("couldn't remove that", () => api(`/api/homes/places/${place!.id}`, { method: "DELETE" }));
    if (!done) return;
    pop.close();
    onChange();
    flash(`removed ${place!.who}'s ${place!.what}`);
  }

  return (
    <>
      <button type="button" className={place ? "hm-goer" : "textlink"} aria-haspopup="dialog" aria-label={place && `${place.who}, ${place.what}, ${BY[place.by]}. change it`} {...pop.button}>
        {children}
      </button>
      <div
        {...pop.panel}
        className="pop hm-pop"
        role="dialog"
        aria-label={title}
        onToggle={e => {
          unlift.current?.();
          unlift.current = null;
          if (e.newState !== "open") return;
          setDraft(start);
          setError("");
          if (window.matchMedia(PHONE).matches) unlift.current = liftAboveKeyboard(e.currentTarget);
          if (!place) first.current?.focus();
        }}
      >
        <div className="hm-sheet-top">
          <h2 className="shead">{title}</h2>
          <button type="button" className="chip" onClick={pop.close}>
            close
          </button>
        </div>
        <form
          className="hm-pop-in hm-naming"
          autoComplete="off"
          onSubmit={e => {
            e.preventDefault();
            void submit();
          }}
        >
          <label>
            <span className="label">who</span>
            <input ref={first} className="input" required maxLength={30} value={draft.who} list={`${pop.panel.id}-who`} onChange={e => set({ who: e.target.value })} />
            <datalist id={`${pop.panel.id}-who`}>
              {[...new Set(places.map(p => p.who))].map(w => (
                <option key={w} value={w} />
              ))}
            </datalist>
          </label>
          <label>
            <span className="label">going to</span>
            <input className="input" required maxLength={30} placeholder="work, the gym, sam's place" value={draft.what} onChange={e => set({ what: e.target.value })} />
          </label>
          <label>
            <span className="label">{place && !owner ? "new address" : "address"}</span>
            <input className="input" required={!place} maxLength={1000} placeholder={place && !owner ? "leave empty to keep the old one" : "or a google maps link"} value={draft.place} onChange={e => set({ place: e.target.value })} />
            {!owner && <span className="hint">only isha can see it</span>}
          </label>
          <div className="hm-row chips" role="group" aria-label="how">
            {GET_BY.map(by => (
              <Chip key={by} on={draft.by === by} onClick={() => set({ by })}>
                <WayIcon by={by} />
                {by}
              </Chip>
            ))}
          </div>
          {error && <p className="err">{error}</p>}
          <div className="form-actions">
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? "looking it up…" : place ? "save" : "add"}
            </button>
            {place && <ConfirmButton label="remove" disabled={busy} onConfirm={() => void remove()} />}
          </div>
        </form>
      </div>
    </>
  );
}

// ---- on a home ----

const withPlaces = (trips: Trip[], places: Place[]) => trips.flatMap(t => places.filter(p => p.id === t.id).map(p => ({ ...t, place: p })));
const minutes = (n: number | null, rough: boolean) => (n === null ? "too far" : `${rough ? "~" : ""}${n} min`);

// On a card: how long it takes each person, the way they go.
export function Trips({ home: h, places }: { home: HomeView; places: Place[] }) {
  const trips = withPlaces(h.trips, places);
  if (!trips.length) return null;
  const close = h.ticks.includes("close");
  // what it's for only matters for someone with a few places to get to
  const many = (who: string) => places.filter(p => p.who.toLowerCase() === who.toLowerCase()).length > 1;
  return (
    <ul className={cx("hm-trips", close && "good")} title={close ? "shorter trips than most" : undefined}>
      {trips.map(({ id, place, minutes: n }) => (
        <li key={id}>
          <Creature of={creatureOf(place.who, places)} />
          <span>
            {place.who} {many(place.who) && <small>{place.what}</small>}
          </span>
          <b>{minutes(n, h.rough)}</b>
        </li>
      ))}
    </ul>
  );
}

// With the home open: every way there, and which buses.
export function TripTable({ home: h, places }: { home: HomeView; places: Place[] }) {
  const trips = withPlaces(h.trips, places);
  if (!trips.length) return null;
  return (
    <section>
      <h2 className="shead">getting there</h2>
      <table className="hm-triptable">
        <thead>
          <tr>
            <td />
            {GET_BY.map(by => (
              <th key={by} scope="col">
                <WayIcon by={by} />
                {by}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {trips.map(({ id, place, each, routes }) => (
            <tr key={id}>
              <th scope="row">
                <div>
                  <Creature of={creatureOf(place.who, places)} />
                  <span>
                    {place.who} <small>{place.what}</small>
                    {routes.length > 0 && <small className="hm-routes">{routes.map(r => (/^[RN]?\d+$/.test(r) ? `bus ${r}` : r)).join(" → ")}</small>}
                    {place.point && (
                      <Out className="textlink" href={directions(h, place.point, place.by)}>
                        google directions
                      </Out>
                    )}
                  </span>
                </div>
              </th>
              {GET_BY.map(by => (
                <td key={by} className={cx(by === place.by && "theirs")}>
                  {minutes(each[by], h.rough)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">{h.rough ? "to be there between 8 and 10 on a weekday, from about where it is" : "to be there between 8 and 10 on a weekday"}</p>
    </section>
  );
}
const MODES: Record<GetBy, string> = { transit: "transit", bike: "bicycling", walk: "walking" };
const directions = (h: HomeView, to: { lat: number; lon: number }, by: GetBy) =>
  `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", origin: `${h.lat},${h.lon}`, destination: `${to.lat},${to.lon}`, travelmode: MODES[by] })}`;

// ---- what the posting says ----

const PARTS = ["basement", "upper", "room", "coach"]; // not the whole of a house or flat

// On a card: what to know before getting excited.
export function Checks({ home: h }: { home: HomeView }) {
  const kind = h.facts.find(f => f.topic === "kind" && PARTS.includes(f.value));
  if (!kind && !h.checks.length) return null;
  return (
    <p className="hm-checks">
      {kind && <span>{sayFact(kind)}</span>}
      {h.checks.length > 0 && (
        <span className="hm-pinch" title={h.checks.map(c => c.says).join("\n")}>
          <Creature of="crab" />
          {plural(h.checks.length, "thing")} to check
        </span>
      )}
    </p>
  );
}

const Quote = ({ of }: { of: string | null }) => of && <q>{of}</q>;

export function WorthChecking({ home: h }: { home: HomeView }) {
  if (!h.checks.length) return null;
  return (
    <section>
      <h2 className="shead hm-pinch">
        <Creature of="crab" />
        worth checking
      </h2>
      <ul className="hm-said">
        {h.checks.map((c: Check) => (
          <li key={c.says}>
            {c.says}
            <Quote of={c.quote} />
          </li>
        ))}
      </ul>
    </section>
  );
}

// Each answer with the words it came from, so it's easy to see if it's wrong.
export function PostingSays({ home: h }: { home: HomeView }) {
  const ac = h.features.includes("ac");
  if (!h.facts.length && !h.who.length && !h.missing.length && !ac) return null;
  return (
    <section>
      <h2 className="shead">what the posting says</h2>
      <dl className="hm-notes">
        {h.facts.map(f => (
          <div key={f.topic}>
            <dt>{TOPIC_NAMES[f.topic]}</dt>
            <dd>
              {sayFact(f)}
              <Quote of={f.quote} />
              {f.by === "claude" && <small>claude read this one</small>}
            </dd>
          </div>
        ))}
        {ac && (
          <div>
            <dt>cooling</dt>
            <dd>air conditioning</dd>
          </div>
        )}
        {h.who.map((w, i) => (
          <div key={w.says}>
            <dt>{i === 0 && "who it's for"}</dt>
            <dd>
              {w.says}
              <Quote of={w.quote} />
            </dd>
          </div>
        ))}
        {h.missing.map(m => (
          <div key={m.topic} className="blank">
            <dt>{TOPIC_NAMES[m.topic]}</dt>
            <dd>{m.unclear ? "mentioned, but not clear" : "doesn't say"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
