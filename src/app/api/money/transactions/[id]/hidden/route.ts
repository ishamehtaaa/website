import { requireOwner } from "@/server/auth";
import { idParam, readJson, route } from "@/server/http";
import { setHidden } from "@/server/money";

// { hidden: true | false }; answers with the transaction
export const PUT = route<{ id: string }>(async (req, { id }) => {
  await requireOwner();
  return Response.json(setHidden(idParam(id), await readJson(req, 1_000)));
});
