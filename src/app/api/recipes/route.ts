import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { createRecipe } from "@/features/recipes/server/recipes";

export const POST = ownerRoute(async req => {
  const id = createRecipe(await readJson(req, 750_000));
  return Response.json({ id }, { status: 201 });
});
