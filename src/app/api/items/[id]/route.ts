import { requireOwner } from "@/server/auth";
import { boardById, visibleBoard } from "@/server/boards";
import { idParam, notFound, readJson, route } from "@/server/http";
import { deleteItem, editItem, findItem, updateItem } from "@/server/scrapbook";

type Params = { id: string };

// The item, if the caller may change things on its board.
async function editableItem(rawId: string) {
  const item = findItem(idParam(rawId));
  if (!item) throw notFound();
  await visibleBoard(boardById(item.boardId), { edit: true });
  return item;
}

// Move, resize, rotate or restack: PATCH with any of x y scale mx my mscale rotation z.
// With content or caption it changes what the item says, which only I can do.
export const PATCH = route<Params>(async (req, { id }) => {
  const item = await editableItem(id);
  const body = await readJson(req, 10_000);
  if (body.content !== undefined || body.caption !== undefined) {
    await requireOwner();
    editItem(item, body);
  }
  updateItem(item.id, body);
  return Response.json({ ok: true });
});

export const DELETE = route<Params>(async (_req, { id }) => {
  const item = await editableItem(id);
  deleteItem(item.id);
  return Response.json({ ok: true });
});
