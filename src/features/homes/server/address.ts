import "server-only";
import { findPlace, kmBetween } from "@/features/homes/lib/places";
import { FARTHEST, VANCOUVER } from "@/features/homes/lib/search";

export type Spot = { lat: number; lon: number; name: string };

// Where a street address is, by the province's own address finder. null: it
// can't tell, or it's nowhere near Vancouver.
export async function lookUp(street: string): Promise<Spot | null> {
  const q = new URLSearchParams({ addressString: street, maxResults: "1", outputSRS: "4326" });
  const res = await fetch(`https://geocoder.api.gov.bc.ca/addresses.json?${q}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`the address finder answered ${res.status}`);
  const [best] = ((await res.json()) as { features?: { geometry: { coordinates: [number, number] }; properties: { score: number; matchPrecision: string; fullAddress: string } }[] }).features ?? [];
  if (!best || best.properties.score < 60 || /^(STREET|LOCALITY|PROVINCE)$/.test(best.properties.matchPrecision)) return null;
  const [lon, lat] = best.geometry.coordinates;
  return kmBetween({ lat, lon }, VANCOUVER) <= FARTHEST ? { lat, lon, name: best.properties.fullAddress } : null;
}

// Anywhere someone types: a neighbourhood, a map link, a point or an address.
export async function findSpot(text: string): Promise<Spot | null> {
  const at = findPlace(text);
  if (at) return kmBetween(at, VANCOUVER) <= FARTHEST ? { ...at, name: /^(https?:|[\d-]+\.)/i.test(text.trim()) ? `${at.lat.toFixed(5)}, ${at.lon.toFixed(5)}` : text.trim() } : null;
  return lookUp(text.trim());
}
