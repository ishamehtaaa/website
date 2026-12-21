import { isOwner } from "@/server/auth";
import { idParam, notFound, route } from "@/server/http";
import { imageResponse } from "@/server/images";
import { postImage } from "@/server/posts";

// A post's picture. A draft's picture is mine alone, like the draft.
// The URL carries a version, so each one can cache forever.
export const GET = route<{ id: string }>(async (req, { id }) => {
  const image = postImage(idParam(id));
  if (!image || (!image.published && !(await isOwner()))) throw notFound();
  const version = new URL(req.url).searchParams.get("v") ?? "";
  return imageResponse(req, image, image.published, `"post-${id}-${version.replace(/[^\w:-]/g, "")}"`);
});
