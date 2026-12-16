import { requireOwner } from "@/server/auth";
import { HttpError, readJson, route } from "@/server/http";
import { setRecipeArchived, updateRecipe } from "@/server/recipes";

export const PUT = route<{ id: string }>(async (req, { id }) => {
  await requireOwner();
  updateRecipe(id, await readJson(req, 750_000));
  return Response.json({ ok: true });
});

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await requireOwner();
  const { archived } = await readJson(req, 1000);
  if (typeof archived !== "boolean") throw new HttpError(400, "Expected an archive status.");
  setRecipeArchived(id, archived);
  return Response.json({ ok: true });
});
