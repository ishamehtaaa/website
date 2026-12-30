import { freeWhen } from "@/homes/view";
import type { HomeView } from "@/server/homes";

// How a home's facts are written, the same on its card, the map and its own view.
export const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;

// a plain day, the same in every time zone
export const dayName = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export const rooms = (h: HomeView) =>
  [h.beds !== null && `${h.beds} bed`, h.baths !== null && `${h.baths} bath`, h.sqft !== null && h.sqft > 0 && `${h.sqft.toLocaleString("en-US")} sq ft`]
    .filter(Boolean)
    .join(" · ");

export function freeOn(h: HomeView, today: string) {
  const when = freeWhen(h, today);
  return when === "now" ? "free now" : when === "unsaid" ? "move-in date not given" : `free ${dayName(h.availableOn!)}`;
}

// a move-in choice: "now", "january", "no date"
export const freeName = (f: string) =>
  f === "now" ? "now" : f === "unsaid" ? "no date given" : new Date(`${f}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" }).toLowerCase();

export const googleMap = (h: HomeView) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(h.rough && h.address ? `${h.address}, Vancouver BC` : `${h.lat},${h.lon}`)}`;
