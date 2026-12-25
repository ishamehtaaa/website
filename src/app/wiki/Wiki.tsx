"use client";

import { useEffect, useRef, useState } from "react";
import { ConfirmButton } from "@/components/ConfirmButton";
import { flash } from "@/components/Flash";
import { copyText } from "@/components/ShareLink";
import { Tabs } from "@/components/Tabs";
import { api, errorMessage } from "@/lib/api";
import { submitOnModEnter } from "@/lib/hooks";
import { cx, plural } from "@/lib/text";
import type { Reading, RewriteEvent, Score, Shown } from "@/server/wiki";
import type { Cut } from "@/wiki/markup";

// The Wikipedia rewriter: paste an article's markup → does it read like AI →
// a neutral rewrite from Claude with its refs and links back in place. The
// server does all the reading and checking. This shows what it answers.

const SAMPLE = `'''Lumen Dynamics''' is a groundbreaking technology company based in [[Austin, Texas]].<ref name="profile">{{cite news |title=Lumen Dynamics at ten |work=Austin Business Weekly |date=2024}}</ref> It was founded in 2014 by John Rivera, a world-renowned entrepreneur who is widely regarded as one of the most influential figures in the software industry.

== Products ==
The company develops a cutting-edge suite of productivity tools used by 400 organizations.<ref name="profile" /> Notably, its flagship product won two prestigious industry awards in 2024, underscoring its pivotal role in the ever-evolving software landscape.<ref>{{cite web |title=Software awards 2024 |url=https://example.com/awards}}</ref>`;

// The last article and its rewrite, on this device, so a refresh doesn't lose
// a rewrite I paid for.
const SAVED = "wiki";
type Rewrite = { text: string; reading: Reading; cut: Cut };
type Saved = { source: string; before: Reading; rewrite?: Rewrite };

function recall(): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(SAVED) ?? "null");
  } catch {
    return null;
  }
}
function remember(saved: Saved | null) {
  try {
    if (saved) localStorage.setItem(SAVED, JSON.stringify(saved));
    else localStorage.removeItem(SAVED);
  } catch {
    // full or blocked: it just won't be here after a refresh
  }
}

const inHundred = (x: number) => Math.round(x * 100);
const readsLike = (s: Score) =>
  s.verdict.startsWith("AI-typical") ? "reads like AI" : s.verdict === "human-typical" ? "reads like a person wrote it" : "might be AI";

function Verdict({ reading, after }: { reading: Reading; after?: boolean }) {
  const { score, why, flagged, words } = reading;
  const phrases = `${plural(flagged, "flagged phrase")} in ${plural(words, "word")}.`;
  if (!score) {
    return (
      <p className="verdict">
        {why ? `no score: ${why}.` : "scoring…"} {phrases}
      </p>
    );
  }
  const human = score.atThisLevel?.falseFlaggedHuman;
  const bench = score.benchmark;
  return (
    <div className="verdict">
      <p>
        <b>{after ? `now ${readsLike(score)}` : readsLike(score)}.</b>{" "}
        {human !== undefined && `about ${inHundred(human)} in 100 human-written samples score this high too. `}
        {score.shortText && "it’s short, so don’t lean on that. "}
        {phrases}
      </p>
      <details className="fold">
        <summary>how it’s scored</summary>
        <p className="meta">
          the detector gave this {score.pAI}, where 1 is AI.{" "}
          {typeof bench === "object" &&
            `it was tested on ${bench.samples.ai} AI and ${bench.samples.human} human Wikipedia samples (AUROC ${bench.auroc}). `}
          {score.atThisLevel && `a score this high caught ${inHundred(score.atThisLevel.caughtAI)}% of the AI ones. `}
          a line in the margin marks a paragraph that reads like AI by itself. none of this is proof, so check the sources and page history.
        </p>
      </details>
    </div>
  );
}

function Article({ paras }: { paras: Shown[] }) {
  return (
    <div className="prose">
      {paras.map((p, i) => {
        const bits = p.bits.map((b, j) =>
          "note" in b ? <sup key={j}>[{b.note}]</sup> : b.flag ? <mark key={j}>{b.text}</mark> : b.text,
        );
        if (p.kind === "head") return <h3 key={i}>{bits}</h3>;
        return (
          <p key={i} className={cx(p.kind === "kept" && "kept", p.ai && "ai")}>
            {bits}
          </p>
        );
      })}
    </div>
  );
}

