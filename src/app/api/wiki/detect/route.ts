import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { detect, draftText } from "@/server/wiki";

// Score a draft with the AI detector: POST { text }.
export const POST = ownerRoute(async req => {
  const text = draftText((await readJson(req, 200_000)).text);
  return Response.json(await detect(text));
});
