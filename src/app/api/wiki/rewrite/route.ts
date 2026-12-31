import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { articleText, rewriteStream } from "@/features/wiki/server/wiki";

// Rewrite an article as neutral: POST { text }. Answers with a stream of
// newline-delimited JSON events (see RewriteEvent in features/wiki/server/wiki.ts).
export const POST = ownerRoute(async req => {
  const text = articleText((await readJson(req, 800_000)).text);
  return rewriteStream(text, req.signal);
});
