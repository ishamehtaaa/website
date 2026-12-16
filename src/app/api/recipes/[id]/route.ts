import { requireOwner } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { updateRecipe } from "@/server/recipes";

export const PUT = route<{ id: string }>(async (req, { id }) => {
  await requireOwner();
  updateRecipe(id, await readJson(req, 750_000));
  return Response.json({ ok: true });
});
