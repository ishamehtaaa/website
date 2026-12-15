import { requireOwner } from "@/server/auth";
import { idParam, route } from "@/server/http";
import { settleUp } from "@/server/money";

// everything this friend owes is paid back; answers with every split
export const POST = route<{ id: string }>(async (_req, { id }) => {
  await requireOwner();
  return Response.json(settleUp(idParam(id)));
});
