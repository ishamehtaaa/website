import { ownerRoute } from "@/server/auth";
import { idParam, readJson } from "@/server/http";
import { deleteExpense, editExpense, moneyState } from "@/features/money/server/money";

// Expenses added by hand: change one ({ date, description, amount, paidBy? })
// or remove it. Both answer with everything.
export const PUT = ownerRoute<{ id: string }>(async (req, { id }) => {
  editExpense(idParam(id), await readJson(req, 10_000));
  return Response.json(moneyState());
});

export const DELETE = ownerRoute<{ id: string }>(async (_req, { id }) => {
  deleteExpense(idParam(id));
  return Response.json(moneyState());
});
