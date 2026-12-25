// Wikipedia markup, read just well enough to rewrite the prose in it without
// touching the rest. Claude never sees markup: refs go to it as [n] markers
// (rules.ts already says to keep those with their claims), links and bold as
// their plain words, and restore() puts the exact originals back. Headings,
// infoboxes, tables, images, lists and block quotes aren't sent at all.
// Plain text passes through unchanged. The server and the evals use this. The
// page only shows what the server read.

type Tok =
  | { kind: "text"; raw: string; label: string }
  | { kind: "mark"; raw: string; label: string } // a ref or a template with no words of its own
  | { kind: "wrap"; raw: string; label: string } // a link, bold, {{convert}}: words with markup round them
  | { kind: "block"; raw: string; label: string } // an infobox, a table, an image…
  | { kind: "hide"; raw: string; label: string }; // stray quote marks

const BLOCK_TEMPLATE = /^(infobox|taxobox|speciesbox|short description|use \w+ (dates|english)|reflist|authority control|defaultsort)/i;
const DASH = /^(snd|spnd|spaced ndash|dash)$/;
const SPAN_TAGS = "ref|math|nowiki|code|gallery|blockquote|poem|score|timeline|syntaxhighlight";
const BLOCK_TAGS = /^<(gallery|blockquote|poem|score|timeline|syntaxhighlight)/i;

// Where the bracket opened at `at` closes (just past it), or -1.
function closing(s: string, at: number, open: string, close: string): number {
  let depth = 0;
  for (let i = at; i < s.length; ) {
    if (s.startsWith(open, i)) (depth++, (i += open.length));
    else if (s.startsWith(close, i)) {
      i += close.length;
      if (--depth === 0) return i;
    } else i++;
  }
  return -1;
}

// A template's name and unnamed parameters, split at its own pipes only.
function template(raw: string) {
  const parts: string[] = [""];
  const inner = raw.slice(2, -2);
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const two = inner.slice(i, i + 2);
    if (two === "{{" || two === "[[") depth++;
    if (two === "}}" || two === "]]") depth--;
    if (inner[i] === "|" && depth <= 0) parts.push("");
    else parts[parts.length - 1] += inner[i];
  }
  const [name = "", ...rest] = parts.map(p => p.trim());
  return { name, args: rest.filter(p => !/^[\w -]+=/.test(p)) };
}

// The words a template shows, for the few that sit in the middle of a sentence.
function templateWords(raw: string): string | null {
  const { name, args } = template(raw);
  const key = name.toLowerCase();
  if (/^(convert|cvt)$/.test(key) && args.length >= 2 && /^[\d.,]+$/.test(args[0])) return `${args[0]} ${args[1]}`;
  if (/^(lang|langx|transliteration)$/.test(key)) return words(args[1] ?? "") || null;
  if (/^lang-/.test(key) || /^(nowrap|nobr|ill|interlanguage link|small)$/.test(key)) return words(args[0] ?? "") || null;
  if (DASH.test(key)) return " – ";
  if (/^(circa|c\.)$/.test(key) && args[0]) return `c. ${args[0]}`;
  return null;
}

