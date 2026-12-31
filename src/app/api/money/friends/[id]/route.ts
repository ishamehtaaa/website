import { ownerRoute } from "@/server/auth";
import { idParam, readJson } from "@/server/http";
import { deleteFriend, moneyState, renameFriend } from "@/features/money/server/money";

export const PATCH = ownerRoute<{ id: string }>(async (req, { id }) => {
  renameFriend(idParam(id), await readJson(req, 10_000));
  return Response.json(moneyState());
});

export const DELETE = ownerRoute<{ id: string }>(async (_req, { id }) => {
  deleteFriend(idParam(id));
  return Response.json(moneyState());
});
