import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { askedFor, sourcesStream } from "@/server/wikicheck";

// Check an article's or a document's citations: POST { text, kind } or
// { title }, with `skip`, the ids of claims already checked, to carry on.
// Answers with a stream of newline-delimited JSON events (see CheckEvent in
// server/wikicheck.ts).
export const POST = ownerRoute(async req => {
  const body = await readJson(req, 5_000_000);
  const skip = new Set(Array.isArray(body.skip) ? body.skip.map(String) : []);
  return new Response(sourcesStream(await askedFor(body, req.signal), skip, req.signal), {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
});
