// What the citation checker passes between its parts. It reads an article or a
// document (claims.ts), opens each source (open.ts), finds the passages worth
// reading (passages.ts) and asks Claude whether they back the claim (judge.ts).
// check.ts runs the lot. The /wiki page, the sweep and the evals share it.

export type Source = {
  id: string; // the same source cited twice has one id
  label: string; // the footnote number or name, as a reader sees it
  title?: string;
  author?: string;
  publisher?: string;
  date?: string;
  urls: string[]; // best first: the live page, then its archived copy
  doi?: string;
  pmid?: string;
  isbn?: string;
  pages?: string; // where in a book or paper
  quote?: string; // the |quote= an editor copied out
  raw: string;
};

export type Claim = {
  id: string;
  text: string; // the words this citation stands behind
  context: string; // the paragraph it's in, so "he" and "it" make sense
  section?: string;
  sources: Source[]; // every citation at the end of these words
  inherited?: true; // has no citation itself: these are the next sentence's
};

export type Reading = { title?: string; subject?: string; claims: Claim[]; uncited: number };

// A source that opened, or why it didn't. "partial" is an abstract, a preview
// or a page cut short by a paywall: what's missing from it proves nothing.
export type Opened =
  | { ok: true; url: string; text: string; title?: string; partial?: boolean; archived?: boolean }
  | { ok: false; why: "paywall" | "gone" | "blocked" | "book" | "no link" | "too big" | "unreadable" };

export type Verdict = "supported" | "partly" | "not supported" | "contradicted" | "can't open" | "no citation";

export type Finding = {
  claim: Claim;
  verdict: Verdict;
  problem?: string; // the exact words in the claim the source doesn't back
  quote?: string; // copied from the source, and checked to be in it
  quoteUrl?: string;
  reason: string; // one plain sentence
  sources: { id: string; url?: string; opened: boolean; partial?: boolean; why?: string }[];
};

// Claude had no usable answer to this one question. The rest can go on.
export class NoAnswer extends Error {}
export type Ask = (system: string, user: string, schema: object) => Promise<unknown>;
export type Open = (source: Source) => Promise<Opened>;
