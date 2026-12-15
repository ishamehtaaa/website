import { requireOwner } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { addFriend } from "@/server/money";

export const POST = route(async req => {
  await requireOwner();
  return Response.json(addFriend(await readJson(req, 10_000)), { status: 201 });
});
