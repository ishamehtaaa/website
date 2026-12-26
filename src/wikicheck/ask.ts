import Anthropic from "@anthropic-ai/sdk";
import { NoAnswer, type Ask } from "./types.ts";

// Claude, for the site and the evals. The rules are the same on every call, so
// they're cached. A declined question goes to the model Anthropic recommends
// instead (fallbacks), since sources can be about anything.

export const MODEL = "claude-opus-5-6";
export type Spend = { calls: number; input: number; cached: number; output: number };

export function claudeAsk(client: Anthropic, signal?: AbortSignal, spend?: Spend): Ask {
  return async (system, user, schema) => {
    const message = await client.beta.messages.create(
      {
        model: MODEL,
        max_tokens: 8000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        output_config: { effort: "medium", format: { type: "json_schema", schema: schema as Record<string, unknown> } },
        messages: [{ role: "user", content: user }],
      },
      { signal },
    );
    if (spend) {
      spend.calls++;
      spend.input += message.usage.input_tokens + (message.usage.cache_creation_input_tokens ?? 0);
      spend.cached += message.usage.cache_read_input_tokens ?? 0;
      spend.output += message.usage.output_tokens;
    }
    if (message.stop_reason !== "end_turn") throw new NoAnswer(message.stop_reason ?? "no reason given");
    try {
      return JSON.parse(message.content.flatMap(b => (b.type === "text" ? [b.text] : [])).join(""));
    } catch {
      throw new NoAnswer("not JSON");
    }
  };
}
