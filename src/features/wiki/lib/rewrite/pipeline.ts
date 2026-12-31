// The rewrite pipeline, shared by the /wiki rewrite route
// (src/features/wiki/server/wiki.ts) and the eval harness (evals/run.ts), so evals exercise
// the exact code the site runs. No fs, no DOM, no Next: the Claude transport
// is injected as `callClaude(system, user, onDelta?) -> Promise<string>`
// (see claude.ts). Plain TypeScript Node runs directly, which is why the
// imports carry their .ts extension.

import { applyEdits, dropEmptySections, mendRefs, pieces, restore, type Edit, type Run } from "./markup.ts";
import { CRITIC_SYS, EDIT_SYS, SYS } from "./rules.ts";

export const MODEL = "claude-sonnet-5";

export type CallClaude = (system: string, user: string, onDelta?: (soFar: string) => void) => Promise<string>;

// The critic replies with exactly "PASS" when the draft needs no correction;
// anything longer is the corrected text.
const removed = (reply: string) => /^REMOVE\W*$/.test(reply);
const criticPassed = (review: string) => /^PASS\b/.test(review) && review.length < 10;

// The sentences outside quotations that hang together on a semicolon or an em
// dash, which reads as AI however neutral the words are.
export const joined = (text: string) =>
  text
    .replace(/&#?\w+;/g, " ")
    .split(/(?<=[.!?](?:\[\d+\])*)\s+|\n+/)
    .filter(s => /[;—]/.test(s.replace(/[“"][^“”"]*[”"]/g, "")));

// For AI text: runs the cut, then a critic review. "" when nothing is worth
// keeping. Callbacks may throw to abort (the route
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
  if (removed(draft)) return { final: "", draft, criticRevised: false };
  onDraft?.(draft);
  let final = draft;
  // A second review only when joined-up sentences survived the first.
  for (let pass = 0; pass < 2 && (pass === 0 || joined(final).length); pass++) {
    const found = joined(final);
    const fix = found.length ? "\n\nThese sentences use a semicolon or an em dash. Split each one:\n" + found.map(f => "- " + f).join("\n") : "";
    const review = (await callClaude(CRITIC_SYS, "Original:\n" + text + "\n\nRewrite:\n" + final + fix)).trim();
    if (removed(review)) return { final: "", draft, criticRevised: true };
    if (!criticPassed(review)) final = review;
  }
  return { final, draft, criticRevised: final !== draft };
}

const AT_ONCE = 3; // sections rewritten at the same time

// The sentences to change in text a person probably wrote.
async function findEdits(run: Run, callClaude: CallClaude): Promise<Edit[]> {
  const reply = await callClaude(EDIT_SYS, "Text:\n" + run.text);
  try {
    const edits: unknown = JSON.parse(reply.slice(reply.indexOf("["), reply.lastIndexOf("]") + 1));
    if (!Array.isArray(edits)) throw new Error();
    return edits.filter((e): e is Edit => typeof e?.find === "string" && typeof e?.replace === "string");
  } catch {
    throw new Error("Claude’s edits didn’t make sense, so try again");
  }
}

// A whole article. Paragraphs that are AI are cut right down or removed. The
// rest keep every word, but for sentences with a real problem. Headings,
// tables and so on stay, and the markup goes back where it was (markup.ts).
//   isAI(paragraph)     what the detector made of a paragraph
//   onText(soFar)       the article so far, in order
//   onRun(done, total)  a run of prose finished
export async function rewriteArticle(
  article: string,
  callClaude: CallClaude,
  { isAI, onText, onRun }: { isAI: (paragraph: string) => boolean; onText?: (soFar: string) => void; onRun?: (done: number, total: number) => void },
) {
  const parts = pieces(article, isAI);
  const out = parts.map(p => ("keep" in p ? p.keep : p.run.ai ? null : applyEdits(p.run, [])));
  const queue = parts.flatMap((p, i) => ("run" in p ? [{ i, run: p.run }] : []));
  const total = queue.length;
  if (!total) throw new Error("there’s no prose in that to rewrite");
  let done = 0;
  let criticRevised = false;
  let emptied = false;
  const report = () => {
    const end = out.indexOf(null);
    onText?.(out.slice(0, end < 0 ? undefined : end).join(""));
  };
  onRun?.(0, total);
  report();
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, total) }, async () => {
      for (let next; (next = queue.shift()); ) {
        const { i, run } = next;
        if (run.ai) {
          const show = (text: string) => {
            out[i] = restore(text, run);
            report();
          };
          const result = await runPipeline(run.text, callClaude, { onDraftDelta: show, onDraft: show });
          show(result.final);
          emptied ||= !result.final;
          criticRevised ||= result.criticRevised;
        } else {
          out[i] = applyEdits(run, await findEdits(run, callClaude));
          report();
        }
        onRun?.(++done, total);
      }
    }),
  );
  const final = mendRefs(article, out.join(""));
  return { final: emptied ? dropEmptySections(final).replace(/\n{3,}/g, "\n\n") : final, criticRevised };
}
