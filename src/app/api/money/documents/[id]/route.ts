import { ownerRoute } from "@/server/auth";
import { idParam } from "@/server/http";
import { deleteDocument, moneyState } from "@/features/money/server/money";

export const DELETE = ownerRoute<{ id: string }>(async (_req, { id }) => {
  deleteDocument(idParam(id));
  return Response.json(moneyState());
});
