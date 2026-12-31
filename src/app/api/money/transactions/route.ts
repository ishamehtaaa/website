import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { addExpense, moneyState } from "@/features/money/server/money";

// { date, description, amount, paidBy? }: an expense added by hand; answers
// with everything
export const POST = ownerRoute(async req => {
  addExpense(await readJson(req, 10_000));
  return Response.json(moneyState(), { status: 201 });
});
