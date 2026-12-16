import { requireOwner } from "@/server/auth";
import { idParam, route } from "@/server/http";
import { unlinkPayment } from "@/server/money";

// this transfer didn't pay anything back after all: what it settled is open
// again; answers with every split
export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await requireOwner();
  return Response.json(unlinkPayment(idParam(id)));
});
