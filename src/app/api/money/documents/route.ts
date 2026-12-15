import { requireOwner } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { importStatement, moneyState } from "@/server/money";

// a statement's rows, parsed in the browser
export const POST = route(async req => {
  await requireOwner();
  const result = importStatement(await readJson(req));
  return Response.json({ ...result, state: moneyState() }, { status: result.added ? 201 : 200 });
});
