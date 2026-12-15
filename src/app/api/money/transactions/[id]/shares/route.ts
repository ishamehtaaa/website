import { requireOwner } from "@/server/auth";
import { idParam, readJson, route } from "@/server/http";
import { setShares } from "@/server/money";

// { shares: [{ friendId, amount }] } replaces who owes what for this
// transaction; an empty list unshares it. Answers with its splits.
export const PUT = route<{ id: string }>(async (req, { id }) => {
  await requireOwner();
  return Response.json(setShares(idParam(id), await readJson(req, 50_000)));
});
