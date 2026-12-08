import { requireOwner } from "@/server/auth";
import { idParam, route } from "@/server/http";
import { deleteGuestbookNote } from "@/server/home";

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await requireOwner();
  deleteGuestbookNote(idParam(id));
  return Response.json({ ok: true });
});
