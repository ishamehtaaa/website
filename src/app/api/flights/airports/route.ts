import { requireOwner } from "@/server/auth";
import { ScannerError, searchAirports } from "@/server/flights";
import { HttpError, route } from "@/server/http";

export const GET = route(async (req) => {
  await requireOwner();
  const q = req.nextUrl.searchParams.get("q") ?? "";
  try {
    return Response.json(await searchAirports(q.slice(0, 60)));
  } catch (e) {
    throw e instanceof ScannerError ? new HttpError(e.status, e.message) : e;
  }
});
