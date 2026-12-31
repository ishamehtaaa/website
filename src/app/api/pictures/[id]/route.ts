import { isOwner } from "@/server/auth";
import { idParam, notFound, route } from "@/server/http";
import { imageResponse } from "@/server/images";
import { pictureBytes } from "@/features/posts/server/posts";

// A picture on a post or an update: as public as its post, and mine alone
// until it's on one. A picture never changes, so it can cache forever.
export const GET = route<{ id: string }>(async (req, { id }) => {
  const picture = pictureBytes(idParam(id));
  if (!picture || (!picture.published && !(await isOwner()))) throw notFound();
  return imageResponse(req, picture, picture.published, `"picture-${idParam(id)}"`);
});
