import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { articleText, readArticle } from "@/features/wiki/server/wiki";

// Read an article and score it with the AI detector: POST { text }.
export const POST = ownerRoute(async req => {
  const text = articleText((await readJson(req, 800_000)).text);
  return Response.json(await readArticle(text, req.signal));
});
