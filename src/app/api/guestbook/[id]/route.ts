import { ownerRoute } from "@/server/auth";
import { idParam } from "@/server/http";
import { deleteGuestbookNote } from "@/server/home";

export const DELETE = ownerRoute<{ id: string }>(async (_req, { id }) => {
  deleteGuestbookNote(idParam(id));
  return Response.json({ ok: true });
});
