import type { Board } from "@/db/schema";
import { requireOwner } from "@/server/auth";
import { findBoard, summary, updateBoard } from "@/server/boards";
import { HttpError, notFound, readJson, requiredText, route } from "@/server/http";
import { deleteBoardAndItems } from "@/server/scrapbook";

type Params = { slug: string };

async function ownedBoard(slug: string) {
  await requireOwner();
  const board = findBoard(slug);
  if (!board) throw notFound();
  return board;
}

// Rename or change visibility: PATCH { title?, visibility? }.
export const PATCH = route<Params>(async (req, { slug }) => {
  const board = await ownedBoard(slug);
  const body = await readJson(req, 10_000);
  const changes: Partial<Pick<Board, "title" | "visibility">> = {};
  if (body.title != null) changes.title = requiredText(body.title, 60, "a name");
  if (body.visibility === "public" || body.visibility === "private") {
    if (board.isDefault && body.visibility === "private") {
      throw new HttpError(400, "the main scrapbook stays public");
    }
    changes.visibility = body.visibility;
  }
  return Response.json(summary(Object.keys(changes).length ? updateBoard(board.id, changes) : board));
});

export const DELETE = route<Params>(async (_req, { slug }) => {
  const board = await ownedBoard(slug);
  if (board.isDefault) throw new HttpError(400, "the main scrapbook can't be deleted");
  deleteBoardAndItems(board.id);
  return Response.json({ ok: true });
});
