import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { articleText, rewriteStream } from "@/server/wiki";

// Rewrite an article as neutral: POST { text }. Answers with a stream of
// newline-delimited JSON events (see RewriteEvent in server/wiki.ts).
export const POST = ownerRoute(async req => {
  const text = articleText((await readJson(req, 800_000)).text);
  return new Response(rewriteStream(text, req.signal), {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
});
