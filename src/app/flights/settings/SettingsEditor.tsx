"use client";
import { useState } from "react";
import { flash } from "@/components/Flash";
import { Tabs } from "@/components/Tabs";
import { TopBar } from "@/components/TopBar";
import { api } from "@/lib/api";
import type { SettingsPayload } from "@/server/flights";
import { loadSettings, putSettings } from "../saveSettings";
import { withHolidays, type PtoYear } from "../timeoff";
import { Rules, Stays } from "./Booking";
import type { HaulOf } from "./hauls";
import { HiddenPlaces } from "./HiddenPlaces";
import { Places } from "./Places";
import { Pto } from "./Pto";
import type { Commit } from "./section";

// Flights settings, a tab each: places to watch, places never to suggest, pto,
// and when to book. Trips aren't here: they're added and changed on the flights
// page (TripEdit.tsx). Every save sends only its own section to the scanner.

const TABS = ["places", "hidden", "pto", "booking"] as const;

export function SettingsEditor({ initial, initialPto, today }: { initial: SettingsPayload; initialPto: PtoYear[]; today: string }) {
  const [saved, setSaved] = useState(initial);
  const [pto, setPto] = useState(initialPto);
  const [tab, setTab] = useState<(typeof TABS)[number]>("places");
  const s = saved.settings;

  // the scanner's hauls already include your own picks; a place it hasn't
  // seen yet counts as medium, as it does there
  const haulOf: HaulOf = p => p.haul ?? saved.hauls[p.code] ?? "medium";

  const commit: Commit = async (part, done) => {
    setSaved(await putSettings(part));
    flash(done);
  };

  // a holiday that lands on a trip changes what the trip costs. Trips go first:
  // if either save fails, saving again picks up what's left.
  async function savePto(years: PtoYear[]) {
    const { settings } = await loadSettings();
    const trips = withHolidays(settings.travel_windows, pto, years);
    if (trips.some((t, i) => t !== settings.travel_windows[i])) setSaved(await putSettings({ travel_windows: trips }));
    setPto(await api<PtoYear[]>("/api/flights/pto", { method: "PUT", body: { years } }));
    flash("saved");
  }

  return (
    <>
      <TopBar friends="parent" title="settings" parent={{ href: "/flights", label: "flights" }} />
      <Tabs label="settings" options={TABS} value={tab} onPick={setTab} />

      {/* every tab stays mounted, so switching keeps what you've typed */}
      <main className="settings form">
        <div hidden={tab !== "places"}>
          <Places settings={s} haulOf={haulOf} commit={commit} />
        </div>
        <div hidden={tab !== "hidden"}>
          <HiddenPlaces settings={s} countries={saved.countries} commit={commit} />
        </div>
        <div hidden={tab !== "pto"}>
          <Pto trips={s.travel_windows} years={pto} today={today} onSave={savePto} />
        </div>
        <div className="booking" hidden={tab !== "booking"}>
          <Rules settings={s} haulOf={haulOf} currency={saved.currency} commit={commit} />
          {s.stays && <Stays stays={s.stays} used={saved.stays_used ?? 0} hasKey={saved.stays_key ?? false} commit={commit} />}
          <p className="hint">
            flying from {saved.origin}, prices in {saved.currency}
          </p>
        </div>
      </main>
    </>
  );
}
