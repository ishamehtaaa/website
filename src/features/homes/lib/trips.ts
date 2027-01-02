// The places people need to get to, and how long it takes from a home.
export const GET_BY = ["transit", "bike", "walk"] as const;
export type GetBy = (typeof GET_BY)[number];
export const MOST_PLACES = 12;
export const WITHIN = [20, 30, 40, 50, 60]; // minutes to filter by

export type Place = {
  id: number;
  who: string;
  what: string;
  by: GetBy;
  place: string | null; // null: only I can see where it is
  point: { lat: number; lon: number } | null;
};
export type Trip = {
  id: number; // the place's
  minutes: number | null; // the way they go. null: there's no way there, or it's too far
  each: Record<GetBy, number | null>;
  routes: string[]; // by transit: "99", "Canada Line"
};

// Everyone gets a creature of their own, in the order they came. The crab is
// taken: it points at things to check.
const CREATURES = ["gull", "turtle", "octopus", "whale", "fish"] as const;
export function creatureOf(who: string, places: Place[]) {
  const names = [...new Set(places.map(p => p.who.toLowerCase()))];
  return CREATURES[Math.max(0, names.indexOf(who.toLowerCase())) % CREATURES.length];
}
// How long it is for whoever has it worst.
export const longest = (trips: Trip[]) => (trips.length ? Math.max(...trips.map(t => t.minutes ?? Infinity)) : null);
export const sumOf = (trips: Trip[]) => trips.reduce((n, t) => n + (t.minutes ?? 999), 0);
