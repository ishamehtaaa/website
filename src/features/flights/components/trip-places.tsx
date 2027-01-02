"use client";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { attempt } from "@/components/flash";
import { cx } from "@/lib/text";
import { changeTrip } from "@/features/flights/lib/save-settings";

export type PlaceTab = { code: string; name: string; price?: string; deal?: boolean; panel: ReactNode };

// A trip's places, cheapest first, and everything about the one picked: a list
// down the side with it beside, or on phones a row to swipe with it underneath.
// Which places they are is changed in "edit" (trip-edit.tsx).
export function TripPlaces({ tabs }: { tabs: PlaceTab[] }) {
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
      </div>
      {/* all of them stay mounted, so going back keeps the day you'd picked */}
      <div className="spanel">
        {tabs.map(t => (
          <div key={t.code} hidden={t.code !== shown}>
            {t.panel}
          </div>
        ))}
      </div>
    </>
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
