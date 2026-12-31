import { requireOwner, viewer } from "@/server/auth";
import { markHomes } from "@/features/homes/server/homes";
import { HttpError, readJson, route } from "@/server/http";

// Save a home, hide it, or say someone's been there: every posting of it at
// once. Friends can only do the last.
export const PATCH = route(async req => {
  if (!(await viewer())) throw new HttpError(401, "log in first");
  const { ids, mark, been } = await readJson(req, 10_000);
  if (mark !== undefined) await requireOwner();
  markHomes(ids, { mark, been });
  return Response.json({ ok: true });
});
