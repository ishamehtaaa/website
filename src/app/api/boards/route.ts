import { isVisibility } from "@/lib/types";
import { requireOwner } from "@/server/auth";
import { createBoard, summary } from "@/server/boards";
import { readJson, requiredText, route } from "@/server/http";

// New board: POST { title, visibility? }. New boards are private unless asked.
export const POST = route(async req => {
  await requireOwner();
  const body = await readJson(req, 10_000);
  const title = requiredText(body.title, 60, "a name");
  const board = createBoard(title, isVisibility(body.visibility) ? body.visibility : "private");
  return Response.json(summary(board), { status: 201 });
});
