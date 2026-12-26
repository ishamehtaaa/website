// Finds the parts of a long source worth reading for one claim. Plain word
// matching, weighted by how rare a word is in this source, with numbers and
// names counting extra: a claim's date or surname is what gives it away.

const FEW = new Set("the a an and or of in on at to for from by with as is was were are be been has had have it its he she his her they their this that which who whom not but also than then into over after before during while when where about between under more most other some such only first new one two".split(" "));

const words = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
// "founded" and "founding" are one word here
const stem = (w: string) => (/\d/.test(w) || w.length < 5 ? w : w.replace(/(?:ations?|ings?|ments?|edly|ies|ed|es|ly|s)$/, ""));
const terms = (s: string) => words(s).filter(w => !FEW.has(w) && (w.length > 1 || /\p{N}/u.test(w))).map(stem);

const PIECE = 900; // characters, about a paragraph

// Every character ends up in a piece: Chinese and Japanese have no spaces to
// split at, and a piece that went missing would make a true claim look false.
function split(text: string): string[] {
  const out: string[] = [];
  let now = "";
  for (const part of text.split(/\n+/).flatMap(p => (p.length > PIECE * 2 ? p.match(/[\s\S]{1,900}(?:\s|$|(?<=[。！？]))|[\s\S]{900}/g)! : [p]))) {
    if (now && now.length + part.length > PIECE) {
      out.push(now);
      now = "";
    }
    now += (now && "\n") + part.trim();
  }
  if (now) out.push(now);
  return out;
}

// The source, whole when it's within `budget` characters. Otherwise its
// opening and the pieces that match best, in their own order, with […] where
// something was left out.
export function passages(source: string, claim: string, context: string, budget: number): { text: string; cut: boolean } {
  const text = source.trim();
  if (text.length <= budget) return { text, cut: false };
  const pieces = split(text);
  const counts = pieces.map(p => {
    const n = new Map<string, number>();
    for (const t of terms(p)) n.set(t, (n.get(t) ?? 0) + 1);
    return n;
  });
  const inPieces = new Map<string, number>();
  for (const c of counts) for (const t of c.keys()) inPieces.set(t, (inPieces.get(t) ?? 0) + 1);
  const names = new Set((claim.match(/(?<!^|[.!?] )\p{Lu}[\p{L}’'-]+/gu) ?? []).flatMap(terms));
  const want = new Map<string, number>();
  for (const t of terms(context)) want.set(t, 0.25);
  for (const t of terms(claim)) want.set(t, /\d/.test(t) ? 2 : names.has(t) ? 1.5 : 1);
  const score = counts.map(c => {
    let s = 0;
    for (const [t, w] of want) {
      const n = c.get(t);
      if (n) s += w * Math.log(1 + pieces.length / inPieces.get(t)!) * (n / (n + 1));
    }
    return s;
  });
  const pick = new Set([0]);
  let used = pieces[0].length;
  const take = (i: number) => {
    if (i < 0 || i >= pieces.length || pick.has(i) || used + pieces[i].length > budget) return;
    pick.add(i);
    used += pieces[i].length;
  };
  // a match and what's either side of it, since the answer is often next door
  for (const i of [...score.keys()].sort((a, b) => score[b] - score[a])) {
    if (used > budget - 200 || !score[i]) break;
    take(i);
    take(i + 1);
    take(i - 1);
  }
  // nothing else matches, as in a source in another language: read on from the top
  for (let i = 0; i < pieces.length && used < budget - 200; i++) take(i);
  const order = [...pick].sort((a, b) => a - b);
  return { text: order.map((i, k) => (k && order[k - 1] !== i - 1 ? "[…]\n" : "") + pieces[i]).join("\n") + (order.at(-1) === pieces.length - 1 ? "" : "\n[…]"), cut: true };
}

// ---- is this quote really in the source? ----

const flat = (s: string) => {
  let out = "";
  const at: number[] = [];
  for (let i = 0; i < s.length; i++) {
    for (const c of s[i].normalize("NFKD").toLowerCase()) if (/[\p{L}\p{N}]/u.test(c)) (out += c), at.push(i);
  }
  return { out, at };
};

// The source's own words for `quote`, whatever happened to its spacing and
// punctuation, or undefined when they aren't there.
export function findQuote(source: string, quote: string): string | undefined {
  const parts = quote.split(/\s*(?:\[?…\]?|\[?\.\.\.\]?)\s*/).filter(p => flat(p).out.length > 7);
  if (!parts.length) return;
  const { out, at } = flat(source);
  const found = parts.map(p => {
    const want = flat(p).out;
    const i = out.indexOf(want);
    if (i < 0) return;
    let end = at[i + want.length - 1] + 1;
    if (/[.!?”"’')\]%]/.test(source[end] ?? "")) end++;
    return source.slice(at[i], end).replace(/\s+/g, " ").trim();
  });
  return found.every(f => f) ? found.join(" … ") : undefined;
}
