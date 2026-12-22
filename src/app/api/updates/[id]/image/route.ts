import { isOwner } from "@/server/auth";
import { idParam, notFound, route } from "@/server/http";
import { imageResponse } from "@/server/images";
import { updateImage } from "@/server/posts";

// A project update's picture: as public as its project. The URL carries a
// version, so each one can cache forever.
export const GET = route<{ id: string }>(async (req, { id }) => {
  const image = updateImage(idParam(id));
  if (!image || (!image.published && !(await isOwner()))) throw notFound();
  const version = new URL(req.url).searchParams.get("v") ?? "";
  return imageResponse(req, image, image.published, `"update-${id}-${version.replace(/[^\w:-]/g, "")}"`);
});
