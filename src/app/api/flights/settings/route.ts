import { requireOwner } from "@/server/auth";
import { loadSettings, saveSettings, type FlightSettings } from "@/server/flights";
import { readJson, route } from "@/server/http";

// The scanner checks what it's sent; a refusal comes back as a 400.
export const GET = route(async () => {
  await requireOwner();
  return Response.json(await loadSettings());
});

export const PUT = route(async req => {
  await requireOwner();
  const body = (await readJson(req, 1_000_000)) as unknown as FlightSettings;
  return Response.json(await saveSettings(body));
});
