import { ownerRoute } from "@/server/auth";
import { idParam, readJson } from "@/server/http";
import { deleteUpdate, editUpdate } from "@/features/posts/server/posts";

export const PUT = ownerRoute<{ id: string }>(async (req, { id }) => {
  editUpdate(idParam(id), await readJson(req));
  return Response.json({ ok: true });
});

export const DELETE = ownerRoute<{ id: string }>(async (_req, { id }) => {
  deleteUpdate(idParam(id));
  return Response.json({ ok: true });
});
