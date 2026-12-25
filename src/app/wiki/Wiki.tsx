"use client";

import { useEffect, useRef, useState } from "react";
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
function remember(saved: Saved) {
  try {
    localStorage.setItem(SAVED, JSON.stringify(saved));
  } catch {
    // full or blocked: it just won't be here after a refresh
  }
}

const outOf100 = (s: Score) => Math.round(s.pAI * 100);

function Verdict({ reading, was }: { reading: Reading; was?: Reading | null }) {
  const { score, why, flagged, paras } = reading;
  return (
    <div>
      <p className="verdict">
        {score ? (
          <>
            <b>AI score: {outOf100(score)}/100</b>
            {was?.score && `, was ${outOf100(was.score)}`}
          </>
        ) : why ? (
          `no AI score: ${why}`
        ) : (
          "scoring…"
        )}
      </p>
      <p className="meta">
        {plural(flagged, "flagged phrase")}
        {was && `, was ${was.flagged}`}
        {score?.shortText && " · too short to score well"}
        {paras.some(p => p.ai) && " · orange line = AI, gets cut"}
      </p>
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
    ["sections", cut.sections],
    ["names", cut.names],
    ["numbers", cut.numbers],
    ["citations", cut.refs],
    ["links", cut.links],
    ["templates", cut.other],
  ] as const;
  const some = rows.filter(([, items]) => items.length);
  const added = cut.added.length > 0 && <p className="err">not in the original: {cut.added.join(" · ")}</p>;
  if (!some.length) return added || <p className="note">no names, numbers, citations or links are missing</p>;
  return (
    <section>
      <h2 className="shead">missing from the rewrite</h2>
      <dl className="cut">
        {some.map(([name, items]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{items.join(" · ")}</dd>
          </div>
        ))}
      </dl>
      {added}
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

  // A rewrite is paid for, so clearing one can be undone.
  function reset() {
    const undo = () => {
      setInput(input);
      setSource(source);
      setBefore(before);
      setRewrite(rewrite);
      setStage(stage);
    };
    flash("cleared", { ms: 8000, action: { label: "undo", run: undo } });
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

  // Nothing to read twice: just say so.
  if (rewrite?.text === source) {
    const score = before?.score;
    return (
      <main className="column wiki-stack">
        <div aria-live="polite">
          <p>
            <b>nothing changed.</b> {score ? `AI score: ${outOf100(score)}/100` : "no AI score"}
          </p>
          <p className="meta">{score ? "no paragraph was AI enough to cut, and no sentence needed fixing" : "no sentence needed fixing, but AI paragraphs couldn’t be checked"}</p>
        </div>
        <div className="form-actions">
          <button type="button" className="btn primary" onClick={reset}>
            start over
          </button>
          <button type="button" className="btn" onClick={() => leave("check")}>
            back
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="wiki-stack">
      <div className="column" aria-live="polite">
        {error ? <p className="err">{error}</p> : rewrite ? <Verdict reading={rewrite.reading} was={before} /> : <p className="note">{status}</p>}
      </div>
      <div className="form-actions">
        {error && !rewrite ? (
          <button type="button" className="btn primary" onClick={start}>
            try again
          </button>
        ) : (
          <button type="button" className="btn primary bottle" disabled={!rewrite} onClick={copy}>
            copy markup
          </button>
        )}
        <button type="button" className="btn" onClick={() => leave("check")}>
          {rewrite || error ? "back" : "stop"}
        </button>
        {rewrite && (
          <button type="button" className="btn" onClick={reset}>
            start over
          </button>
        )}
      </div>
      {rewrite && <CutList cut={rewrite.cut} />}
      {(rewrite || before?.paras.some(p => p.ai)) && <div className="sides" data-side={side}>
        <Tabs label="which version" options={SIDES} value={side} onPick={setSide} />
        <section>
          <h2 className="shead">rewrite</h2>
          <Article paras={rewrite?.reading.paras ?? soFar} />
        </section>
        <section>
          <h2 className="shead">original</h2>
          <Article paras={before?.paras ?? []} />
        </section>
      </div>}
    </main>
  );
}
