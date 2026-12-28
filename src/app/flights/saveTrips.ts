import { flash } from "@/components/Flash";
import { api } from "@/lib/api";
import type { Destination, FlightSettings, SettingsPayload, TravelWindow } from "@/server/flights";

// Changing trips from the flights page itself. The scanner keeps every trip in
// one settings object, so a change reads the latest one, alters its own trip
// and sends the lot back. The scanner redoes the page's data before it
// answers, so a refresh shows the change; new prices follow with its next scan.

export const loadTripSettings = () => api<SettingsPayload>("/api/flights/settings");

async function save(change: (s: FlightSettings) => FlightSettings, done: string) {
  const { settings } = await loadTripSettings();
  await api("/api/flights/settings", { method: "PUT", body: change(settings) });
  flash(done);
}

// places that aren't mine yet join my places
const withPlaces = (s: FlightSettings, added: Destination[]): FlightSettings => {
  const mine = new Set(s.destinations.curated.map(p => p.code));
  return { ...s, destinations: { ...s.destinations, curated: [...s.destinations.curated, ...added.filter(p => !mine.has(p.code))] } };
};

/** Trips never overlap, so the day one leaves says which it is. */
export const changeTrip = (depart: string, change: (w: TravelWindow) => TravelWindow, added: Destination[] = []) =>
  save(s => {
    if (!s.travel_windows.some(w => w.depart === depart)) throw new Error("that trip has moved");
    return { ...withPlaces(s, added), travel_windows: s.travel_windows.map(w => (w.depart === depart ? change(w) : w)) };
  }, "saved, new prices soon");

export const addTrip = (trip: TravelWindow, added: Destination[]) =>
  save(s => ({ ...withPlaces(s, added), travel_windows: [...s.travel_windows, trip] }), "trip added, prices soon");

export const removeTrip = (depart: string) =>
  save(s => ({ ...s, travel_windows: s.travel_windows.filter(w => w.depart !== depart) }), "trip removed");
