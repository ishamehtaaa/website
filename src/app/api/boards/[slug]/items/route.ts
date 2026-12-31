import { findBoard, visibleBoard } from "@/features/scrapbook/server/boards";
import { clientKey, readJson, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { createItem } from "@/features/scrapbook/server/scrapbook";

// Add a note, photo or link to a board.
export const POST = route<{ slug: string }>(async (req, { slug }) => {
  const { board, access } = await visibleBoard(findBoard(slug), { edit: true });
  if (!access.owner) rateLimit(`items:${clientKey(req)}`, 30, 10 * 60_000);
  const item = createItem(board.id, await readJson(req), { capped: !access.owner });
  return Response.json(item, { status: 201 });
});
