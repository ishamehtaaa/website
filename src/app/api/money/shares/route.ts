import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { setManyShares } from "@/features/money/server/money";

// { transactions: [{ id, shares: [{ friendId, amount }] }] } splits several at
// once. Answers with all their splits.
export const PUT = ownerRoute(async req => Response.json(setManyShares(await readJson(req, 500_000))));
