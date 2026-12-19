import { requireOwner } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { detect, draftText } from "@/server/wiki";

// Score a draft with the AI detector: POST { text }.
export const POST = route(async req => {
  await requireOwner();
  const text = draftText((await readJson(req, 200_000)).text);
  return Response.json(await detect(text));
});
