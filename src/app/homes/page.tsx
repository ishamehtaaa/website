import type { Metadata } from "next";
import { requireApp } from "@/server/auth";
import { PLACES } from "@/features/homes/lib/places";
import { placeName } from "@/features/homes/lib/search";
import { readView } from "@/features/homes/lib/view";
import { homesState } from "@/features/homes/server/homes";
import { Homes } from "@/features/homes/components/homes";
import "@/features/homes/homes.css";

// Homes to rent that fit one of my searches, the best picks first. Friends can
// look, minus the ones I hid, say which ones they've been to and add where they
// need to get to. Anyone can
// change a search for themselves (it stays in the address). Only I can keep one.
export const metadata: Metadata = { title: { absolute: "homes" }, robots: { index: false, follow: false } };

export default async function HomesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = (await requireApp("homes")) === "owner";
  const params = await searchParams;
  const view = readView({ get: key => [params[key]].flat()[0] ?? null });
  const { homes, settings, kept, places, ...rest } = homesState(view.kept, view.search);
  const { bestBy, picks, minBeds, minBaths, minRent, maxRent, radiusKm, moveIn, paused, lat, lon, place } = settings;
  // a pasted map link or spot is only for me
  const named = <T extends { place: string }>(s: T): T => (owner ? s : { ...s, place: placeName(s.place) });
  const state = {
    ...rest,
    homes: owner ? homes : homes.filter(h => h.mark !== "hidden"),
    settings: named({ bestBy, picks, minBeds, minBaths, minRent, maxRent, radiusKm, moveIn, paused, lat, lon, place }),
    kept: kept.map(k => ({ ...k, search: named(k.search) })),
    // friends see who goes where and how long it takes, not the address
    places: owner ? places : places.map(p => ({ ...p, place: null, point: null })),
  };
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver" }); // YYYY-MM-DD
  return (
    <div className="homes-page shell">
      <Homes state={state} today={today} places={Object.keys(PLACES)} owner={owner} />
    </div>
  );
}
