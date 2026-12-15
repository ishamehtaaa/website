import { requireOwner } from "@/server/auth";
import { idParam, route } from "@/server/http";
import { deleteDocument, moneyState } from "@/server/money";

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await requireOwner();
  deleteDocument(idParam(id));
  return Response.json(moneyState());
});
