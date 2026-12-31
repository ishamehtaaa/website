import type { Airport, Destination, Haul } from "@/features/flights/server/flights";

// Small things every tab needs to know about places.
export const HAULS: Haul[] = ["short", "medium", "long"];
export type HaulOf = (p: Destination) => Haul;

// "Liberia, Costa Rica" is just Liberia in a list
export const shortName = (name: string) => name.split(",")[0];

// a country's flag, from its two-letter code: "MX" is 🇲🇽
export const flagOf = (code: string) => String.fromCodePoint(...[...code].map(c => 0x1f1a5 + c.charCodeAt(0)));

// what to call a picked airport as a place
export const placeName = (a: Airport) => a.place || a.city || a.name;
