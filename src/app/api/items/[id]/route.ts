import { requireOwner } from "@/server/auth";
import { boardById, visibleBoard } from "@/server/boards";
import { clientKey, idParam, notFound, readJson, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { editItem, findItem, trashItem, updateItem } from "@/server/scrapbook";

type Params = { id: string };

// The item, if the caller may change things on its board.
async function editableItem(rawId: string) {
  const item = findItem(idParam(rawId));
  if (!item) throw notFound();
  const { access } = await visibleBoard(boardById(item.boardId), { edit: true });
  return { item, access };
}

// Move, resize, rotate or restack: PATCH with any of x y scale mx my mscale rotation z.
// With content or caption it changes what the item says, which only I can do.
export const PATCH = route<Params>(async (req, { id }) => {
  const { item, access } = await editableItem(id);
  // each arrow key press on an item is a move, so this leaves room for a lot
  if (!access.owner) rateLimit(`move:${clientKey(req)}`, 300, 10 * 60_000);
  const body = await readJson(req, 10_000);
  if (body.content !== undefined || body.caption !== undefined || body.crop !== undefined) {
    await requireOwner();
    const saved = await editItem(item, body);
    updateItem(item.id, body);
    return Response.json({ ok: true, content: saved.content, caption: saved.caption, crop: saved.crop });
  }
  updateItem(item.id, body);
  return Response.json({ ok: true });
});

// Off the board and into the trash, where I can put it back
// (api/boards/[slug]/trash).
export const DELETE = route<Params>(async (req, { id }) => {
  const { item, access } = await editableItem(id);
  if (!access.owner) rateLimit(`remove:${clientKey(req)}`, 10, 10 * 60_000);
  trashItem(item.id);
  return Response.json({ ok: true });
});
