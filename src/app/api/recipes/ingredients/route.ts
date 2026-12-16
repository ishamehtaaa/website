import { requireOwner } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { renameIngredient } from "@/server/recipes";

export const POST = route(async req => {
  await requireOwner();
  const name = renameIngredient(await readJson(req, 2_000));
  return Response.json({ name });
});
