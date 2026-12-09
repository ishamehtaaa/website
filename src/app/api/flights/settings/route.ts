import { requireOwner } from "@/server/auth";
import { loadSettings, saveSettings, ScannerError, type FlightSettings } from "@/server/flights";
import { HttpError, readJson, route } from "@/server/http";

const asHttp = (e: unknown) => (e instanceof ScannerError ? new HttpError(e.status, e.message) : e);

export const GET = route(async () => {
  await requireOwner();
  return Response.json(await loadSettings().catch((e) => Promise.reject(asHttp(e))));
});

export const PUT = route(async (req) => {
  await requireOwner();
  const body = (await readJson(req, 1_000_000)) as unknown as FlightSettings;
  return Response.json(await saveSettings(body).catch((e) => Promise.reject(asHttp(e))));
});
