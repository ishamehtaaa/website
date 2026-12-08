import { randomToken, requireOwner } from "@/server/auth";
import { findBoard, updateBoard } from "@/server/boards";
import { notFound, route } from "@/server/http";

type Params = { slug: string };

async function ownedBoard(slug: string) {
  await requireOwner();
  const board = findBoard(slug);
  if (!board) throw notFound();
  return board;
}

// Make a fresh view-only link (any older link stops working).
export const POST = route<Params>(async (_req, { slug }) => {
  const board = await ownedBoard(slug);
  const token = randomToken();
  updateBoard(board.id, { shareToken: token });
  return Response.json({ url: `/share/${token}` });
});

// Stop sharing: the link stops working, and so do cookies it already set.
export const DELETE = route<Params>(async (_req, { slug }) => {
  const board = await ownedBoard(slug);
  updateBoard(board.id, { shareToken: null });
  return Response.json({ ok: true });
});
