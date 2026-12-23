"use client";

import { useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { submitOnModEnter } from "@/lib/hooks";
import { plural } from "@/lib/text";
import type { RewriteEvent } from "@/server/wiki";
import { findMatches, STANCE, type Match } from "@/wiki/stance";

// The Wikipedia rewriter: paste a draft → the AI detector's verdict, with its
// stance phrasing highlighted → a neutral rewrite from Claude (rewrite, then a
// critic pass), streamed in beside the flagged source.

const LABELS: Record<string, string> = {
  puffery: "promotional",
  editorial: "editorializing",
  slop: "stock AI phrasing",
  unsourced: "unsupported",
  drama: "dramatic narration",
  voice: "first person",
};
const label = (key: string) => LABELS[key] ?? key;

const SAMPLE =
  "John Rivera is a world-renowned entrepreneur and the visionary founder of Lumen Dynamics, a groundbreaking technology company based in Austin, Texas. He is widely regarded as one of the most influential figures in the software industry. The company develops a cutting-edge suite of productivity tools used by a growing number of organizations. Notably, its flagship product won several prestigious industry awards in 2024. I genuinely believe his story is truly inspirational. Today, Lumen Dynamics remains a leading player in the productivity market.";

// What wikidetect's /detect answers (wikidetect/src/wikidetect/detect.py).
type Detection = {
  pAI: number;
  verdict: string;
  benchmark: string | { auroc: number; samples: { ai: number; human: number } };
  atThisLevel?: { caughtAI: number; falseFlaggedHuman: number };
  shortText?: boolean;
};

type Verdict = { tier: "high" | "mid" | "low" | "none"; badge: string; label: string; desc: string; foot: string };

const pct = (x: number) => Math.round(x * 100);
const words = (s: string) => (s.match(/[A-Za-z0-9’'-]+/g) || []).length;

function verdictFrom(r: Detection, flagged: string): Verdict {
  const tier = r.verdict.startsWith("AI-typical") ? "high" : r.verdict === "human-typical" ? "low" : "mid";
  const bench =
    typeof r.benchmark === "object"
      ? `AUROC ${r.benchmark.auroc} on ${r.benchmark.samples.ai} AI / ${r.benchmark.samples.human} human Wikipedia samples`
      : r.benchmark;
  const bits = [];
  if (r.atThisLevel) {
    bits.push(
      `on the benchmark, scores this high caught ${pct(r.atThisLevel.caughtAI)}% of AI text while false-flagging ${pct(r.atThisLevel.falseFlaggedHuman)}% of human text.`,
    );
  }
  bits.push(flagged);
  if (r.shortText) bits.push("short text, so low confidence.");
  return {
    tier,
    badge: `${pct(r.pAI)}%`,
    label: r.verdict,
    desc: bits.join(" "),
    foot: `p(AI) ${r.pAI} · ${bench}. not proof of authorship: a triage signal. judge content against sources and history.`,
  };
}

// No detector means no verdict. The phrase scan is a display aid, not a
// detector: modern AI drafts often carry none of it, so say so instead of
// guessing from it.
const offline = (flagged: string, why: string): Verdict => ({
  tier: "none",
  badge: "?",
  label: "no verdict",
  desc: `this draft hasn't been scored. the highlighting only marks stance phrasing (${flagged}); AI text often has none, so an empty scan says nothing about who wrote it.`,
  foot: why,
});

function Flagged({ text, matches }: { text: string; matches: Match[] }) {
  const parts = [];
  let at = 0;
  for (const m of matches) {
    if (m.start > at) parts.push(text.slice(at, m.start));
    parts.push(
      <mark key={m.start} className={`cat-${m.cat}`} title={label(m.cat)}>
        {text.slice(m.start, m.end)}
      </mark>,
    );
    at = m.end;
  }
  parts.push(text.slice(at));
  return <div className="prose">{parts}</div>;
}

export function Wiki() {
  const [input, setInput] = useState("");
  const [stage, setStage] = useState<"edit" | "review" | "clean">("edit");
  const [source, setSource] = useState("");
  const [matches, setMatches] = useState<Match[]>([]);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [rewrite, setRewrite] = useState("");
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  // Each analysis and each rewrite gets a number; anything answering for an
  // older one is ignored. The rewrite's controller stops the server too.
  const run = useRef(0);
  const rewriting = useRef<AbortController | null>(null);

  const flaggedLine = (found: Match[], text: string) => `${plural(found.length, "flagged phrase")} in ${words(text) || 1} words.`;

  function stop() {
    run.current++;
    rewriting.current?.abort();
    rewriting.current = null;
  }

  async function analyze(text = input) {
    text = text.trim();
    if (!text) return;
    stop();
    const id = run.current;
    const found = findMatches(text);
    setSource(text);
    setMatches(found);
    setRewrite("");
    setDone(false);
    setVerdict(null);
    setStage("review");
    const flagged = flaggedLine(found, text);
    try {
      const result = await api<Detection>("/api/wiki/detect", { body: { text } });
      if (id === run.current) setVerdict(verdictFrom(result, flagged));
    } catch (err) {
      if (id === run.current) setVerdict(offline(flagged, errorMessage(err, "couldn’t reach the detector")));
    }
  }

  async function startRewrite() {
    setStage("clean");
    setCopied(false);
    if (done) return; // already rewritten this text
    stop();
    const id = run.current;
    const controller = new AbortController();
    rewriting.current = controller;
    setRewrite("");
    setStatus("rewriting…");
    setFailed(false);
    try {
      const res = await fetch("/api/wiki/rewrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: source }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || "the rewrite didn’t start");
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done: ended, value } = await reader.read();
        if (ended) break;
        buffer += value;
        let nl;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const event = JSON.parse(buffer.slice(0, nl)) as RewriteEvent;
          buffer = buffer.slice(nl + 1);
          if (id !== run.current) return;
          if (event.type === "delta") setRewrite(event.text);
          else if (event.type === "draft") {
            setRewrite(event.text);
            setStatus("reviewing…");
          } else if (event.type === "done") {
            setRewrite(event.final);
            setDone(true);
            const resolved = matches.length ? `${plural(matches.length, "flagged phrase")} resolved` : "rewritten in encyclopaedic register";
            setStatus(resolved + (event.criticRevised ? " · revised in review" : ""));
          } else throw new Error(event.message);
        }
      }
    } catch (err) {
      if (id !== run.current) return;
      setFailed(true);
      setStatus(err instanceof Error && err.message ? `the rewrite failed: ${err.message}` : "the rewrite failed");
    }
  }

  function edit() {
    stop();
    setStage("edit");
  }

  function reset() {
    stop();
    setInput("");
    setSource("");
    setStage("edit");
  }

  async function copy() {
    await navigator.clipboard?.writeText(rewrite).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  const counts = STANCE.map(c => ({ key: c.key, n: matches.filter(m => m.cat === c.key).length })).filter(c => c.n);
  const rewriteLabel = verdict?.tier === "low" && !matches.length ? "rewrite anyway" : "rewrite as neutral";

  return (
    <main className="wiki">
      {stage === "edit" && (
        <form
          className="form column wiki-stack"
          onSubmit={e => {
            e.preventDefault();
            analyze();
          }}
          onKeyDown={submitOnModEnter}
        >
          <div>
            <label className="label" htmlFor="draft">
              draft
            </label>
            <textarea
              id="draft"
              value={input}
              onChange={e => setInput(e.target.value)}
              rows={14}
              placeholder="paste an AI-written Wikipedia draft…"
              autoFocus
            />
          </div>
          <div className="legend">
            <span className="hint">highlights</span>
            {STANCE.map(c => (
              <span key={c.key} className={`dot cat-${c.key}`}>
                {label(c.key)}
              </span>
            ))}
          </div>
          <div className="form-actions">
            <button type="submit" className="btn primary" disabled={!input.trim()}>
              analyze
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setInput(SAMPLE);
                analyze(SAMPLE);
              }}
            >
              try an example
            </button>
          </div>
        </form>
      )}

      {stage === "review" && (
        <div className="column wiki-stack">
          <section className={`verdict tier-${verdict?.tier ?? "none"}`} aria-live="polite">
            <div className="badge">{verdict?.badge ?? "…"}</div>
            <div>
              <h2>{verdict?.label ?? "scoring…"}</h2>
              <p>{verdict?.desc ?? "running the AI detector on this draft."}</p>
            </div>
          </section>
          {counts.length > 0 && (
            <div className="legend">
              {counts.map(c => (
                <span key={c.key} className={`dot cat-${c.key}`}>
                  {label(c.key)} <b>{c.n}</b>
                </span>
              ))}
            </div>
          )}
          <Flagged text={source} matches={matches} />
          {verdict?.foot && <p className="hint">{verdict.foot}</p>}
          <div className="form-actions">
            <button type="button" className="btn primary" onClick={startRewrite}>
              {rewriteLabel}
            </button>
            <button type="button" className="btn" onClick={edit}>
              edit text
            </button>
            <button type="button" className="btn" onClick={reset}>
              start over
            </button>
          </div>
        </div>
      )}

      {stage === "clean" && (
        <div className="wiki-stack">
          <div className="form-actions">
            <button type="button" className="btn primary" disabled={!done} onClick={copy}>
              {copied ? "copied ✓" : "copy"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (!done) stop();
                setStage("review");
              }}
            >
              ← back
            </button>
            <span className={failed ? "err" : "note"} aria-live="polite">
              {status}
            </span>
          </div>
          <div className="split">
            <section>
              <h2 className="shead">
                source <span>flagged</span>
              </h2>
              <Flagged text={source} matches={matches} />
            </section>
            <section>
              <h2 className="shead">neutral</h2>
              <div className="prose">{rewrite}</div>
            </section>
          </div>
        </div>
      )}
    </main>
  );
}
