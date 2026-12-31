import { ownerRoute } from "@/server/auth";
import { HttpError, readJson } from "@/server/http";
import { setRecipeArchived, updateRecipe } from "@/features/recipes/server/recipes";

export const PUT = ownerRoute<{ id: string }>(async (req, { id }) => {
  updateRecipe(id, await readJson(req, 750_000));
  return Response.json({ ok: true });
});

export const PATCH = ownerRoute<{ id: string }>(async (req, { id }) => {
  const { archived } = await readJson(req, 1000);
  if (typeof archived !== "boolean") throw new HttpError(400, "Expected an archive status.");
  setRecipeArchived(id, archived);
  return Response.json({ ok: true });
});
