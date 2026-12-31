import { ownerRoute } from "@/server/auth";
import { idParam, readJson } from "@/server/http";
import { moneyState, redescribe } from "@/features/money/server/money";

// { columns: string[] }: which columns of each statement record make up the
// description; answers with everything
export const PUT = ownerRoute<{ id: string }>(async (req, { id }) => {
  redescribe(idParam(id), await readJson(req, 10_000));
  return Response.json(moneyState());
});
