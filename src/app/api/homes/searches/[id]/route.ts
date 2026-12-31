import { ownerRoute } from "@/server/auth";
import { changeSearch, dropSearch } from "@/features/homes/server/homes";
import { idParam, readJson } from "@/server/http";

// Gives a kept search another name, or other things to look for.
export const PATCH = ownerRoute<{ id: string }>(async (req, { id }) => Response.json(changeSearch(idParam(id), await readJson(req, 10_000))));

export const DELETE = ownerRoute<{ id: string }>(async (_req, { id }) => {
  dropSearch(idParam(id));
  return Response.json({ ok: true });
});
