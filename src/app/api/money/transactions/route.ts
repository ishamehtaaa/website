import { requireOwner } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { addExpense, moneyState } from "@/server/money";

// { date, description, amount, paidBy? }: an expense added by hand; answers
// with everything
export const POST = route(async req => {
  await requireOwner();
  addExpense(await readJson(req, 10_000));
  return Response.json(moneyState(), { status: 201 });
});
