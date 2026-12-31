import { ownerRoute } from "@/server/auth";
import { idParam, readJson } from "@/server/http";
import { settleUp } from "@/features/money/server/money";

// { splitIds?, paidWith? }: they paid back those (or everything), maybe with
// that transfer; answers with every split
export const POST = ownerRoute<{ id: string }>(async (req, { id }) =>
  Response.json(settleUp(idParam(id), await readJson(req, 100_000))),
);
