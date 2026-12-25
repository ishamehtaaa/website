import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { claudeCaller } from "@/wiki/claude";
import { compare, countWords, plainText, proseOf, read, type Cut, type Para } from "@/wiki/markup";
import { rewriteArticle } from "@/wiki/pipeline";
import { findMatches } from "@/wiki/stance";
import { HttpError } from "./http";

// The wiki rewriter's server half. Only owner routes call these. The browser
// sends what I pasted and shows what comes back: reading the markup, scoring,
// rewriting and checking all happen here. The AI detector (wikidetect, in wikidetect/) is its own
// service on the private network, at WIKIDETECT_URL.

const MAX_TEXT = 40_000; // characters of prose; a long article, not a book
const MAX_MARKUP = 200_000; // the same with its refs, tables and infobox

const tooLong = (n: number, max: number) => new HttpError(413, `that's ${n.toLocaleString()} characters. the limit is ${max.toLocaleString()}`);

// The text from a request body: refused, never cut, when it's too long.
export function articleText(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new HttpError(400, "paste some text first");
  if (text.length > MAX_MARKUP) throw tooLong(text.length, MAX_MARKUP);
  const prose = plainText(text).length;
  if (prose > MAX_TEXT) throw tooLong(prose, MAX_TEXT);
  return text;
}

let client: Anthropic | undefined;
function anthropic() {
  if (!process.env.ANTHROPIC_API_KEY) throw new HttpError(503, "the rewriter isn't set up (ANTHROPIC_API_KEY is empty)");
  return (client ??= new Anthropic());
}

// What wikidetect's /detect answers (wikidetect/src/wikidetect/detect.py).
type Detection = {
  pAI: number;
  verdict: string;
  benchmark: string | { auroc: number; samples: { ai: number; human: number } };
  atThisLevel?: { caughtAI: number; falseFlaggedHuman: number };
  shortText?: boolean;
  paragraphs: { pAI: number; unreliable: boolean; preview: string }[];
};
export type Score = Omit<Detection, "paragraphs">;

// A paragraph as the page shows it: words (some flagged), and refs' numbers.
export type Shown = { kind: Para["kind"]; bits: ({ text: string; flag?: true } | { note: string })[]; ai?: true };
export type Reading = {
  paras: Shown[];
  flagged: number;
  words: number;
  score?: Score;
  why?: string; // there's no score, and why
};

// A paragraph this high reads as AI: 3% of the benchmark's human samples do.
const AI_PARAGRAPH = 0.9;

const flagsIn = (p: Para) => (p.kind === "text" ? findMatches(p.plain) : []);
// Words alone, to match a paragraph to the detector's preview of it.
const squash = (s: string) => s.replace(/\[\d+\]/g, "").replace(/\s+/g, " ").trim();

type Judge = (paragraph: string) => boolean;
const nobody: Judge = () => false;

function shown(p: Para, isAI: Judge = nobody): Shown {
  const matches = flagsIn(p);
  const bits: Shown["bits"] = [];
  let at = 0; // where this bit starts in p.plain
  for (const bit of p.bits) {
    if ("note" in bit) {
      bits.push(bit);
      continue;
    }
    const end = at + bit.text.length;
    let from = at;
    for (const m of matches) {
      const [a, b] = [Math.max(m.start, at), Math.min(m.end, end)];
      if (a >= b) continue;
      if (a > from) bits.push({ text: p.plain.slice(from, a) });
      bits.push({ text: p.plain.slice(a, b), flag: true });
      from = b;
    }
    // a "kept" paragraph has no plain words, only its name
    if (p.kind === "kept") bits.push(bit);
    else if (from < end) bits.push({ text: p.plain.slice(from, end) });
    at = end;
  }
  const ai = p.kind === "text" && isAI(p.plain);
  return { kind: p.kind, bits, ...(ai && { ai }) };
}

const reading = (paras: Para[], isAI?: Judge): Reading => ({
  paras: paras.map(p => shown(p, isAI)),
  flagged: paras.reduce((n, p) => n + flagsIn(p).length, 0),
  words: countWords(proseOf(paras)),
});

// The score for some prose, and which of its paragraphs are AI. One too short to
// score by itself goes by the whole text.
async function judge(prose: string): Promise<{ score: Score; isAI: Judge }> {
  const { paragraphs, ...score } = await detect(prose);
  const all = score.pAI >= AI_PARAGRAPH;
  const each = paragraphs.map(p => ({ start: squash(p.preview.replace(/\.\.\.$/, "")), ai: p.unreliable ? all : p.pAI >= AI_PARAGRAPH }));
  return { score, isAI: text => each.find(p => p.start && squash(text).startsWith(p.start))?.ai ?? all };
}

async function scored(paras: Para[]): Promise<Reading> {
  const prose = proseOf(paras);
  if (!prose) return { ...reading(paras), why: "there’s no prose in that to score" };
  try {
    const { score, isAI } = await judge(prose);
    return { ...reading(paras, isAI), score };
  } catch (err) {
    return { ...reading(paras), why: err instanceof HttpError ? err.message : "the AI detector didn’t answer" };
  }
}

// The article as you'd read it, with its flagged phrases and AI score.
export const readArticle = (article: string) => scored(read(article));

// What the rewrite stream sends, one JSON object per line.
export type RewriteEvent =
  | { type: "text"; paras: Shown[] } // the article so far
  | { type: "run"; done: number; total: number } // sections finished
  | { type: "done"; final: string; reading: Reading; cut: Cut } // not scored yet
  | { type: "scored"; reading: Reading }
  | { type: "error"; message: string };

const SEND_EVERY = 120; // ms between updates of the article so far

// Rewrites the article, streaming progress as newline-delimited JSON. Stops
// (and stops paying) as soon as `signal` fires or any section fails.
export function rewriteStream(article: string, signal: AbortSignal): ReadableStream<Uint8Array> {
  const failed = new AbortController();
  const callClaude = claudeCaller(anthropic(), AbortSignal.any([signal, failed.signal]));
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      const send = (event: RewriteEvent) => {
        if (signal.aborted) throw signal.reason;
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      let sent = 0;
      try {
        // with no detector nothing counts as AI, so nothing is cut
        const isAI = await judge(plainText(article)).then(j => j.isAI, () => nobody);
        const { final } = await rewriteArticle(article, callClaude, {
          isAI,
          onText: text => {
            if (failed.signal.aborted || Date.now() - sent < SEND_EVERY) return;
            sent = Date.now();
            send({ type: "text", paras: read(text).map(p => shown(p)) });
          },
          onRun: (done, total) => {
            if (!failed.signal.aborted) send({ type: "run", done, total });
          },
        });
        const paras = read(final);
        send({ type: "done", final, reading: reading(paras), cut: compare(article, final) });
        send({ type: "scored", reading: await scored(paras) });
      } catch (err) {
        failed.abort();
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

// The detector's verdict on plain `text`.
async function detect(text: string): Promise<Detection> {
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
  if (!body) throw new HttpError(503, "the AI detector answered nonsense");
  return body as Detection;
}
