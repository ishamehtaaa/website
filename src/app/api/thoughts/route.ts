import { requireOwner } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { createThought } from "@/server/thoughts";

export const POST = route(async req => {
  await requireOwner();
  const { slug } = createThought(await readJson(req));
  return Response.json({ slug }, { status: 201 });
});
