import { requireOwner } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { createRecipe } from "@/server/recipes";

export const POST = route(async req => {
  await requireOwner();
  const id = createRecipe(await readJson(req, 750_000));
  return Response.json({ id }, { status: 201 });
});
