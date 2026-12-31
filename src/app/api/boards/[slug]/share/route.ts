import { randomToken } from "@/server/auth";
import { ownedBoard, updateBoard } from "@/features/scrapbook/server/boards";
import { route } from "@/server/http";

type Params = { slug: string };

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
