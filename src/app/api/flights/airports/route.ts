import { requireOwner } from "@/server/auth";
import { searchAirports } from "@/server/flights";
import { route } from "@/server/http";

// Airports matching a typed city or code: GET ?q=
export const GET = route(async req => {
  await requireOwner();
  return Response.json(await searchAirports((req.nextUrl.searchParams.get("q") ?? "").slice(0, 60)));
});
