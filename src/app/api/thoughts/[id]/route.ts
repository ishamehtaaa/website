import { ownerRoute } from "@/server/auth";
import { idParam, readJson } from "@/server/http";
import { deleteThought, updateThought } from "@/server/thoughts";

export const PUT = ownerRoute<{ id: string }>(async (req, { id }) => {
  const { slug } = updateThought(idParam(id), await readJson(req));
  return Response.json({ slug });
});

export const DELETE = ownerRoute<{ id: string }>(async (_req, { id }) => {
  deleteThought(idParam(id));
  return Response.json({ ok: true });
});
