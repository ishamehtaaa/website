import { ownedBoard } from "@/features/scrapbook/server/boards";
import { idParam, readJson, route } from "@/server/http";
import { emptyTrash, listTrash, putBack } from "@/features/scrapbook/server/scrapbook";

type Params = { slug: string };

// What's been removed from a board, newest first. All of this is only for me.
export const GET = route<Params>(async (_req, { slug }) => Response.json(listTrash((await ownedBoard(slug)).id)));

// Put one thing back with POST { id }, or everything without an id.
export const POST = route<Params>(async (req, { slug }) => {
  const board = await ownedBoard(slug);
  const { id } = await readJson(req, 1_000);
  return Response.json(putBack(board.id, id === undefined ? undefined : idParam(String(id))));
});

// Empty it, for good.
export const DELETE = route<Params>(async (_req, { slug }) => {
  emptyTrash((await ownedBoard(slug)).id);
  return Response.json({ ok: true });
});
