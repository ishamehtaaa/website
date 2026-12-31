import type { Metadata } from "next";
import { requireApp } from "@/server/auth";
import { PLACES } from "@/features/homes/lib/places";
import type { HomeSettings } from "@/features/homes/lib/types";
import { readSearch } from "@/features/homes/lib/view";
import { homesState } from "@/features/homes/server/homes";
import { Homes } from "@/features/homes/components/homes";
import "@/features/homes/homes.css";

// Homes to rent that fit my settings, the best picks first.
// Friends can look, minus the ones I hid, and say which ones they've been to. Anyone can change the search for
// themselves (it stays in the address).
export const metadata: Metadata = { title: { absolute: "homes" }, robots: { index: false, follow: false } };

// what the page needs of the settings
function askOf({ bestBy, picks, minBeds, minBaths, minRent, maxRent, radiusKm, moveIn, paused, lat, lon, place }: HomeSettings) {
  // a pasted map link is too long to read
  const name = /^https?:/i.test(place) ? "my pin" : place;
  return { bestBy, picks, minBeds, minBaths, minRent, maxRent, radiusKm, moveIn, paused, lat, lon, place: name };
}

export default async function HomesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = (await requireApp("homes")) === "owner";
  const params = await searchParams;
  const search = readSearch({ get: key => [params[key]].flat()[0] ?? null });
  const { homes, settings, usual, ...rest } = homesState(search);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver" }); // YYYY-MM-DD
  const seen = owner ? homes : homes.filter(h => h.mark !== "hidden");
  return (
    <div className="homes-page shell">
      <Homes state={{ ...rest, homes: seen, settings: askOf(settings), usual: askOf(usual) }} today={today} places={Object.keys(PLACES)} owner={owner} />
    </div>
  );
}
