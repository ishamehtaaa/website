import { ownerRoute } from "@/server/auth";
import { markHomes } from "@/features/homes/server/homes";
import { readJson } from "@/server/http";

// Save or hide a home: every posting of it at once.
export const PATCH = ownerRoute(async req => {
  const { ids, mark } = await readJson(req, 10_000);
  markHomes(ids, mark);
  return Response.json({ ok: true });
});
