// Runs every case in cases/*.json through the same two-pass pipeline the site
// uses (pipeline.ts, over claude.ts) and asserts the output. Usage:
//   npm run wiki:evals                # all cases
//   npm run wiki:evals -- drama       # only cases whose name matches "drama"
//   npm run wiki:evals -- --failed    # only cases that failed the previous run
//   npm run wiki:evals -- --fresh     # ignore cached pipeline outputs
//   npm run wiki:evals -- --verbose   # print outputs for passing cases too
//   npm run wiki:evals -- --detector  # require the wikidetect server for the p(AI) gate
//
// Detector gate: when a `wikidetect serve` instance is up (auto-probed at
// WIKIDETECT_URL), every case's final output is scored and compared to its
// maxPAI (default 0.5): the rewriter's output should not read as AI to the
// very detector that finds cleanup candidates. Currently a WARNING, not a
// failure: the detector is calibrated on article leads, not condensed rewrites.
//
// Pipeline outputs are cached in data/wiki-evals/ keyed by a hash of the
// model, both prompts, and the case input, so re-running after tightening an
// assertion (stance vocab, mustKeep, caps) costs zero API calls, while any
// prompt or exemplar change invalidates automatically.
//
// Needs ANTHROPIC_API_KEY (in .env). Exits non-zero on any failure.
import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { claudeCaller } from "../claude.ts";
import { compare, plainText } from "../markup.ts";
import { joined, MODEL, rewriteArticle } from "../pipeline.ts";
import { CRITIC_SYS, EDIT_SYS, SYS } from "../rules.ts";
import { stanceHits } from "../stance.ts";

type Case = {
  file: string;
  name: string;
  input: string;
  ai?: boolean; // false: treat it as written by a person, so only edited
  facts?: string[]; // worth keeping, but a cut may lose them (a warning)
  maxRatio?: number;
  mustKeep?: string[];
  atMostOf?: { terms: string[]; max: number; label: string };
  maxPAI?: number;
};
type Output = { final: string; criticRevised: boolean };
type Result = { c: Case; final: string | null; criticRevised: boolean; cached: boolean; problems: string[]; pAI?: number };

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const STATE_DIR = here("../../../../../../data/wiki-evals/");
const CACHE_PATH = STATE_DIR + "cache.json";
const LAST_RUN_PATH = STATE_DIR + "last-run.json";
const CONCURRENCY = 4;

const argv = process.argv.slice(2);
const flags = new Set(argv.filter(a => a.startsWith("--")));
const filter = argv.find(a => !a.startsWith("--"));

if (!process.env.ANTHROPIC_API_KEY) {
  console.error("Missing ANTHROPIC_API_KEY: add it to .env (see .env.example).");
  process.exit(1);
}
const callClaude = claudeCaller(new Anthropic());

// --- cases ---------------------------------------------------------------
const cases: Case[] = readdirSync(here("cases"))
  .filter(f => f.endsWith(".json"))
  .sort()
  .map(f => ({ file: f, ...JSON.parse(readFileSync(here("cases/" + f), "utf8")) }));

// --- pipeline-output cache ------------------------------------------------
function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return fallback;
  }
}
const cache: Record<string, Output> = flags.has("--fresh") ? {} : readJson(CACHE_PATH, {});
const cacheKey = (input: string, ai: boolean) => createHash("sha256").update([MODEL, SYS, CRITIC_SYS, EDIT_SYS, String(ai), input].join("\x00")).digest("hex").slice(0, 16);

async function pipelineOutput({ input, ai = true }: Case) {
  const key = cacheKey(input, ai);
  if (cache[key]) return { ...cache[key], cached: true };
  const { final, criticRevised } = await rewriteArticle(input, callClaude, { isAI: () => ai });
  cache[key] = { final, criticRevised };
  return { final, criticRevised, cached: false };
}

