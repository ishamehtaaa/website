import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { createThought } from "@/server/thoughts";

export const POST = ownerRoute(async req => {
  const { slug } = createThought(await readJson(req));
  return Response.json({ slug }, { status: 201 });
});
