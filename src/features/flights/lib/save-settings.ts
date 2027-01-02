import { flash } from "@/components/flash";
import { api } from "@/lib/api";
import type { Destination, FlightSettings, Hidden, SettingsPayload, TravelWindow } from "@/features/flights/server/flights";

// The scanner's settings, from the browser. Each section (trips, places,
// hidden...) is saved on its own: only what's sent changes. The scanner redoes
// the flights page's data before it answers, so a refresh shows the change.
// New prices follow with its next scan.

export const loadSettings = () => api<SettingsPayload>("/api/flights/settings");

export const putSettings = (part: Partial<FlightSettings>) =>
  api<SettingsPayload>("/api/flights/settings", { method: "PUT", body: part });

// A change made away from the settings page: to the latest settings, not a copy.
async function change(make: (s: FlightSettings) => Partial<FlightSettings>) {
  const { settings } = await loadSettings();
  await putSettings(make(settings));
}

// ---- trips ----

// places that aren't mine yet join my places
const withPlaces = (s: FlightSettings, added: Destination[]): Partial<FlightSettings> => {
  const mine = new Set(s.destinations.curated.map(p => p.code));
  const fresh = added.filter(p => !mine.has(p.code));
  return fresh.length ? { destinations: { curated: [...s.destinations.curated, ...fresh] } } : {};
};

/** Trips never overlap, so the day one leaves says which it is. */
export async function changeTrip(depart: string, make: (w: TravelWindow) => TravelWindow, added: Destination[] = [], said = "saved, new prices soon") {
  await change(s => {
    if (!s.travel_windows.some(w => w.depart === depart)) throw new Error("that trip has moved");
    return { ...withPlaces(s, added), travel_windows: s.travel_windows.map(w => (w.depart === depart ? make(w) : w)) };
  });
  flash(said);
}

export async function addTrip(trip: TravelWindow, added: Destination[], said = "trip added, prices soon") {
  await change(s => ({ ...withPlaces(s, added), travel_windows: [...s.travel_windows, trip] }));
  flash(said);
}

export async function removeTrip(depart: string) {
  await change(s => ({ travel_windows: s.travel_windows.filter(w => w.depart !== depart) }));
  flash("trip removed");
}

// ---- hidden: countries and destinations never to suggest ----

export const sameHidden = (a: Hidden, b: Hidden) => a.kind === b.kind && a.code === b.code;

export const hide = (h: Hidden) => change(s => ({ hidden: [...s.hidden.filter(x => !sameHidden(x, h)), h] }));
export const unhide = (h: Hidden) => change(s => ({ hidden: s.hidden.filter(x => !sameHidden(x, h)) }));
