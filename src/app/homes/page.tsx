import type { Metadata } from "next";
import { requireViewer } from "@/server/auth";
import { PLACES } from "@/homes/places";
import { homesState } from "@/server/homes";
import { Homes } from "./Homes";
import "./homes.css";

// Homes to rent that fit my settings, the ones with the best photos first.
// Friends can look, minus the ones I hid.
export const metadata: Metadata = { title: { absolute: "homes" }, robots: { index: false, follow: false } };

export default async function HomesPage() {
  const owner = (await requireViewer("friend", "/homes")) === "owner";
  const { homes, settings, ...rest } = homesState();
  const { minBeds, minBaths, minRent, maxRent, radiusKm, moveIn, everyMinutes, paused } = settings;
  // a map link or a point could be someone's address, so only a neighbourhood is named
  const place = Object.keys(PLACES).find(p => p.toLowerCase() === settings.place.toLowerCase()) ?? "my pin";
  // and neither is how far each home is from it, since that gives it away
  const known = owner || place !== "my pin";
  const seen = homes
    .filter(h => owner || h.mark !== "hidden")
    .map(h => (known ? h : { ...h, km: null, way: null }));
  const middle = known ? { lat: settings.lat, lon: settings.lon } : null;
  const ask = { place, middle, minBeds, minBaths, minRent, maxRent, radiusKm, moveIn, everyMinutes, paused };
  return (
    <div className="homes-page shell">
      <Homes state={{ ...rest, homes: seen, settings: ask }} owner={owner} />
    </div>
  );
}
