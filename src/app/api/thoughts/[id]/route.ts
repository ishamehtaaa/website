import { requireOwner } from "@/server/auth";
import { idParam, readJson, route } from "@/server/http";
import { deleteThought, updateThought } from "@/server/thoughts";

export const PUT = route<{ id: string }>(async (req, { id }) => {
  await requireOwner();
  const { slug } = updateThought(idParam(id), await readJson(req, 500_000));
  return Response.json({ slug });
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await requireOwner();
  deleteThought(idParam(id));
  return Response.json({ ok: true });
});
