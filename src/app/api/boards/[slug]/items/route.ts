import { findBoard, visibleBoard } from "@/server/boards";
import { clientIp, readJson, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { createItem } from "@/server/scrapbook";

// Add a note, photo or link to a board.
export const POST = route<{ slug: string }>(async (req, { slug }) => {
  const { board, access } = await visibleBoard(findBoard(slug), { edit: true });
  if (!access.owner) rateLimit(`items:${clientIp(req)}`, 30, 10 * 60_000);
  const item = createItem(board.id, await readJson(req));
  return Response.json(item, { status: 201 });
});
