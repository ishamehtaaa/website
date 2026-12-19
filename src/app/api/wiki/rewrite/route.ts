import { requireOwner } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { draftText, rewriteStream } from "@/server/wiki";

// Rewrite a draft as neutral: POST { text }. Answers with a stream of
// newline-delimited JSON events (see RewriteEvent in server/wiki.ts).
export const POST = route(async req => {
  await requireOwner();
  const text = draftText((await readJson(req, 200_000)).text);
  return new Response(rewriteStream(text, req.signal), {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
});
