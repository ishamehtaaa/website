import { boardById, visibleBoard } from "@/server/boards";
import { idParam, notFound, route } from "@/server/http";
import { findItem, imageBytes } from "@/server/scrapbook";

// A scrapbook photo. Photos never change once added, so they cache forever.
export const GET = route<{ id: string }>(async (req, { id }) => {
  const item = findItem(idParam(id));
  if (!item) throw notFound();
  const { board } = await visibleBoard(boardById(item.boardId));
  const image = imageBytes(item);
  if (!image) throw notFound();

  const headers = {
    "Content-Type": image.mime,
    "Cache-Control": `${board.visibility === "public" ? "public" : "private"}, max-age=31536000, immutable`,
    ETag: `"img-${item.id}"`,
  };
  if (req.headers.get("if-none-match") === headers.ETag) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(image.bytes), { headers });
});
