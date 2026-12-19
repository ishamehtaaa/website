import { ownerRoute } from "@/server/auth";
import { searchAirports } from "@/server/flights";

// Airports matching a typed city or code: GET ?q=
export const GET = ownerRoute(async req =>
  Response.json(await searchAirports((req.nextUrl.searchParams.get("q") ?? "").slice(0, 60))),
);