const SELF_CLOSED = /<!--[\s\S]*?-->|<ref\b[^<>]*\/>/iy;
const SPAN = new RegExp(`<(${SPAN_TAGS})\\b[^>]*>[\\s\\S]*?</\\1\\s*>`, "iy");
const EXTERNAL = /\[(?:https?:)?\/\/[^\s\]]+(?:\s+([^\]]*))?\]/y;
const QUOTED = /('{5}|'{2,3})(?!')([^\n]*?[^\n'])\1(?!')/y;
const QUOTES = /'{2,}/y;
const LOWER = /[a-z]+/y;
const matchAt = (re: RegExp, s: string, i: number) => ((re.lastIndex = i), re.exec(s));

// Only spaces between here and the start, or the end, of the line.
const startsLine = (s: string, i: number) => !s.slice(s.lastIndexOf("\n", i - 1) + 1, i).trim();
const endsLine = (s: string, i: number) => {
  const end = s.indexOf("\n", i);
  return !s.slice(i, end < 0 ? undefined : end).trim();
};

const words = (s: string): string => tokenize(s).map(t => t.label).join("");

export function tokenize(s: string): Tok[] {
  const out: Tok[] = [];
  let text = "";
  const add = (kind: Exclude<Tok["kind"], "text">, raw: string, label = "") => {
    if (text) out.push({ kind: "text", raw: text, label: text });
    text = "";
    out.push({ kind, raw, label });
  };
  for (let i = 0; i < s.length; ) {
    const c = s[i];
    if (c !== "<" && c !== "{" && c !== "[" && c !== "'") {
      text += c;
      i++;
      continue;
    }
    let m: RegExpExecArray | null;
    let end: number;
    if ((m = matchAt(SELF_CLOSED, s, i))) {
      add("mark", m[0]);
      i += m[0].length;
    } else if ((m = matchAt(SPAN, s, i))) {
      add(BLOCK_TAGS.test(m[0]) ? "block" : "mark", m[0]);
      i += m[0].length;
    } else if (s.startsWith("{|", i) && startsLine(s, i) && (end = closing(s, i, "{|", "|}")) > 0) {
      add("block", s.slice(i, end));
      i = end;
    } else if (s.startsWith("{{", i) && (end = closing(s, i, "{{", "}}")) > 0) {
      const raw = s.slice(i, end);
      const alone = startsLine(s, i) && endsLine(s, end);
      const label = templateWords(raw);
      if (alone || BLOCK_TEMPLATE.test(raw.slice(2).trim())) add("block", raw);
      else if (label) add("wrap", raw, label);
      else add("mark", raw);
      i = end;
    } else if (s.startsWith("[[", i) && (end = closing(s, i, "[[", "]]")) > 0) {
      let raw = s.slice(i, end);
      if (/^\[\[\s*(file|image|category)\s*:/i.test(raw)) add("block", raw);
      else {
        const tail = matchAt(LOWER, s, end)?.[0] ?? ""; // [[dog]]s reads "dogs"
        const inner = raw.slice(2, -2);
        const pipe = inner.indexOf("|");
        raw += tail;
        const label = words(pipe < 0 ? inner.replace(/^:/, "") : inner.slice(pipe + 1)) + tail;
        add(label.trim() ? "wrap" : "mark", raw, label.trim() ? label : "");
        end += tail.length;
      }
      i = end;
    } else if ((m = matchAt(EXTERNAL, s, i))) {
      if (m[1]) add("wrap", m[0], words(m[1]));
      else add("mark", m[0]);
      i += m[0].length;
    } else if ((m = matchAt(QUOTED, s, i)) && tokenize(m[2]).every(t => t.kind === "text" || t.kind === "wrap")) {
      add("wrap", m[0], words(m[2]));
      i += m[0].length;
    } else if ((m = matchAt(QUOTES, s, i))) {
      add("hide", m[0]);
      i += m[0].length;
    } else {
      text += c;
      i++;
    }
  }
  if (text) out.push({ kind: "text", raw: text, label: text });
  return out;
}

// ---- the text in lines, each either prose or left alone ----

type Line = { keep: boolean; toks: Tok[] };

function lines(s: string): Line[] {
  const rows: Tok[][] = [[]];
  for (const t of tokenize(s)) {
    if (t.kind !== "text") {
      rows[rows.length - 1].push(t);
      continue;
    }
    t.raw.split("\n").forEach((part, i) => {
      if (i) {
        rows[rows.length - 1].push({ kind: "text", raw: "\n", label: "\n" });
        rows.push([]);
      }
      if (part) rows[rows.length - 1].push({ kind: "text", raw: part, label: part });
    });
  }
  const out: Line[] = [];
  for (const row of rows) {
    const raw = row.map(t => t.raw).join("");
    if (/^([*#:;]|={2,}[^\n]+={2,}\s*$|__[A-Z]+__)/.test(raw)) {
      out.push({ keep: true, toks: row });
      continue;
    }
    // an image at the start of a paragraph stays put, the paragraph is prose
    for (const t of row) {
      const keep = t.kind === "block";
      const last = out.at(-1);
      if (last && !keep && !last.keep) last.toks.push(t);
      else out.push({ keep, toks: [t] });
    }
  }
  return out;
}

// Prose split after each blank line.
function paragraphs(toks: Tok[]): Tok[][] {
  const out: Tok[][] = [[]];
  toks.forEach((t, i) => {
    const last = out.at(-1)!;
    last.push(t);
    const blank = t.raw === "\n" && toks[i - 1]?.raw === "\n";
    if (blank && last.some(x => x.raw.trim())) out.push([]);
  });
  return out;
}

// ---- for the rewriter ----

type Part = { start: number; end: number; raw: string; kind: Tok["kind"]; label: string }; // where a token sits in the run's text
export type Run = { ai: boolean; text: string; parts: Part[]; marks: Map<number, string>; wraps: { raw: string; label: string }[]; base: number };
export type Piece = { keep: string } | { run: Run };

const MIN_WORDS = 12; // less than this isn't worth a rewrite
export const countWords = (s: string) => (s.match(/[\p{L}\p{N}’'-]+/gu) || []).length;

// The article in order: what to leave exactly as it is, and the runs of prose
// for Claude, split where paragraphs change between AI and not. Joined back up,
// the raw parts are the article.
export function pieces(article: string, isAI: (paragraph: string) => boolean): Piece[] {
  // plain text can have its own [3]s: number ours after them
  const base = Math.max(0, ...[...article.matchAll(/\[(\d{1,4})\]/g)].map(m => Number(m[1])));
  let n = base;
  const out: Piece[] = [];
  const keep = (raw: string) => {
    const last = out.at(-1);
    if (!raw) return;
    if (last && "keep" in last) last.keep += raw;
    else out.push({ keep: raw });
  };
  let toks: Tok[] = [];
  let ai = false;
  const flush = () => {
    const raw = toks.map(t => t.raw).join("");
    const body = toks.map(t => t.label).join("");
    if (countWords(body) < MIN_WORDS) keep(raw);
    else {
      const marks = new Map<number, string>();
      const wraps: Run["wraps"] = [];
      const parts: Part[] = [];
      let text = "";
      const [from, to] = [toks.findIndex(t => t.raw.trim()), toks.findLastIndex(t => t.raw.trim()) + 1];
      for (const t of toks.slice(from, to)) {
        if (t.kind === "mark") marks.set(++n, t.raw);
        if (t.kind === "wrap" && t.label.trim()) wraps.push({ raw: t.raw, label: t.label });
        const label = t.kind === "mark" ? `[${n}]` : t.label;
        parts.push({ start: text.length, end: text.length + label.length, raw: t.raw, kind: t.kind, label });
        text += label;
      }
      const rawOf = (some: Tok[]) => some.map(t => t.raw).join("");
      keep(rawOf(toks.slice(0, from)));
      out.push({ run: { ai, text, parts, marks, wraps, base } });
      keep(rawOf(toks.slice(to)));
    }
    toks = [];
  };
  for (const line of lines(article)) {
    if (line.keep) {
      flush();
      keep(line.toks.map(t => t.raw).join(""));
      continue;
    }
    for (const para of paragraphs(line.toks)) {
      const plain = tidy(para.map(t => t.label).join("")).trim();
      if (plain && toks.some(t => t.raw.trim()) && isAI(plain) !== ai) flush();
      if (plain) ai = isAI(plain);
      toks.push(...para);
    }
  }
  flush();
  return out;
}

const refName = (raw: string) => raw.match(/^<ref\b[^>]*?\bname\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'/>]+))/i)?.slice(1).find(Boolean);
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A run's rewrite with its markup back: every [n] is its ref again, and the
// first mention of each linked or bold phrase is linked or bold again.
export function restore(text: string, run: Run): string {
  const used = new Set<number>();
  const mark = (n: number): string => {
    const raw = run.marks.get(n);
    if (raw === undefined) return n > run.base ? "" : `[${n}]`; // made up, or the draft's own
    const name = refName(raw);
    if (used.has(n) && name) return `<ref name="${name}" />`;
    used.add(n);
    return raw;
  };
  let segs: { s: string; done: boolean }[] = [];
  let at = 0;
  for (const m of text.matchAll(/\[(\d{1,4}(?:\s*[,–-]\s*\d{1,4})*)\]/g)) {
    segs.push({ s: text.slice(at, m.index), done: false });
    const nums: number[] = [];
    for (const part of m[1].split(",")) {
      const [a, b = a] = part.split(/[–-]/).map(Number);
      for (let n = a; n <= Math.min(b, a + 50); n++) nums.push(n);
    }
    segs.push({ s: nums.map(mark).join(""), done: true });
    at = m.index + m[0].length;
  }
  segs.push({ s: text.slice(at), done: false });

  // longest first, so "New York City" isn't taken by "New York"
  for (const w of [...run.wraps].sort((a, b) => b.label.length - a.label.length)) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escRe(w.label)}(?![\\p{L}\\p{N}])`, "u");
    const i = segs.findIndex(g => !g.done && re.test(g.s));
    if (i < 0) continue;
    const { s } = segs[i];
    const start = s.search(re);
    segs = segs.toSpliced(i, 1, { s: s.slice(0, start), done: false }, { s: w.raw, done: true }, { s: s.slice(start + w.label.length), done: false });
  }
  return segs.map(g => g.s).join("");
}

export type Edit = { find: string; replace: string };

// A run with a few of its sentences changed. Everything outside them is the
// original, character for character.
export function applyEdits(run: Run, edits: Edit[]): string {
  const spans: { from: number; to: number; replace: string }[] = [];
  for (const { find, replace } of edits) {
    let from = run.text.indexOf(find);
    if (!find.trim() || from < 0 || run.text.indexOf(find, from + 1) >= 0) continue; // not there, or no telling which
    // a number the sentence never had is made up
    const had = numbers(find);
    if ([...numbers(replace)].some(n => !had.has(n))) continue;
    let to = from + find.length;
    // a link or a ref goes whole or not at all
    for (const p of run.parts) {
      if (p.kind === "text" || p.end <= from || p.start >= to) continue;
      from = Math.min(from, p.start);
      to = Math.max(to, p.end);
    }
    const text = run.text.slice(from, run.text.indexOf(find)) + replace.trim() + run.text.slice(run.text.indexOf(find) + find.length, to);
    if (!text && run.text[to] === " ") to++;
    if (spans.some(s => from < s.to && to > s.from)) continue;
    spans.push({ from, to, replace: text });
  }
  spans.sort((a, b) => a.from - b.from);

  // the original's own markup between two places in the text
  const raw = (from: number, to: number) =>
    run.parts
      .map(p => {
        if (p.kind === "text") return p.raw.slice(Math.max(0, from - p.start), Math.max(0, to - p.start));
        return p.start >= from && p.end <= to && (p.start < to || to === run.text.length) ? p.raw : "";
      })
      .join("");
  let out = "";
  let at = 0;
  for (const s of spans) {
    const inside = run.parts.filter(p => p.kind === "wrap" && p.start >= s.from && p.end <= s.to);
    out += raw(at, s.from) + restore(s.replace, { ...run, wraps: inside });
    at = s.to;
  }
  return out + raw(at, run.text.length);
}

// Headings with nothing left under them, once their prose is gone.
export function dropEmptySections(article: string): string {
  const empty = /^(={2,})[^=\n][^\n]*?\1[ \t]*\n\s*(?=(={2,})[^=\n]|(?![\s\S]))/gm;
  for (;;) {
    const next = article.replace(empty, (all, level: string, after?: string) => (after && after.length > level.length ? all : ""));
    if (next === article) return article.trimEnd();
    article = next;
  }
}

const REF = /<ref\b[^<>]*\/>|<ref\b[^>]*>[\s\S]*?<\/ref\s*>/gi;

// <ref name="x" /> needs the full <ref name="x">…</ref> somewhere. When the
// rewrite cut the sentence that had it, move it to the next one that uses it.
export function mendRefs(source: string, result: string): string {
  const full = (s: string) => new Map([...s.matchAll(REF)].flatMap(([r]) => (!r.endsWith("/>") && refName(r) ? [[refName(r)!, r]] : [])));
  const have = full(result);
  for (const [name, raw] of full(source)) {
    if (have.has(name)) continue;
    let done = false;
    result = result.replace(REF, r => (!done && refName(r) === name ? ((done = true), raw) : r));
  }
  return result;
}

// ---- for reading ----

export type Bit = { text: string } | { note: string }; // words, or a ref's number
export type Para = { kind: "text" | "head" | "kept"; bits: Bit[]; plain: string };

const tidy = (s: string) => s.replace(/<\/?[a-z][^<>]*>/gi, "").replace(/&nbsp;/g, " ");

// The article as you'd read it: paragraphs, headings, and a word for each
// thing that isn't prose. `plain` is the words alone, for the detector.
export function read(article: string): Para[] {
  const out: Para[] = [];
  const notes = new Map<string, number>();
  let para: Para | null = null;
  const start = () => (para ??= (out.push({ kind: "text", bits: [], plain: "" }), out.at(-1)!));
  for (const line of lines(article)) {
    const raw = line.toks.map(t => t.raw).join("");
    const head = line.keep && raw.match(/^(={2,})\s*(.+?)\s*\1\s*$/);
    if (head) {
      const plain = tidy(words(head[2]));
      out.push({ kind: "head", bits: [{ text: plain }], plain });
      para = null;
      continue;
    }
    if (line.keep && line.toks.every(t => t.kind === "block")) {
      for (const t of line.toks) out.push({ kind: "kept", bits: [{ text: blockName(t.raw) }], plain: "" });
      para = null;
      continue;
    }
    if (line.keep) para = null; // a list item is its own paragraph
    for (const t of line.toks) {
      if (t.kind === "mark") {
        if (!/^<ref/i.test(t.raw)) continue;
        const key = refName(t.raw) ?? t.raw;
        if (!notes.has(key)) notes.set(key, notes.size + 1);
        start().bits.push({ note: String(notes.get(key)) });
        continue;
      }
      t.label.split(/(\n\s*\n|\n)/).forEach(part => {
        if (/^\n/.test(part)) para = part === "\n" && !line.keep ? para : null;
        const s = tidy(part === "\n" ? " " : /^\n/.test(part) ? "" : part);
        if (!s || (!para && !s.trim())) return;
        const p = start();
        const last = p.bits.at(-1);
        if (last && "text" in last) last.text += s;
        else p.bits.push({ text: s });
        p.plain += s;
      });
      if (t.raw === "\n" && blankNext(line.toks, t)) para = null;
    }
    if (line.keep) para = null;
  }
  return out.filter(p => p.kind !== "text" || p.plain.trim());
}

// Two newlines in a row (with only spaces between) end a paragraph.
function blankNext(toks: Tok[], t: Tok): boolean {
  for (let i = toks.indexOf(t) + 1; i < toks.length; i++) {
    if (toks[i].raw === "\n") return true;
    if (toks[i].raw.trim()) return false;
  }
  return false;
}

function blockName(raw: string): string {
  if (raw.startsWith("{|")) return "table";
  if (raw.startsWith("{{")) return template(raw).name.toLowerCase();
  if (raw.startsWith("[[")) return raw.slice(2).split(":")[0].trim().toLowerCase() === "category" ? "category" : "image";
  return raw.match(/^<(\w+)/)?.[1].toLowerCase() ?? "markup";
}

export const proseOf = (paras: Para[]) =>
  paras
    .filter(p => p.kind === "text")
    .map(p => p.plain.trim())
    .join("\n\n");
export const plainText = (article: string) => proseOf(read(article));

// ---- what a rewrite left out ----

type Markup = Map<string, { raw: string; name: string }>;

const refWords = (raw: string) => {
  const title = raw.match(/\|\s*title\s*=\s*([^|}]+)/i)?.[1];
  const bare = tidy(words(raw.replace(/^<ref[^>]*>|<\/ref\s*>$/gi, ""))).trim();
  const url = raw.match(/https?:\/\/(?:www\.)?([^/\s|}\]]+)/i)?.[1];
  return (title && tidy(words(title)).trim()) || bare || url || refName(raw) || "a ref";
};

function markup(s: string) {
  const refs: Markup = new Map();
  const links: Markup = new Map();
  const other: Markup = new Map();
  const walk = (text: string) => {
    for (const t of tokenize(text)) {
      if (t.kind === "text" || t.kind === "hide" || t.raw.startsWith("<!--")) continue;
      if (t.raw.startsWith("{{") && DASH.test(template(t.raw).name.toLowerCase())) continue;
      if (/^<ref/i.test(t.raw)) {
        const key = refName(t.raw) ?? t.raw;
        // the full ref says more than a reuse of it
        if (!refs.has(key) || !t.raw.endsWith("/>")) refs.set(key, { raw: t.raw, name: refWords(t.raw) });
      } else if (t.raw.startsWith("[[")) {
        const target = t.raw.slice(2).split(/[|\]]/)[0].trim();
        links.set(target[0]?.toUpperCase() + target.slice(1), { raw: t.raw, name: t.label || target });
      } else if (t.raw.startsWith("''")) walk(t.raw.replace(/^'+|'+$/g, ""));
      else other.set(t.raw, { raw: t.raw, name: t.raw.startsWith("{{") ? `{{${template(t.raw).name}}}` : t.label || blockName(t.raw) });
    }
  };
  walk(s);
  return { refs, links, other };
}

const MONTH = "January|February|March|April|May|June|July|August|September|October|November|December";
const DATE = new RegExp(`\\b(?:(\\d{1,2}) (${MONTH})|(${MONTH}) (\\d{1,2})),? (\\d{4})\\b`, "g");
const dates = (s: string) => new Map([...s.matchAll(DATE)].map(m => [`${m[1] ?? m[4]} ${m[2] ?? m[3]} ${m[5]}`, m[0]]));
const numbers = (s: string) => new Set(s.replace(DATE, " ").replace(/\[\d+\]/g, " ").match(/\d+(?:[.,:]\d+)*/g) ?? []);

const WORD = "\\p{Lu}(?:\\.(?=\\s?\\p{Lu})|[\\p{L}\\p{N}’'-]*)"; // or an initial
const NAME = new RegExp(`${WORD}(?:[ \\t]+(?:(?:of|the|de|la|von|van|al)[ \\t]+){0,2}${WORD})*`, "gu");
const bareName = (s: string) => s.replace(/^(?:The|A|An|In|On|At|By|For|From|Her|His|Its|Their|After|Before|During|When|While|As|He|She|It|They|This|These|Today)\s+/, "").replace(/(?:['’]s|[.'’-])+$/, "");

// Names, leaving out a lone capitalised word that only starts a sentence.
function names(s: string): Set<string> {
  const out = new Set<string>();
  for (const m of s.matchAll(NAME)) {
    const name = bareName(m[0]);
    const starts = /(^|[.!?:\n]["”’)\]]?\s*|["“(]\s*)$/.test(s.slice(0, m.index));
    if (name.length < 2 || (starts && !/\s/.test(name)) || new RegExp(`^(?:${MONTH})$`).test(name)) continue;
    out.add(name);
  }
  return out;
}

export type Cut = { sections: string[]; names: string[]; numbers: string[]; refs: string[]; links: string[]; other: string[]; added: string[] };

// What the original had that the rewrite doesn't, and any markup that's in
// the rewrite but never was in the original.
export function compare(source: string, result: string): Cut {
  const [a, b] = [plainText(source), plainText(result)];
  const [from, to] = [markup(source), markup(result)];
  const lost = (x: Markup, y: Markup) => [...new Set([...x].filter(([k]) => !y.has(k)).map(([, v]) => v.name))];
  const kept = dates(b);
  const digits = numbers(b);
  const years = new Set([...kept.keys()].map(d => d.slice(-4)));
  const low = b.toLowerCase();
  const heads = (s: string) => read(s).flatMap(p => (p.kind === "head" ? [p.plain] : []));
  const left = new Set(heads(result));
  return {
    sections: heads(source).filter(h => !left.has(h)),
    names: [...names(a)].filter(n => !low.includes(n.toLowerCase())),
    numbers: [...[...dates(a)].filter(([k]) => !kept.has(k)).map(([, shown]) => shown), ...[...numbers(a)].filter(n => !digits.has(n) && !years.has(n))],
    refs: lost(from.refs, to.refs),
    links: lost(from.links, to.links),
    other: lost(from.other, to.other),
    added: [...lost(to.refs, from.refs), ...lost(to.links, from.links), ...lost(to.other, from.other)],
  };
}
