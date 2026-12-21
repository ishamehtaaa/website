import Anthropic from "@anthropic-ai/sdk";
import { MODEL, type CallClaude } from "./pipeline.ts";

// The Claude transport for pipeline.ts, shared by the /wiki route and the
// evals so both send exactly the same requests. Streams each call, reporting
// the text so far through onDelta; `signal` cancels it (a visitor who left).
//
// The system prompts (rules and exemplars, a few thousand tokens) are the same
// on every call, so they're cached: a rewrite within 5 minutes of the last,
// and every eval after the first, reads them at a tenth of the price.

export function claudeCaller(client: Anthropic, signal?: AbortSignal): CallClaude {
  return async (system, user, onDelta) => {
    const stream = client.messages.stream(
      {
        model: MODEL,
        max_tokens: 16000,
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: user }],
      },
      { signal },
    );
    let text = "";
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        text += event.delta.text;
        onDelta?.(text);
      }
    }
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") throw new Error("Claude declined to rewrite this");
    if (message.stop_reason === "max_tokens") throw new Error("the rewrite ran out of room; try a shorter text");
    return text;
  };
}
