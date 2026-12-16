import { requireOwner } from "@/server/auth";
import { idParam, readJson, route } from "@/server/http";
import { settleUp } from "@/server/money";

// { splitIds?, paidWith? }: they paid back those (or everything), maybe with
// that transfer; answers with every split
export const POST = route<{ id: string }>(async (req, { id }) => {
  await requireOwner();
  return Response.json(settleUp(idParam(id), await readJson(req, 100_000)));
});
