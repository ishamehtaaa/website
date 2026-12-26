// Scores the checker on real claims whose answer is known, through the same
// code the site runs. Usage:
//   npm run wikicheck:evals -- cases.jsonl            # asks Claude (ANTHROPIC_API_KEY, in .env)
//   npm run wikicheck:evals -- cases.jsonl --queue=dir  # no key: writes each question to dir/ask, reads dir/answers
//   npm run wikicheck:evals -- cases.jsonl --verbose  # shows each miss and false alarm
//
// With --queue, run it, have the questions in ask/*.json answered into
// answers/<same name>.json, and run it again: a doubted claim asks a second
// question. Answers are kept by a hash of the question, so any change to the
// rules or the passages asks again.
//
// A case: { id, subject, section, claim, context, source, label?, kind? }.
import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { claudeAsk, MODEL, type Spend } from "../ask.ts";
import { checkClaim } from "../check.ts";
import { cached, openSource } from "../open.ts";
import type { Ask, Claim, Finding, Source } from "../types.ts";

type Case = { id: string; subject: string; section?: string; claim: string; context: string; source: Partial<Source> & { pmcid?: string; arxiv?: string }; label?: "good" | "bad"; kind?: string; note?: string };

const args = process.argv.slice(2);
const flag = (name: string) => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const file = args.find(a => !a.startsWith("--"));
if (!file) throw new Error("which cases? npm run wikicheck:evals -- cases.jsonl");
const queue = flag("queue");
const cases = readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l) as Case);

class Waiting extends Error {}
const byHand = (dir: string): Ask => {
  for (const d of ["ask", "answers"]) mkdirSync(`${dir}/${d}`, { recursive: true });
  return async (system, user, schema) => {
    const name = createHash("sha256").update(system + "\0" + user).digest("hex").slice(0, 16);
    const answer = `${dir}/answers/${name}.json`;
    if (existsSync(answer)) return JSON.parse(readFileSync(answer, "utf8"));
    writeFileSync(`${dir}/ask/${name}.json`, JSON.stringify({ system, user, schema }, null, 1));
    throw new Waiting(name);
  };
};
const spend: Spend = { calls: 0, input: 0, cached: 0, output: 0 };
const ask = queue ? byHand(queue) : claudeAsk(new Anthropic(), undefined, spend);
const open = cached(openSource, "data/wikicheck/sources");

const asClaim = (c: Case): Claim => {
  const { pmcid, arxiv, ...s } = c.source;
  const urls = [...(pmcid ? [`https://pmc.ncbi.nlm.nih.gov/articles/${/^PMC/i.test(pmcid) ? pmcid : "PMC" + pmcid}/`] : []), ...(arxiv ? [`https://arxiv.org/abs/${arxiv}`] : []), ...(s.urls ?? [])];
  return { id: c.id, text: c.claim, context: c.context, section: c.section, sources: [{ id: s.doi ?? s.pmid ?? urls[0] ?? c.id, label: "1", raw: "", ...s, urls }] };
};

const results: { c: Case; f: Finding }[] = [];
const waiting: string[] = [];
const todo = [...cases];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let c; (c = todo.shift()); ) {
      try {
        results.push({ c, f: await checkClaim(c.subject, asClaim(c), { open, ask }) });
      } catch (err) {
        if (!(err instanceof Waiting)) throw err;
        waiting.push(err.message);
      }
    }
  }),
);
if (waiting.length) {
  writeFileSync(`${queue}/waiting.json`, JSON.stringify(waiting));
  console.log(`${results.length} of ${cases.length} done, ${waiting.length} questions waiting in ${queue}/ask`);
  process.exit(2);
}
if (flag("out")) writeFileSync(flag("out")!, results.map(({ c, f }) => JSON.stringify({ id: c.id, verdict: f.verdict, problem: f.problem, quote: f.quote, reason: f.reason })).join("\n") + "\n");

// The range a rate could really be in, given how few it was measured on (Wilson, 95%).
const range = (k: number, n: number) => {
  const p = k / n, z = 1.96, d = 1 + z ** 2 / n, m = (p + z ** 2 / (2 * n)) / d, r = (z * Math.sqrt((p * (1 - p)) / n + z ** 2 / (4 * n * n))) / d;
  return `${(100 * Math.max(0, m - r)).toFixed(1)} to ${(100 * Math.min(1, m + r)).toFixed(1)}%`;
};
const rate = (k: number, n: number) => (n ? `${k} of ${n} (${((100 * k) / n).toFixed(1)}%, likely ${range(k, n)})` : "none");
const flagged = (f: Finding) => f.verdict === "contradicted" || f.verdict === "not supported" || f.verdict === "partly";
const strong = (f: Finding) => f.verdict === "contradicted" || f.verdict === "not supported";
for (const kind of new Set(results.map(r => r.c.kind ?? r.c.label ?? "all"))) {
  const mine = results.filter(r => (r.c.kind ?? r.c.label ?? "all") === kind);
  const read = mine.filter(r => r.f.verdict !== "can't open");
  console.log(`${kind}: flagged ${rate(read.filter(r => flagged(r.f)).length, read.length)}, without "partly" ${rate(read.filter(r => strong(r.f)).length, read.length)}, couldn't open ${mine.length - read.length}`);
}
if (args.includes("--verbose")) {
  for (const { c, f } of results) {
    if (!c.label || f.verdict === "can't open" || flagged(f) === (c.label === "bad")) continue;
    console.log(`\n${c.label === "bad" ? "MISSED" : "FALSE ALARM"} ${c.id} ${c.subject}\n  claim: ${c.claim}\n  said: ${f.verdict}. ${f.reason}\n  problem: ${f.problem ?? ""}\n  quote: ${f.quote ?? ""}\n  note: ${c.note ?? ""}`);
  }
}
if (spend.calls) console.log(`${MODEL}: ${spend.calls} calls, ${spend.input} tokens in, ${spend.cached} from cache, ${spend.output} out`);
