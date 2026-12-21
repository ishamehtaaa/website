import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { createPost } from "@/server/posts";

export const POST = ownerRoute(async req => {
  return Response.json(createPost(await readJson(req)), { status: 201 });
});
