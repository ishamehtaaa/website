"use client";

import { useEffect, useRef, useState } from "react";
import { FileDrop } from "@/components/FileDrop";
import { flash } from "@/components/Flash";
import { Out } from "@/components/Out";
import { copyText } from "@/components/ShareLink";
import { submitOnModEnter } from "@/lib/hooks";
import { plural } from "@/lib/text";
import { isHttpUrl } from "@/lib/url";
import type { CheckEvent } from "@/server/wikicheck";
import type { Finding, Verdict } from "@/wikicheck/types";
import { events } from "./events";
import { judgedAs, judgements, useJudged, type Judge } from "./judged";

// The citation checker: an article or a document → each cited claim beside
// what its source says, problems first. The server does the reading. This
// shows what it answers, and keeps what I made of each problem.

type Body = { title: string } | { text: string; kind: "article" | "document" };
type Run = {
  body: Body;
  name: string;
  link?: string; // the revision that was read
  claims: number;
  uncited: number;
  most: number; // claims the server reads at a time
  findings: Finding[];
};

// The last check, on this device, so a refresh doesn't lose what I paid for.
const SAVED = "wiki-sources";
function recall(): Run | null {
  try {
    return JSON.parse(localStorage.getItem(SAVED) ?? "null");
  } catch {
    return null;
  }
}
function remember(run: Run | null) {
  try {
    if (run) localStorage.setItem(SAVED, JSON.stringify(run));
    else localStorage.removeItem(SAVED);
  } catch {
    // full or blocked: it just won't be here after a refresh
  }
}

const PROBLEMS: [Verdict, string][] = [
  ["contradicted", "contradicted"],
  ["not supported", "not supported"],
  ["partly", "partly supported"],
];

const WHY: Record<string, string> = {
  paywall: "behind a paywall",
  gone: "gone",
  blocked: "the site refused",
  book: "a book",
  "no link": "no link",
  "too big": "too big",
  unreadable: "couldn’t be read",
};

const hostOf = (url: string) => URL.parse(url)?.hostname.replace(/^www\./, "") ?? url;

// A link that opens the source at the quote, in browsers that can.
function atQuote(url: string, quote?: string) {
  if (!quote) return url;
  const start = encodeURIComponent(quote.split(/\s+/).slice(0, 6).join(" ")).replace(/-/g, "%2D");
  return `${url}${url.includes("#") ? "" : "#"}:~:text=${start}`;
}

// The claim, with the exact words in doubt marked.
function Claim({ text, problem }: { text: string; problem?: string }) {
  const at = problem ? text.indexOf(problem) : -1;
  if (!problem || at < 0) return <p className="claim">{text}</p>;
  return (
    <p className="claim">
      {text.slice(0, at)}
      <mark>{problem}</mark>
      {text.slice(at + problem.length)}
    </p>
  );
}

function Cited({ finding: { claim, sources, quote, quoteUrl, verdict } }: { finding: Finding }) {
  // with one source, the reason beside it already says why it didn't open
  const said = verdict === "can't open" && sources.length === 1;
  return (
    <ul className="cited">
      {sources.map((s, i) => {
        const source = claim.sources.find(c => c.id === s.id);
        const url = s.url && isHttpUrl(s.url) ? s.url : null;
        const title = source?.title || (url && hostOf(url)) || "untitled";
        const facts = [url && title !== hostOf(url) && hostOf(url), !s.opened && !said && (WHY[s.why ?? ""] ?? "couldn’t be opened"), s.partial && "only part of it could be read"];
        return (
          <li key={i}>
            {source?.label && `[${source.label}] `}
            {url ? (
              <Out className="textlink" href={atQuote(url, s.url === quoteUrl ? quote : undefined)}>
                {title}
              </Out>
            ) : (
              title
            )}
            {facts.filter(Boolean).map(f => ` · ${f}`)}
          </li>
        );
      })}
    </ul>
  );
}

function Found({ finding, judge }: { finding: Finding; judge?: Judge }) {
  const { claim, problem, quote, reason, verdict } = finding;
  const said = judge && judgedAs(judge.judged, finding);
  return (
    <li className="found">
      <div>
        {claim.section && <p className="meta">{claim.section}</p>}
        <Claim text={claim.text} problem={problem} />
        {problem && !claim.text.includes(problem) && <p className="meta">in doubt: {problem}</p>}
        <p className="why">{reason}</p>
      </div>
      <div>
        {quote ? <blockquote>{quote}</blockquote> : verdict !== "can't open" && <p className="note">nothing in the source to quote</p>}
        <Cited finding={finding} />
      </div>
      {judge && (
        <div className="chips" role="group" aria-label="is this a problem?">
          <button type="button" className="chip" aria-pressed={said === true} onClick={() => judge.mark(finding, true)}>
            agree
          </button>
          <button type="button" className="chip" aria-pressed={said === false} onClick={() => judge.mark(finding, false)}>
            not a problem
          </button>
        </div>
      )}
    </li>
  );
}

