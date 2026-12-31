import { isVisibility } from "@/lib/types";
import { ownerRoute } from "@/server/auth";
import { createBoard, summary } from "@/features/scrapbook/server/boards";
import { readJson, requiredText } from "@/server/http";

// New board: POST { title, visibility? }. New boards are private unless asked.
export const POST = ownerRoute(async req => {
  const body = await readJson(req, 10_000);
  const title = requiredText(body.title, 60, "a name");
  const board = createBoard(title, isVisibility(body.visibility) ? body.visibility : "private");
  return Response.json(summary(board), { status: 201 });
});
