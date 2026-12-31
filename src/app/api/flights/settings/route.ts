import { ownerRoute } from "@/server/auth";
import { loadSettings, saveSettings, type FlightSettings } from "@/features/flights/server/flights";
import { readJson } from "@/server/http";

// Only the sections sent change. The scanner checks what it's sent; a refusal comes back as a 400.
export const GET = ownerRoute(async () => Response.json(await loadSettings()));

export const PUT = ownerRoute(async req => {
  const body = (await readJson(req, 1_000_000)) as Partial<FlightSettings>;
  return Response.json(await saveSettings(body));
});
