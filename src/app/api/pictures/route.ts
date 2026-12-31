import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { addPicture } from "@/features/posts/server/posts";

// A picture picked in an editor, sent on its own as soon as it's picked, so
// saving a post with lots of them stays small. Saving the post attaches it.
export const POST = ownerRoute(async req => {
  return Response.json(addPicture((await readJson(req)).image), { status: 201 });
});
