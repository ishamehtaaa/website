import { ownerRoute } from "@/server/auth";
import { idParam, readJson } from "@/server/http";
import { setHidden } from "@/features/money/server/money";

// { hidden: true | false }; answers with the transaction
export const PUT = ownerRoute<{ id: string }>(async (req, { id }) =>
  Response.json(setHidden(idParam(id), await readJson(req, 1_000))),
);
