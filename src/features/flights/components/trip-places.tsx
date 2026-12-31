"use client";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { attempt, flash } from "@/components/flash";
import { cx } from "@/lib/text";
import type { Destination, SettingsPayload } from "@/features/flights/server/flights";
import { changeTrip, loadSettings } from "@/features/flights/lib/save-settings";
import { placeName } from "@/features/flights/lib/hauls";
import { PlacePicker } from "@/features/flights/components/settings/place-picker";

export type PlaceTab = { code: string; name: string; price?: string; deal?: boolean; panel: ReactNode };

// A trip's places side by side, cheapest first, with one shown underneath. For
// me, "change places" at the end ticks places on and off, saved when it closes.
export function TripPlaces({ tabs, depart, editable }: { tabs: PlaceTab[]; depart: string; editable: boolean }) {
  const [picked, setPicked] = useState(tabs[0]?.code);
  // the one picked may since have been taken off the trip
  const shown = tabs.some(t => t.code === picked) ? picked : tabs[0]?.code;
  return (
    <>
      <div className="spots" role="group" aria-label="places">
        {tabs.map(t => (
          <button key={t.code} type="button" className="spot" aria-pressed={t.code === shown} onClick={() => setPicked(t.code)}>
            <span className="sname">{t.name}</span>
            <span className={cx("sprice", t.deal && "deal")}>{t.price ?? "no price"}</span>
          </button>
        ))}
        {editable && <ChangePlaces depart={depart} now={tabs} />}
      </div>
      {/* all of them stay mounted, so going back keeps the day you'd picked */}
      {tabs.map(t => (
        <div key={t.code} hidden={t.code !== shown}>
          {t.panel}
        </div>
      ))}
    </>
  );
}

function ChangePlaces({ depart, now }: { depart: string; now: PlaceTab[] }) {
  const router = useRouter();
  const [mine, setMine] = useState<SettingsPayload | null>(null);
  const [added, setAdded] = useState<Destination[]>([]);
  // only what's been ticked on or off: the rest of the trip's places stay
  // whatever they are, listed here or not
  const [turned, setTurned] = useState<Record<string, boolean>>({});
  const had = mine?.settings.travel_windows.find(w => w.depart === depart)?.destinations ?? now.map(t => t.code);
  const apply = (codes: string[]) => [
    ...codes.filter(c => turned[c] !== false),
    ...Object.keys(turned).filter(c => turned[c] && !codes.includes(c)),
  ];
  const chosen = apply(had);

  async function close() {
    const changed = Object.keys(turned).some(c => turned[c] !== had.includes(c));
    if (!chosen.length) flash("a trip needs at least one place");
    else if (changed) {
      await attempt("couldn't save", async () => {
        await changeTrip(depart, w => ({ ...w, destinations: apply(w.destinations) }), added.filter(p => turned[p.code]));
        router.refresh();
      });
    }
    setTurned({});
    setAdded([]);
  }

  return (
    <PlacePicker
      label="change places"
      many
      places={[...(mine?.settings.destinations.curated ?? now.map(({ code, name }) => ({ code, name }))), ...added]}
      chosen={chosen}
      haulOf={p => p.haul ?? mine?.hauls[p.code] ?? "medium"}
      onOpen={() => attempt("couldn't load your places", async () => setMine(await loadSettings()))}
      onClose={close}
      onPick={code => setTurned({ ...turned, [code]: !chosen.includes(code) })}
      onNew={a => {
        setAdded([...added, { code: a.iata, name: placeName(a) }]);
        setTurned({ ...turned, [a.iata]: true });
      }}
    />
  );
}

// "add" beside a surprise: puts it on the trip.
export function AddPlace({ depart, code, name }: { depart: string; code: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="textlink"
      disabled={busy}
      aria-label={`add ${name} to this trip`}
      onClick={async () => {
        setBusy(true);
        await attempt("couldn't add that", async () => {
          await changeTrip(
            depart,
            w => ({ ...w, destinations: w.destinations.includes(code) ? w.destinations : [...w.destinations, code] }),
            [{ code, name }],
          );
          router.refresh();
        });
        setBusy(false);
      }}
    >
      add
    </button>
  );
}
