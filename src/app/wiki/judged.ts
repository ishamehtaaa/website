"use client";

import { useEffect, useState } from "react";
import type { Finding } from "@/wikicheck/types";

// What I made of each problem the checker showed: agree, or not a problem.
// Kept on this device across articles, since the share I agree with is how the
// checker is measured.

type Judged = Pick<Finding, "verdict" | "problem" | "quote" | "quoteUrl" | "reason"> & { agree: boolean; article: string; claim: string; urls: string[] };
type All = Record<string, Judged>;

const SAVED = "wiki-judged";
// the same claim checked again keeps its mark, unless the verdict changed
const keyOf = (f: Finding) => `${f.verdict}: ${f.claim.text}`;

export const judgedAs = (judged: All, f: Finding): boolean | undefined => judged[keyOf(f)]?.agree;

export type Judge = ReturnType<typeof useJudged>;
export function useJudged(article: string) {
  const [judged, setJudged] = useState<All>({});

  useEffect(() => {
    try {
      setJudged(JSON.parse(localStorage.getItem(SAVED) ?? "{}"));
    } catch {
      // blocked or garbled: start afresh
    }
  }, []);

  // Marks it, or takes the mark back when it's the one already there.
  function mark(f: Finding, agree: boolean) {
    const { [keyOf(f)]: was, ...rest } = judged;
    const { claim, verdict, problem, quote, quoteUrl, reason, sources } = f;
    const urls = sources.flatMap(s => s.url ?? []);
    const next = was?.agree === agree ? rest : { ...rest, [keyOf(f)]: { agree, article, claim: claim.text, verdict, problem, quote, quoteUrl, reason, urls } };
    setJudged(next);
    try {
      localStorage.setItem(SAVED, JSON.stringify(next));
    } catch {
      // full or blocked: the mark lasts until a refresh
    }
  }

  return { judged, mark };
}

// The judgements as plain text, to paste somewhere.
export function judgements(all: Judged[]): string {
  const one = (j: Judged) =>
    [
      `${j.agree ? "agree" : "not a problem"} (${j.verdict})`,
      `article: ${j.article}`,
      `claim: ${j.claim}`,
      j.problem && `in doubt: ${j.problem}`,
      `why: ${j.reason}`,
      j.quote && `quote: ${j.quote}`,
      ...(j.quoteUrl ? [j.quoteUrl] : j.urls).map(url => `source: ${url}`),
    ]
      .filter(Boolean)
      .join("\n");
  return [`agreed with ${all.filter(j => j.agree).length} of ${all.length}`, ...all.map(one)].join("\n\n") + "\n";
}