function Folded({ name, findings }: { name: string; findings: Finding[] }) {
  if (!findings.length) return null;
  return (
    <details className="fold">
      <summary className="shead">
        {name} <span>{findings.length}</span>
      </summary>
      <ul className="lines">
        {findings.map(f => (
          <Found key={f.claim.id} finding={f} />
        ))}
      </ul>
    </details>
  );
}

// How often I agreed with it, over every article so far: this is how the
// checker is measured, so the list can be copied out.
function Measure({ judge }: { judge: Judge }) {
  const all = Object.values(judge.judged);
  if (!all.length) return null;
  const copy = async () => flash((await copyText(judgements(all))) ? "judgements copied" : "couldn't copy that");
  return (
    <p className="meta">
      you agreed with {all.filter(j => j.agree).length} of {all.length} ·{" "}
      <button type="button" className="textlink" onClick={copy}>
        copy them
      </button>
    </p>
  );
}

async function textOf(file: File): Promise<string> {
  const res = await fetch("/api/wiki/sources/file", { method: "POST", body: file }).catch(() => null);
  const answer = await res?.json().catch(() => null);
  if (!res?.ok || typeof answer?.text !== "string") throw new Error(answer?.error || "couldn’t read that file");
  return answer.text;
}

const KINDS = ["title or link", "markup", "document"] as const;

