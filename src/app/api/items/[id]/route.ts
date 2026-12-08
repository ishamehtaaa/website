import { boardById, visibleBoard } from "@/server/boards";
import { HttpError, idParam, notFound, readJson, route } from "@/server/http";
import { deleteItem, findItem, updateItem } from "@/server/scrapbook";

type Params = { id: string };

// The item, if the caller may change things on its board.
async function editableItem(rawId: string) {
  const item = findItem(idParam(rawId));
  if (!item) throw notFound();
  const { access } = await visibleBoard(boardById(item.boardId));
  if (!access.edit) throw new HttpError(403, "this board is view-only");
  return item;
}

// Move, resize, rotate or restack: PATCH with any of x y scale mx my mscale rotation z.
export const PATCH = route<Params>(async (req, { id }) => {
  const item = await editableItem(id);
  updateItem(item.id, await readJson(req, 10_000));
  return Response.json({ ok: true });
});

export const DELETE = route<Params>(async (_req, { id }) => {
  const item = await editableItem(id);
  deleteItem(item.id);
  return Response.json({ ok: true });
});
