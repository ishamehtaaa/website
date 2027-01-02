import { viewer } from "@/server/auth";
import { addPlace } from "@/features/homes/server/trips";
import { HttpError, readJson, route } from "@/server/http";

// Somewhere one of us needs to get to: { who, what, place, by }. Friends can
// add theirs too. Only I get told where one is.
export const POST = route(async req => {
  if (!(await viewer())) throw new HttpError(401, "log in first");
  return Response.json(await addPlace(await readJson(req, 10_000)), { status: 201 });
});