export function Sources() {
  const [kind, setKind] = useState<(typeof KINDS)[number]>("title or link");
  const [title, setTitle] = useState("");
  const [markup, setMarkup] = useState("");
  const [doc, setDoc] = useState({ name: "", text: "" });
  const [reading, setReading] = useState(false); // a chosen file is being read
  const [run, setRun] = useState<Run | null>(null);
  const [goal, setGoal] = useState(0); // how many will be read when this run ends, or 0 when nothing's running
  const [error, setError] = useState("");
  const judge = useJudged(run?.name ?? "");
  // The check under way. Stopping it, or leaving, stops the server paying too.
  const work = useRef<AbortController | null>(null);

  useEffect(() => {
    setRun(recall());
    return () => work.current?.abort();
  }, []);

  function keep(next: Run | null) {
    setRun(next);
    remember(next);
  }

  // Reads the next claims of `from`, or the first of a new one.
  async function check(from: Run) {
    work.current?.abort();
    const { signal } = (work.current = new AbortController());
    let now = from;
    let finished = false;
    setError("");
    setRun(now);
    setGoal(-1);
    try {
      const body = { ...from.body, skip: from.findings.map(f => f.claim.id) };
      for await (const event of events<CheckEvent>("/api/wiki/sources", body, signal)) {
        if (event.type === "error") throw new Error(event.message);
        if (event.type === "done") finished = true;
        else {
          if (event.type === "finding") now = { ...now, findings: [...now.findings, event.finding] };
          else {
            const { title, link, claims, uncited, most } = event;
            // carrying on reads the same revision, whatever's been edited since
            now = { ...now, body: link ? { title: link } : now.body, name: title || now.name, link, claims, uncited, most };
            setGoal(Math.min(claims, now.findings.length + most));
          }
          keep(now);
        }
      }
      if (signal.aborted) return;
      if (!finished) throw new Error("the connection dropped");
    } catch (err) {
      if (signal.aborted) return;
      const why = err instanceof Error ? err.message : "no reason given";
      setError(now.claims ? `the check stopped: ${why}` : why);
      if (!now.claims) setRun(null); // it never started: back to the form
    }
    setGoal(0);
  }

  function stop() {
    work.current?.abort();
    setGoal(0);
    if (!run?.claims) setRun(null);
  }

  // A check is paid for, so clearing one can be undone.
  function reset() {
    stop();
    setError("");
    if (run?.findings.length) flash("cleared", { ms: 8000, action: { label: "undo", run: () => keep(run) } });
    keep(null);
  }

  async function choose(file: File | undefined) {
    if (!file || reading) return;
    setError("");
    if (/\.doc$/i.test(file.name)) return setError("that’s an old word file. save it as .docx and choose that instead");
    const packed = /\.(pdf|docx)$/i.test(file.name);
    if (!packed && !/\.(txt|text|md)$/i.test(file.name)) return setError("only .docx, .pdf and .txt files can be read");
    setReading(true);
    try {
      setDoc({ name: file.name, text: packed ? await textOf(file) : await file.text() });
    } catch (err) {
      setError(err instanceof Error ? err.message : "couldn’t read that file");
    }
    setReading(false);
  }

  const asked: { body: Body; name: string; ready: boolean } =
    kind === "title or link"
      ? { body: { title }, name: title.trim(), ready: !!title.trim() }
      : kind === "markup"
        ? { body: { text: markup, kind: "article" }, name: "pasted article", ready: !!markup.trim() }
        : { body: { text: doc.text, kind: "document" }, name: doc.name || "pasted document", ready: !!doc.text.trim() };

  if (!run) {
    return (
      <main>
        <form
          className="form column wiki-stack"
          onSubmit={e => {
            e.preventDefault();
            if (asked.ready) check({ body: asked.body, name: asked.name, claims: 0, uncited: 0, most: 0, findings: [] });
          }}
          onKeyDown={submitOnModEnter}
        >
          <p className="note">opens the source behind each citation and shows what it says beside the claim. it gives evidence for you to judge, and never edits an article.</p>
          <div className="switch" role="group" aria-label="what to check">
            {KINDS.map(k => (
              <button
                key={k}
                type="button"
                aria-pressed={k === kind}
                onClick={() => {
                  setKind(k);
                  setError("");
                }}
              >
                {k}
              </button>
            ))}
          </div>
          {kind === "title or link" && (
            <div>
              <label className="label" htmlFor="sources-title">
                Wikipedia article
              </label>
              <input id="sources-title" value={title} onChange={e => setTitle(e.target.value)} placeholder="its title, or a link to it" autoComplete="off" spellCheck={false} />
            </div>
          )}
          {kind === "markup" && (
            <div>
              <label className="label" htmlFor="sources-markup">
                article markup
              </label>
              <textarea
                id="sources-markup"
                value={markup}
                onChange={e => setMarkup(e.target.value)}
                rows={14}
                placeholder="paste from Wikipedia’s source editor, a section or the whole page"
                spellCheck={false}
              />
            </div>
          )}
          {kind === "document" && (
            <>
              <FileDrop className="" accept=".txt,.text,.md,.pdf,.docx,text/plain" disabled={reading} onFile={choose}>
                <b>{reading ? "reading it…" : doc.name || "choose a file"}</b>
                <span className="note">{doc.name ? "or drop another" : "or drop it here"} · .docx, .pdf or .txt</span>
              </FileDrop>
              <div>
                <label className="label" htmlFor="sources-doc">
                  or its text
                </label>
                <textarea
                  id="sources-doc"
                  value={doc.text}
                  onChange={e => setDoc({ ...doc, text: e.target.value })}
                  rows={12}
                  placeholder="paste the document, with its footnotes or references"
                  spellCheck={false}
                />
              </div>
            </>
          )}
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <button type="submit" className="btn primary" disabled={!asked.ready}>
              check sources
            </button>
          </div>
          <Measure judge={judge} />
        </form>
      </main>
    );
  }

  const { findings, claims } = run;
  const by = (v: Verdict) => findings.filter(f => f.verdict === v);
  const problems = PROBLEMS.map(([verdict, name]) => ({ name, found: by(verdict) })).filter(p => p.found.length);
  const left = claims - findings.length;

  return (
    <main className="wiki-stack">
      <div className="column">
        <p className="verdict">
          <b>{run.link ? <Out className="textlink" href={run.link}>{run.name}</Out> : run.name}</b>
        </p>
        <p className="meta" aria-live="polite">
          {goal < 0
            ? "finding the citations…"
            : goal
              ? `reading sources… ${findings.length} of ${goal}`
              : claims
                ? `${findings.length} of ${plural(claims, "cited claim")} read`
                : "no citations found in that"}
          {goal >= 0 && run.uncited > 0 && ` · ${plural(run.uncited, "sentence")} with no citation`}
        </p>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="form-actions">
        {goal ? (
          <button type="button" className="btn" onClick={stop}>
            stop
          </button>
        ) : (
          <>
            {left > 0 && (
              <button type="button" className="btn primary" onClick={() => check(run)}>
                check the next {Math.min(left, run.most)}
              </button>
            )}
            <button type="button" className="btn" onClick={reset}>
              start over
            </button>
          </>
        )}
      </div>
      {!goal && findings.length > 0 && !problems.length && <p>no problems found in the sources that could be read.</p>}
      {problems.map(({ name, found }) => (
        <section key={name}>
          <h2 className="shead">
            {name} <span>{found.length}</span>
          </h2>
          <ul className="lines">
            {found.map(f => (
              <Found key={f.claim.id} finding={f} judge={judge} />
            ))}
          </ul>
        </section>
      ))}
      <Folded name="can’t open" findings={by("can't open")} />
      <Folded name="no citation of its own" findings={by("no citation")} />
      <Folded name="supported" findings={by("supported")} />
      <div>
        <Measure judge={judge} />
        <p className="hint">this is evidence for you to judge. it never edits an article.</p>
      </div>
    </main>
  );
}
