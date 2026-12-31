import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { importStatement, moneyState } from "@/features/money/server/money";

// a statement's rows, parsed in the browser
export const POST = ownerRoute(async req => {
  const result = importStatement(await readJson(req));
  return Response.json({ ...result, state: moneyState() }, { status: result.added ? 201 : 200 });
});
