import "server-only";
import { claudeError } from "@/server/claude";

// Both wiki tools run several requests at once. Stop the rest when one
// fails, the request disconnects, or the browser cancels the response.
export function wikiStream<Event>(
  task: string,
  signal: AbortSignal,
  run: (send: (event: Event) => void, stop: AbortSignal) => Promise<void>,
) {
  const work = new AbortController();
  const stop = AbortSignal.any([signal, work.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      function send(event: Event | { type: "error"; message: string }) {
        stop.throwIfAborted();
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      }
      try {
        await run(send, stop);
      } catch (err) {
        if (!stop.aborted) {
          console.error(`wiki ${task} failed`, err);
          const message = claudeError(err, `the ${task} failed`);
          send({ type: "error", message });
        }
      } finally {
        if (!work.signal.aborted) controller.close();
        work.abort();
      }
    },
    cancel: () => work.abort(),
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
