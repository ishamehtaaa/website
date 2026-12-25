import type { Airport, Destination, Haul } from "@/server/flights";

// Small things every tab needs to know about places.
export const HAULS: Haul[] = ["short", "medium", "long"];
export type HaulOf = (p: Destination) => Haul;

// "Liberia, Costa Rica" is just Liberia in a list
export const shortName = (name: string) => name.split(",")[0];

// what to call a picked airport as a place
export const placeName = (a: Airport) => a.place || a.city || a.name;
