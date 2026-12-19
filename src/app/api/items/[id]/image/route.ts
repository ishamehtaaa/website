import { boardById, visibleBoard } from "@/server/boards";
import { idParam, notFound, route } from "@/server/http";
import { imageBytes, imageResponse } from "@/server/images";
import { findItem } from "@/server/scrapbook";

// A scrapbook photo. Photos never change once added, so they cache forever.
export const GET = route<{ id: string }>(async (req, { id }) => {
  const item = findItem(idParam(id));
  if (!item) throw notFound();
  const { board } = await visibleBoard(boardById(item.boardId));
  const image = item.type === "image" ? imageBytes(item.content) : null;
  if (!image) throw notFound();
  return imageResponse(req, image, board.visibility === "public", `"img-${item.id}"`);
});