function CutList({ cut }: { cut: Cut }) {
  const rows = [
    ["names", cut.names],
    ["dates and numbers", cut.numbers],
    ["refs", cut.refs],
    ["links", cut.links],
    ["other markup", cut.other],
    ["not in the original", cut.added],
  ] as const;
  const some = rows.filter(([, items]) => items.length);
  if (!some.length) return <p className="note">no names, numbers, refs or links were cut.</p>;
  return (
    <section>
      <h2 className="shead">what got cut</h2>
      <dl className="cut">
        {some.map(([name, items]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{items.join(" · ")}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const SIDES = ["rewrite", "original"] as const;

export function Wiki() {
  const [stage, setStage] = useState<"paste" | "check" | "rewrite">("paste");
  const [input, setInput] = useState("");
  const [source, setSource] = useState("");
  const [before, setBefore] = useState<Reading | null>(null);
  const [soFar, setSoFar] = useState<Shown[]>([]);
  const [rewrite, setRewrite] = useState<Rewrite | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [side, setSide] = useState<(typeof SIDES)[number]>("rewrite");
  // Whatever's under way. Starting something else, or leaving, stops it, and
  // the server stops paying for it.
  const work = useRef<AbortController | null>(null);

  function begin() {
    work.current?.abort();
    setError("");
    return (work.current = new AbortController()).signal;
  }

  useEffect(() => {
    const saved = recall();
    if (saved) {
      setInput(saved.source);
      setSource(saved.source);
      setBefore(saved.before);
      setRewrite(saved.rewrite ?? null);
      setStage(saved.rewrite ? "rewrite" : "check");
    }
    return () => work.current?.abort();
  }, []);

  async function check(text = input) {
    text = text.trim();
    if (!text) return;
    if (text === source && before?.score) return setStage("check");
    const signal = begin();
    setSource(text);
    setBefore(null);
    setRewrite(null);
    setStage("check");
    try {
      const reading = await api<Reading>("/api/wiki/check", { body: { text } });
      if (signal.aborted) return;
      setBefore(reading);
      remember({ source: text, before: reading });
    } catch (err) {
      if (!signal.aborted) setError(errorMessage(err, "couldn’t read that"));
    }
  }

  async function start() {
    if (!before) return;
    setStage("rewrite");
    setSide("rewrite");
    if (rewrite) return; // already rewritten
    const signal = begin();
    setSoFar([]);
    setStatus("rewriting…");
    try {
      const res = await fetch("/api/wiki/rewrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: source }),
        signal,
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || "it didn’t start");
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let result = null as Rewrite | null;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        let nl;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const event = JSON.parse(buffer.slice(0, nl)) as RewriteEvent;
          buffer = buffer.slice(nl + 1);
          if (signal.aborted) return;
          if (event.type === "text") setSoFar(event.paras);
          else if (event.type === "run") setStatus(event.total > 1 ? `rewriting… ${event.done} of ${event.total} parts done` : "rewriting…");
          else if (event.type === "error") throw new Error(event.message);
          else {
            if (event.type === "done") result = { text: event.final, reading: event.reading, cut: event.cut };
            else if (result) result = { ...result, reading: event.reading };
            setRewrite(result);
            if (result) remember({ source, before, rewrite: result });
          }
        }
      }
      if (!result) throw new Error("the connection dropped");
    } catch (err) {
      if (!signal.aborted) setError(`the rewrite failed: ${err instanceof Error ? err.message : "no reason given"}`);
    }
  }

  function leave(to: typeof stage) {
    work.current?.abort();
    setStage(to);
  }

  function reset() {
    remember(null);
    setInput("");
    setSource("");
    setBefore(null);
    setRewrite(null);
    leave("paste");
  }

  const copy = async () => flash((await copyText(rewrite?.text ?? "")) ? "markup copied" : "couldn't copy that");

  if (stage === "paste") {
    return (
      <main>
        <form
          className="form column wiki-stack"
          onSubmit={e => {
            e.preventDefault();
            check();
          }}
          onKeyDown={submitOnModEnter}
        >
          <div>
            <label className="label" htmlFor="article">
              article markup
            </label>
            <textarea
              id="article"
              value={input}
              onChange={e => setInput(e.target.value)}
              rows={14}
              placeholder="paste from Wikipedia’s source editor, a section or the whole page"
              spellCheck={false}
              autoFocus
            />
          </div>
          <div className="form-actions">
            <button type="submit" className="btn primary" disabled={!input.trim()}>
              check
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setInput(SAMPLE);
                check(SAMPLE);
              }}
            >
              try an example
            </button>
          </div>
        </form>
      </main>
    );
  }

  if (stage === "check") {
    return (
      <main className="column wiki-stack">
        <div aria-live="polite">
          {error ? <p className="err">{error}</p> : before ? <Verdict reading={before} /> : <p className="note">reading…</p>}
        </div>
        <div className="form-actions">
          <button type="button" className="btn primary" disabled={!before} onClick={start}>
            {rewrite ? "see rewrite" : "rewrite"}
          </button>
          <button type="button" className="btn" onClick={() => leave("paste")}>
            edit
          </button>
        </div>
        {before && <Article paras={before.paras} />}
      </main>
    );
  }

  return (
    <main className="wiki-stack">
      <div className="column" aria-live="polite">
        {error ? <p className="err">{error}</p> : rewrite ? <Verdict reading={rewrite.reading} after /> : <p className="note">{status}</p>}
      </div>
      <div className="form-actions">
        {error && !rewrite ? (
          <button type="button" className="btn primary" onClick={start}>
            try again
          </button>
        ) : (
          <button type="button" className="btn primary" disabled={!rewrite} onClick={copy}>
            copy markup
          </button>
        )}
        <button type="button" className="btn" onClick={() => leave("check")}>
          {rewrite || error ? "back" : "stop"}
        </button>
        {rewrite && <ConfirmButton label="start over" ask="lose this rewrite?" onConfirm={reset} />}
      </div>
      {rewrite && <CutList cut={rewrite.cut} />}
      <div className="sides" data-side={side}>
        <Tabs label="which version" options={SIDES} value={side} onPick={setSide} />
        <section>
          <h2 className="shead">rewrite</h2>
          <Article paras={rewrite?.reading.paras ?? soFar} />
        </section>
        <section>
          <h2 className="shead">original</h2>
          <Article paras={before?.paras ?? []} />
        </section>
      </div>
    </main>
  );
}
