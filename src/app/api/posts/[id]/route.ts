import { ownerRoute } from "@/server/auth";
import { idParam, readJson } from "@/server/http";
import { deletePost, updatePost } from "@/features/posts/server/posts";

export const PUT = ownerRoute<{ id: string }>(async (req, { id }) => {
  return Response.json(updatePost(idParam(id), await readJson(req)));
});

export const DELETE = ownerRoute<{ id: string }>(async (_req, { id }) => {
  deletePost(idParam(id));
  return Response.json({ ok: true });
});
