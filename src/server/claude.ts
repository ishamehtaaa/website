import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { HttpError } from "./http";

let client: Anthropic | undefined;
export function anthropic(tool: string) {
  if (!process.env.ANTHROPIC_API_KEY) throw new HttpError(503, `the ${tool} isn't set up (ANTHROPIC_API_KEY is empty)`);
  return (client ??= new Anthropic());
}

export function claudeError(err: unknown, fallback = "something went wrong") {
  if (err instanceof Anthropic.APIError) return `Claude said no (${err.status})`;
  return err instanceof Error ? err.message : fallback;
}
