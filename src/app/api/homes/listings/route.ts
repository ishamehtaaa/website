import { ownerRoute } from "@/server/auth";
import { markHomes } from "@/features/homes/server/homes";
import { readJson } from "@/server/http";

// Save a home, hide it, or say I've been there: every posting of it at once.
export const PATCH = ownerRoute(async req => {
  const { ids, mark, been } = await readJson(req, 10_000);
  markHomes(ids, { mark, been });
  return Response.json({ ok: true });
});
