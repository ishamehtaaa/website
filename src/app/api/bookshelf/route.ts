import { requireOwner } from "@/server/auth";
import { createBook } from "@/server/bookshelf";
import { readJson, route } from "@/server/http";

export const POST = route(async req => {
  await requireOwner();
  return Response.json(createBook(await readJson(req, 100_000)), { status: 201 });
});
