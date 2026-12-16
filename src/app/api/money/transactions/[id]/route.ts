import { requireOwner } from "@/server/auth";
import { idParam, readJson, route } from "@/server/http";
import { deleteExpense, editExpense, moneyState } from "@/server/money";

// Expenses added by hand: change one ({ date, description, amount, paidBy? })
// or remove it. Both answer with everything.
export const PUT = route<{ id: string }>(async (req, { id }) => {
  await requireOwner();
  editExpense(idParam(id), await readJson(req, 10_000));
  return Response.json(moneyState());
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await requireOwner();
  deleteExpense(idParam(id));
  return Response.json(moneyState());
});
