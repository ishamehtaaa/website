import { ownerRoute } from "@/server/auth";
import { idParam, readJson } from "@/server/http";
import { addUpdate } from "@/features/posts/server/posts";

export const POST = ownerRoute<{ id: string }>(async (req, { id }) => {
  return Response.json(addUpdate(idParam(id), await readJson(req)), { status: 201 });
});
