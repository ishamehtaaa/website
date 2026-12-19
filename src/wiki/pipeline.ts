// The two-pass rewrite pipeline, shared verbatim by the /wiki rewrite route
// (src/server/wiki.ts) and the eval harness (evals/run.ts), so evals exercise
// the exact code the site runs. No fs, no DOM, no Next: the Claude transport
// is injected as `callClaude(system, user, onDelta?) -> Promise<string>`
// (see claude.ts). Plain TypeScript Node runs directly, which is why the
// imports carry their .ts extension.

import { CRITIC_SYS, SYS } from "./rules.ts";

export const MODEL = "claude-sonnet-5";

export type CallClaude = (system: string, user: string, onDelta?: (soFar: string) => void) => Promise<string>;

// The critic replies with exactly "PASS" when the draft needs no correction;
// anything longer is the corrected text.
export const criticPassed = (review: string) => /^PASS\b/.test(review) && review.length < 10;

// Runs rewrite then critic review. Callbacks may throw to abort (the route
// uses this to stop a run whose visitor has gone, before paying for the
// second call).
//   onDraftDelta(partial) — streaming progress on the first pass
//   onDraft(draft)        — first pass complete, review beginning
export async function runPipeline(
  text: string,
  callClaude: CallClaude,
  { onDraftDelta, onDraft }: { onDraftDelta?: (partial: string) => void; onDraft?: (draft: string) => void } = {},
) {
  const draft = (await callClaude(SYS, "Text:\n" + text, onDraftDelta)).trim();
  onDraft?.(draft);
  const review = (await callClaude(CRITIC_SYS, "Original:\n" + text + "\n\nRewrite:\n" + draft)).trim();
  const passed = criticPassed(review);
  return { final: passed ? draft : review, draft, review, criticRevised: !passed };
}
