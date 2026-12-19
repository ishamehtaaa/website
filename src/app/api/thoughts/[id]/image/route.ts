import { isOwner } from "@/server/auth";
import { idParam, notFound, route } from "@/server/http";
import { thoughtImage } from "@/server/thoughts";

// A thought's picture. A draft's picture is mine alone, like the draft.
// The URL carries a version, so each one can cache forever.
export const GET = route<{ id: string }>(async (req, { id }) => {
  const image = thoughtImage(idParam(id));
  if (!image || (!image.published && !(await isOwner()))) throw notFound();

  const version = new URL(req.url).searchParams.get("v") ?? "";
  const headers = {
    "Content-Type": image.mime,
    "Cache-Control": `${image.published ? "public" : "private"}, max-age=31536000, immutable`,
    ETag: `"thought-${id}-${version.replace(/[^\w:-]/g, "")}"`,
  };
  if (req.headers.get("if-none-match") === headers.ETag) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(image.bytes), { headers });
});
