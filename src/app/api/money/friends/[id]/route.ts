import { requireOwner } from "@/server/auth";
import { idParam, route } from "@/server/http";
import { deleteFriend, moneyState } from "@/server/money";

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await requireOwner();
  deleteFriend(idParam(id));
  return Response.json(moneyState());
});