// --- assertions ------------------------------------------------------------
function checkCase(c: Case, out: string) {
  const problems: string[] = [];
  for (const { key, hits } of stanceHits(plainText(out))) {
    problems.push(`stance survived (${key}): ${hits.join(", ")}`);
  }
  const cap = c.maxRatio ?? (c.ai === false ? 1 : 0.5);
  const ratio = plainText(out).length / plainText(c.input).length;
  if (ratio > cap) problems.push(`too long: ${Math.round(ratio * 100)}% of input (cap ${Math.round(cap * 100)}%)`);
  for (const t of c.mustKeep ?? []) {
    if (!out.includes(t)) problems.push(`lost fact: "${t}"`);
  }
  if (c.atMostOf) {
    const found = c.atMostOf.terms.filter(t => out.includes(t));
    if (found.length > c.atMostOf.max) {
      problems.push(`kept ${found.length} ${c.atMostOf.label} (max ${c.atMostOf.max}): ${found.join(", ")}`);
    }
  }
  for (const s of joined(plainText(out))) problems.push(`semicolon or em dash: ${s}`);
  const { added } = compare(c.input, out);
  if (added.length) problems.push(`markup that wasn’t in the input: ${added.join(", ")}`);
  if (/(^|\n)#|\*\*|\n- /.test(out)) problems.push("markdown formatting in output");
  return problems;
}

// --- selection --------------------------------------------------------------
let selected = filter ? cases.filter(c => c.name.includes(filter)) : cases;
if (flags.has("--failed")) {
  const last = new Set(readJson(LAST_RUN_PATH, { failed: [] as string[] }).failed);
  selected = selected.filter(c => last.has(c.name));
  if (!selected.length) {
    console.log("No failures recorded from the previous run.");
    process.exit(0);
  }
}
if (!selected.length) {
  console.error(`No cases match "${filter}".`);
  process.exit(1);
}

// --- run (bounded concurrency) ----------------------------------------------
console.log(`Running ${selected.length} case(s) through the two-pass pipeline…\n`);
const queue = [...selected];
const results: Result[] = [];
await Promise.all(
  Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    for (let c; (c = queue.shift()); ) {
      try {
        const { final, criticRevised, cached } = await pipelineOutput(c);
        results.push({ c, final, criticRevised, cached, problems: checkCase(c, final) });
      } catch (e) {
        results.push({ c, final: null, criticRevised: false, cached: false, problems: ["pipeline error: " + (e as Error).message] });
      }
    }
  }),
);
results.sort((a, b) => a.c.name.localeCompare(b.c.name));

// --- detector gate (warning-first) -------------------------------------------
const DETECTOR_URL = process.env.WIKIDETECT_URL || "http://127.0.0.1:8756";
async function detectorScores() {
  try {
    await fetch(`${DETECTOR_URL}/health`, { signal: AbortSignal.timeout(500) });
  } catch {
    if (flags.has("--detector")) {
      console.error(`--detector: no wikidetect server at ${DETECTOR_URL}; start one with: cd wikidetect && uv run wikidetect serve`);
      process.exit(1);
    }
    return false;
  }
  const scored = results.filter(r => r.final);
  const resp = await fetch(`${DETECTOR_URL}/score`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ texts: scored.map(r => plainText(r.final!)) }),
  });
  if (!resp.ok) return false;
  const { scores } = (await resp.json()) as { scores: number[] };
  scored.forEach((r, i) => {
    r.pAI = scores[i];
  });
  return true;
}
const detectorOn = await detectorScores();

let failed = 0;
let warned = 0;
for (const r of results) {
  const ok = r.problems.length === 0;
  if (!ok) failed++;
  const tags = [r.criticRevised && "critic revised", r.cached && "cached"].filter(Boolean);
  console.log(`${ok ? "PASS" : "FAIL"}  ${r.c.name}${tags.length ? "  (" + tags.join(", ") + ")" : ""}`);
  for (const p of r.problems) console.log(`      - ${p}`);
  const gone = (r.c.facts ?? []).filter(f => !r.final?.includes(f));
  if (gone.length) console.log(`      cut: ${gone.join(", ")}`);
  if (r.pAI !== undefined && r.pAI > (r.c.maxPAI ?? 0.5)) {
    warned++;
    console.log(`      ⚠ detector: output p(AI) ${r.pAI} exceeds maxPAI ${r.c.maxPAI ?? 0.5} (warning, not a failure)`);
  }
  if ((!ok || flags.has("--verbose")) && r.final) {
    console.log(r.final.split("\n").map(l => "      | " + l).join("\n"));
  }
}

mkdirSync(STATE_DIR, { recursive: true });
writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2));
writeFileSync(LAST_RUN_PATH, JSON.stringify({ failed: results.filter(r => r.problems.length).map(r => r.c.name) }, null, 2));

console.log(
  `\n${results.length - failed}/${results.length} passed` + (detectorOn ? `, detector gate: ${warned ? `${warned} warning(s)` : "clean"}` : ""),
);
process.exit(failed ? 1 : 0);
