// The rewrite pipeline (a whole article, two passes a section), shared by the /wiki rewrite route
// (src/server/wiki.ts) and the eval harness (evals/run.ts), so evals exercise
// the exact code the site runs. No fs, no DOM, no Next: the Claude transport
// is injected as `callClaude(system, user, onDelta?) -> Promise<string>`
// (see claude.ts). Plain TypeScript Node runs directly, which is why the
// imports carry their .ts extension.

import { mendRefs, pieces, restore } from "./markup.ts";
import { CRITIC_SYS, SYS } from "./rules.ts";

export const MODEL = "claude-sonnet-5";

export type CallClaude = (system: string, user: string, onDelta?: (soFar: string) => void) => Promise<string>;

// The critic replies with exactly "PASS" when the draft needs no correction;
// anything longer is the corrected text.
const criticPassed = (review: string) => /^PASS\b/.test(review) && review.length < 10;

// The sentences outside quotations that hang together on a semicolon or an em
// dash, which reads as AI however neutral the words are.
export const joined = (text: string) =>
  text
    .replace(/&#?\w+;/g, " ")
    .split(/(?<=[.!?](?:\[\d+\])*)\s+|\n+/)
    .filter(s => /[;—]/.test(s.replace(/[“"][^“”"]*[”"]/g, "")));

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
  let final = draft;
  // A second review only when joined-up sentences survived the first.
  for (let pass = 0; pass < 2 && (pass === 0 || joined(final).length); pass++) {
    const found = joined(final);
    const fix = found.length ? "\n\nThese sentences use a semicolon or an em dash. Split each one:\n" + found.map(f => "- " + f).join("\n") : "";
    const review = (await callClaude(CRITIC_SYS, "Original:\n" + text + "\n\nRewrite:\n" + final + fix)).trim();
    if (!criticPassed(review)) final = review;
  }
  return { final, draft, criticRevised: final !== draft };
}

const AT_ONCE = 3; // sections rewritten at the same time

// A whole article: every run of prose through runPipeline, everything else
// left where it was, and the markup put back (markup.ts).
//   onText(soFar)       the article so far, in order
//   onRun(done, total)  a run of prose finished
export async function rewriteArticle(
  article: string,
  callClaude: CallClaude,
  { onText, onRun }: { onText?: (soFar: string) => void; onRun?: (done: number, total: number) => void } = {},
) {
  const parts = pieces(article);
  const out = parts.map(p => ("keep" in p ? p.keep : null));
  const queue = parts.flatMap((p, i) => ("run" in p ? [{ i, run: p.run }] : []));
  const total = queue.length;
  if (!total) throw new Error("there’s no prose in that to rewrite");
  let done = 0;
  let criticRevised = false;
  const report = () => {
    const end = out.indexOf(null);
    onText?.(out.slice(0, end < 0 ? undefined : end).join(""));
  };
  onRun?.(0, total);
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, total) }, async () => {
      for (let next; (next = queue.shift()); ) {
        const { i, run } = next;
        const show = (text: string) => {
          out[i] = restore(text, run);
          report();
        };
        const result = await runPipeline(run.text, callClaude, { onDraftDelta: show, onDraft: show });
        show(result.final);
        criticRevised ||= result.criticRevised;
        onRun?.(++done, total);
      }
    }),
  );
  return { final: mendRefs(article, out.join("")), criticRevised };
}
