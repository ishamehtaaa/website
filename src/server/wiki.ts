import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { claudeCaller } from "@/wiki/claude";
import { runPipeline } from "@/wiki/pipeline";
import { HttpError } from "./http";

// The wiki rewriter's server half. Only owner routes call these: the browser
// never sees the API key, the prompts or the model, only the text it sent and
// the rewrite. The AI detector (wikidetect, from ../wiki-rewrite) is its own
// service on the private network, at WIKIDETECT_URL.

const MAX_TEXT = 40_000; // characters; a long article, not a book

// The draft from a request body: some text, refused (never cut) when too long.
export function draftText(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new HttpError(400, "paste some text first");
  if (text.length > MAX_TEXT) throw new HttpError(413, `that's ${text.length.toLocaleString()} characters; the limit is ${MAX_TEXT.toLocaleString()}`);
  return text;
}

let client: Anthropic | undefined;
function anthropic() {
  if (!process.env.ANTHROPIC_API_KEY) throw new HttpError(503, "the rewriter isn't set up (ANTHROPIC_API_KEY is empty)");
  return (client ??= new Anthropic());
}

// What the rewrite stream sends, one JSON object per line.
export type RewriteEvent =
  | { type: "delta"; text: string } // the first pass so far
  | { type: "draft"; text: string } // first pass done, review starting
  | { type: "done"; final: string; criticRevised: boolean }
  | { type: "error"; message: string };

// Runs the two-pass rewrite, streaming progress as newline-delimited JSON.
// Stops (and stops paying) as soon as `signal` fires.
export function rewriteStream(text: string, signal: AbortSignal): ReadableStream<Uint8Array> {
  const callClaude = claudeCaller(anthropic(), signal);
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      const send = (event: RewriteEvent) => {
        if (signal.aborted) throw signal.reason;
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        const { final, criticRevised } = await runPipeline(text, callClaude, {
          onDraftDelta: partial => send({ type: "delta", text: partial }),
          onDraft: draft => send({ type: "draft", text: draft }),
        });
        send({ type: "done", final, criticRevised });
      } catch (err) {
        if (!signal.aborted) {
          console.error("wiki rewrite failed:", err);
          const message = err instanceof Anthropic.APIError ? `Claude said no (${err.status})` : err instanceof Error ? err.message : "the rewrite failed";
          send({ type: "error", message });
        }
      } finally {
        try {
          controller.close();
        } catch {
          // the visitor already went
        }
      }
    },
  });
}

// The detector's verdict on `text`, passed through as it answered.
export async function detect(text: string): Promise<unknown> {
  const url = process.env.WIKIDETECT_URL || "http://127.0.0.1:8756";
  let res: Response;
  try {
    res = await fetch(`${url}/detect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new HttpError(503, "the AI detector isn't running");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new HttpError(503, body?.error || `the AI detector answered ${res.status}`);
  return body;
}
