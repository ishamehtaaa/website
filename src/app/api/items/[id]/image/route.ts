import { boardById, visibleBoard } from "@/features/scrapbook/server/boards";
import { idParam, notFound, route } from "@/server/http";
import { imageBytes, imageResponse } from "@/server/images";
import { cropKey } from "@/features/scrapbook/server/photo-crop";
import { findItem, photoData } from "@/features/scrapbook/server/scrapbook";

// A saved crop has its own cache key. Only the owner can load the original.
// One in the trash is only there for me.
export const GET = route<{ id: string }>(async (req, { id }) => {
  const item = findItem(idParam(id), { trashed: true });
  if (!item) throw notFound();
  const { board, access } = await visibleBoard(boardById(item.boardId));
  if (item.deletedAt && !access.owner) throw notFound();
  const original = req.nextUrl.searchParams.has("original");
  if (original && !access.owner) throw notFound();
  const image = imageBytes(photoData(item.id, original));
  if (!image) throw notFound();
  const version = cropKey(item.crop);
  const res = imageResponse(req, image, board.visibility === "public" && !item.deletedAt && !original,
    `"img-${item.id}-${original ? "original" : version}"`);
  if (original || (req.nextUrl.searchParams.get("crop") ?? "") !== version) {
    res.headers.set("Cache-Control", "private, no-store");
  }
  return res;
});
