import { ownerRoute } from "@/server/auth";
import { idParam, readJson } from "@/server/http";
import { setShares } from "@/features/money/server/money";

// { shares: [{ friendId, amount }] } replaces who owes what for this
// transaction; an empty list unshares it. Answers with its splits.
export const PUT = ownerRoute<{ id: string }>(async (req, { id }) =>
  Response.json(setShares(idParam(id), await readJson(req, 50_000))),
);
