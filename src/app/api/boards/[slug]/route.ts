import type { Board } from "@/db/schema";
import { isVisibility } from "@/lib/types";
import { ownerRoute } from "@/server/auth";
import { findBoard, makeMain, ownedBoard, summary, updateBoard } from "@/server/boards";
import { HttpError, notFound, readJson, requiredText, route } from "@/server/http";
import { deleteBoardAndItems } from "@/server/scrapbook";

type Params = { slug: string };

// Switching the main board is separate from publishing one.
export const PATCH = ownerRoute<Params>(async (req, { slug }) => {
  const body = await readJson(req, 10_000);
  const board = findBoard(slug);
  if (!board) throw notFound();
  if (body.isDefault === true) return Response.json(summary(makeMain(board.id)));
  const changes: Partial<Pick<Board, "title" | "visibility">> = {};
  if (body.title != null) changes.title = requiredText(body.title, 60, "a name");
  if (isVisibility(body.visibility)) {
    if (board.isDefault && body.visibility !== "public") {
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
