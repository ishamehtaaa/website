import type { HomeView } from "@/server/homes";

// How a home's facts are written, the same on its card, the map and its own view.
export const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;

// a plain day, the same in every time zone
export const dayName = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export const rooms = (h: HomeView) =>
  [h.beds !== null && `${h.beds} bed`, h.baths !== null && `${h.baths} bath`, h.sqft !== null && h.sqft > 0 && `${h.sqft.toLocaleString("en-US")} sq ft`]
    .filter(Boolean)
    .join(" · ");

export const freeOn = (h: HomeView) => (h.availableOn ? `free ${dayName(h.availableOn)}` : "no move-in date given");

export const googleMap = (h: HomeView) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(h.rough && h.address ? `${h.address}, Vancouver BC` : `${h.lat},${h.lon}`)}`;
