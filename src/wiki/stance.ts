// stance.json compiled into regexes: what the /wiki page highlights (display
// only) and what the evals assert never survives a rewrite. It is never
// prompt material (rules.ts explains why the prompts work from a principle,
// not a list). To tighten what the evals catch, edit stance.json; the
// detector's Python side (../wiki-rewrite/ml, stance.py) reads the same file.

import raw from "./stance.json" with { type: "json" };

type Category = { key: string; terms?: string[]; regex?: string; flags?: string };

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const termRegex = (terms: string[]) =>
  new RegExp("\\b(?:" + [...terms].sort((a, b) => b.length - a.length).map(escRe).join("|") + ")\\b", "gi");

export const STANCE = (raw.categories as Category[]).map(cat => ({
  key: cat.key,
  re: cat.terms
    ? termRegex(cat.terms)
    : new RegExp(cat.regex ?? "", (cat.flags ?? "").includes("g") ? cat.flags : (cat.flags ?? "") + "g"),
}));

// Kept quotations are allowed to contain evaluative language. Blank them to
// same-length filler, so only the article's own voice is checked and match
// positions still line up with the original text.
export const maskQuotes = (s: string) => s.replace(/[“"][^“”"]*[”"]/g, m => " ".repeat(m.length));

export type Match = { start: number; end: number; cat: string };

// Every stance phrase in `text`, in order; the longest wins where two overlap.
export function findMatches(text: string): Match[] {
  const masked = maskQuotes(text);
  const all: Match[] = [];
  for (const cat of STANCE) {
    for (const m of masked.matchAll(new RegExp(cat.re.source, cat.re.flags))) {
      if (m[0]) all.push({ start: m.index, end: m.index + m[0].length, cat: cat.key });
    }
  }
  all.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const out: Match[] = [];
  let last = -1;
  for (const m of all) {
    if (m.start >= last) {
      out.push(m);
      last = m.end;
    }
  }
  return out;
}

// The distinct stance phrases in `text` by category, as [{ key, hits }].
export function stanceHits(text: string) {
  const masked = maskQuotes(text);
  const found: { key: string; hits: string[] }[] = [];
  for (const cat of STANCE) {
    const hits = masked.match(new RegExp(cat.re.source, cat.re.flags));
    if (hits) found.push({ key: cat.key, hits: [...new Set(hits)] });
  }
  return found;
}
