import type { Metadata } from "next";
import { requireViewer } from "@/server/auth";
import { homesState } from "@/server/homes";
import { Homes } from "./Homes";
import "./homes.css";

// Homes to rent that fit my settings, the best picks first.
// Friends can look, minus the ones I hid.
export const metadata: Metadata = { title: { absolute: "homes" }, robots: { index: false, follow: false } };

export default async function HomesPage() {
  const owner = (await requireViewer("friend", "/homes")) === "owner";
  const { homes, settings, ...rest } = homesState();
  const { minBeds, minBaths, minRent, maxRent, radiusKm, moveIn, everyMinutes, paused, lat, lon } = settings;
  // a pasted map link is too long to read
  const place = /^https?:/i.test(settings.place) ? "my pin" : settings.place;
  const ask = { place, lat, lon, minBeds, minBaths, minRent, maxRent, radiusKm, moveIn, everyMinutes, paused };
  const seen = owner ? homes : homes.filter(h => h.mark !== "hidden");
  return (
    <div className="homes-page shell">
      <Homes state={{ ...rest, homes: seen, settings: ask }} owner={owner} />
    </div>
  );
}
