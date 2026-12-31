import { dayText } from "@/lib/dates";
import { freeWhen } from "./view";
import type { HomeView } from "@/features/homes/server/homes";

// How a home's facts are written, the same on its card, the map and its own view.
export const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;

export const rentOf = (h: HomeView) => (h.price ? dollars(h.price) : "rent not given");

export const rooms = (h: HomeView) =>
  [h.beds !== null && `${h.beds} bed`, h.baths !== null && `${h.baths} bath`, h.sqft !== null && h.sqft > 0 && `${h.sqft.toLocaleString("en-US")} sq ft`]
    .filter(Boolean)
    .join(" · ");

export function freeOn(h: HomeView, today: string) {
  const when = freeWhen(h, today);
  return when === "now" ? "free now" : when === "unsaid" ? "move-in date not given" : `free ${dayText(h.availableOn!)}`;
}

// a move-in choice: "now", "january", "no date given"
export const freeName = (f: string) =>
  f === "now" ? "now" : f === "unsaid" ? "no date given" : new Date(`${f}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" }).toLowerCase();

// the same, short enough for a calendar page
export const freeShort = (f: string) => (f === "now" ? "now" : f === "unsaid" ? "no date" : freeName(f).slice(0, 3));

export const googleMap = (h: HomeView) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(h.rough && h.address ? `${h.address}, Vancouver BC` : `${h.lat},${h.lon}`)}`;
