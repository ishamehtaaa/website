"use client";
import { ConfirmButton } from "@/components/confirm-button";
import { attempt } from "@/components/flash";
import { HaulIcon } from "@/components/haul-icon";
import { ApiError } from "@/lib/api";
import { usePopover, useSave } from "@/lib/hooks";
import { plural } from "@/lib/text";
import type { Airport, Destination, FlightSettings, Haul } from "@/features/flights/server/flights";
import { PlacePicker } from "./place-picker";
import { HAULS, placeName, type HaulOf } from "@/features/flights/lib/hauls";
import type { Commit } from "./section";

// Every place you watch, by haul.
// Trips add their places here on their own; places never to suggest are the
// opposite list (hidden-places.tsx). These are also checked on any
// dates, for "other fares".
export function Places({
  settings: s,
  haulOf,
  commit,
}: {
  settings: FlightSettings;
  haulOf: HaulOf;
  commit: Commit;
}) {
  const places = s.destinations.curated;
  const tripsWith = (code: string) => s.travel_windows.filter(w => w.destinations.includes(code));

  async function remove(code: string) {
    const going = s.travel_windows.find(w => w.booked === code);
    if (going) throw new ApiError(400, `“${going.name}” is booked to there. change the trip first`);
    const only = tripsWith(code).find(w => w.destinations.length === 1);
    if (only) throw new ApiError(400, `it's the only place on “${only.name}”. change the trip first`);
    await commit(
      {
        destinations: { curated: places.filter(p => p.code !== code) },
        travel_windows: s.travel_windows.map(w => ({ ...w, destinations: w.destinations.filter(c => c !== code) })),
      },
      "removed",
    );
  }

  const add = (a: Airport) =>
    attempt("couldn't add that", () =>
      commit({ destinations: { curated: [...places, { code: a.iata, name: placeName(a) }] } }, "added · scanning soon"),
    );

  return (
    <section className="places">
      <PlacePicker
        label="+ place"
        places={[]}
        known={places.map(p => p.code)}
        chosen={[]}
        haulOf={haulOf}
        onPick={() => {}}
        onNew={add}
      />
      {HAULS.map(h => {
        const here = places.filter(p => haulOf(p) === h).sort((a, b) => a.name.localeCompare(b.name));
        if (!here.length) return null;
        return (
          <div key={h}>
            <h2 className="shead">
              <HaulIcon haul={h} />
              {h} haul <span>{here.length}</span>
            </h2>
            <ul className="pgrid">
              {here.map(p => (
                <li key={p.code}>
                  <PlaceOptions
                    place={p}
                    haul={h}
                    trips={tripsWith(p.code).length}
                    onPick={haul =>
                      commit(
                        { destinations: { curated: places.map(x => (x.code === p.code ? { ...x, haul } : x)) } },
                        haul ? `${p.name} is ${haul} haul now` : `${p.name} is back to automatic`,
                      )
                    }
                    onRemove={() => remove(p.code)}
                  />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

// A place's name: tap it to change its haul or remove it. A popover, so a
// bottom sheet on phones and pinned under the name on desktop, like the place
// picker. Picking a haul saves straight away.
function PlaceOptions({
  place: p,
  haul,
  trips,
  onPick,
  onRemove,
}: {
  place: Destination;
  haul: Haul;
  trips: number;
  onPick: (h: Haul | null) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const pop = usePopover();
  const { busy, error, setError, save } = useSave();
  const run = (change: () => Promise<void>) =>
    save("couldn't save", async () => {
      await change();
      pop.close();
    }, { stays: true });

  return (
    <>
      <button type="button" className="pname" {...pop.button}>
        {p.name}
      </button>
      <div className="pop placepop" {...pop.panel} onToggle={e => e.newState === "closed" && setError("")}>
        <p className="hp-head">
          <b>{p.name}</b> {p.code}
          {trips > 0 && ` · on ${plural(trips, "trip")}`}
        </p>
        <div className="switch" role="group" aria-label={`haul for ${p.name}`}>
          {HAULS.map(h => (
            <button
              key={h}
              type="button"
              aria-pressed={h === haul}
              disabled={busy}
              onClick={() => (h === haul ? pop.close() : run(() => onPick(h)))}
            >
              <HaulIcon haul={h} />
              {h}
            </button>
          ))}
        </div>
        {error && <p className="err">{error}</p>}
        <div className="form-actions">
          {p.haul && (
            <button type="button" className="btn" disabled={busy} onClick={() => run(() => onPick(null))}>
              set haul by distance
            </button>
          )}
          <ConfirmButton
            label="remove"
            ask={trips ? `remove from ${plural(trips, "trip")} too?` : undefined}
            disabled={busy}
            onConfirm={() => run(onRemove)}
          />
        </div>
      </div>
    </>
  );
}
