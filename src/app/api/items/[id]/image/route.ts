import { boardById, visibleBoard } from "@/server/boards";
import { idParam, notFound, route } from "@/server/http";
import { imageBytes, imageResponse } from "@/server/images";
import { findItem } from "@/server/scrapbook";

// A scrapbook photo. Photos never change once added, so they cache forever.
// One in the trash is only there for me.
export const GET = route<{ id: string }>(async (req, { id }) => {
  const item = findItem(idParam(id), { trashed: true });
  if (!item) throw notFound();
  const { board, access } = await visibleBoard(boardById(item.boardId));
  if (item.deletedAt && !access.owner) throw notFound();
  const image = item.type === "image" ? imageBytes(item.content) : null;
  if (!image) throw notFound();
  return imageResponse(req, image, board.visibility === "public" && !item.deletedAt, `"img-${item.id}"`);
});
