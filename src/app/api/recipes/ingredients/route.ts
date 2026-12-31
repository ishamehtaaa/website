import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { renameIngredient } from "@/features/recipes/server/recipes";

export const POST = ownerRoute(async req => {
  const name = renameIngredient(await readJson(req, 2_000));
  return Response.json({ name });
});
