import { tokenize } from "../rewrite/markup.ts";
import type { Claim, Reading, Source } from "./types.ts";

// Which words stand on which source. A citation covers what comes before it,
// back to the one before, in its own paragraph. The clause or sentence that
// carries it is one claim. Uncited sentences right before it are claims of
// their own with the same sources and an id like c12-1, so a wrong one can be
// told apart from a sentence that has the footnote on it.

type Mark = { at: number; sources: Source[]; whole?: boolean }; // no sources: "citation needed". whole: it backs the sentence it's in, not just the words before it
type Para = { kind: "prose" | "item" | "aside"; text: string; marks: Mark[]; keep: [number, number][]; section?: string; lead?: string }; // keep: never split in here
const para = (kind: Para["kind"], section?: string, text = ""): Para => ({ kind, text, marks: [], keep: [], ...(section && { section }) });

const BREAK = "\uE000"; // a <br>, or the gap between two items of a list in an infobox
const hide = (c: string) => String.fromCharCode(0xe100 + c.charCodeAt(0)); // an escaped < or [ that isn't markup
const show = (s: string) => s.replace(/[\uE100-\uE17F]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xe100));
const tidy = (s: string) =>
  show(s)
    .replace(/[\s\u00A0\u2009\u202F\uE000]+/g, " ")
    .replace(/\(\s*[;,]\s*/g, "(")
    .replace(/\s*\(\s*\)|\s*\[\s*\]/g, "")
    .replace(/ +([,.;:!?)](?!\d))/g, "$1")
    .replace(/,(?=[.;](?:\s|$))/g, "")
    .replace(/([([]) +/g, "$1")
    .trim();
const count = (s: string) => (s.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}’'.,-]*/gu) ?? []).length;

// ---- sentences ----

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
const END = /[.!?。]+["”’»)\]]*(?=\s|$)/g;
const SHORT =
  /(?:^|[\s(“"‘[–-])(?:\p{Lu}|(?:\p{L}\.)+\p{L}|Dr|Mr|Mrs|Ms|Prof|St|Sts|Sr|Jr|vs?|Nos?|Vol|pp?|eds?|al|Inc|Ltd|Co|Corp|Bros|Figs?|Gen|Col|Lt|Capt|Sgt|Maj|Rev|Hon|Gov|Sen|Rep|Pres|ca?|cf|approx|est|Arts?|Secs?|Ch|Mt|Ft|Dept|Univ|Assn|Cir|Ct|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|lit|resp|incl|fl|b|d|r|paras?)$/u;
const STARTS = /^["“‘(]?(?:The|A|An|In|On|At|By|For|From|He|She|It|They|We|This|These|That|Those|His|Her|Its|Their|After|Before|As|When|While|However|Although|During|Since|But|And|There|Under|With|Both|Some|Many|Most|Another|Other)\s/;

function sentences(p: Para): [number, number][] {
  const s = p.text;
  const keep = [...p.keep];
  for (const m of s.matchAll(/“[^“”]{1,900}”/g)) keep.push([m.index, m.index + m[0].length]);
  const marks = [...s.matchAll(/"/g)].map(m => m.index);
  if (marks.length % 2 === 0) for (let i = 0; i < marks.length; i += 2) keep.push([marks[i], marks[i + 1] + 1]);
  const cited = new Set(p.marks.map(m => m.at));
  const out: [number, number][] = [];
  let from = 0;
  for (const m of s.matchAll(END)) {
    const end = m.index + m[0].length;
    if (keep.some(([a, b]) => end > a && end < b)) continue;
    const next = s.slice(end).trimStart();
    if (next && !cited.has(end)) {
      if (!/^["“‘«([]*[\p{Lu}\p{Lo}\p{N}]/u.test(next)) continue;
      if (m[0] === "." && SHORT.test(s.slice(from, m.index)) && !STARTS.test(next)) continue;
    }
    out.push([from, end]);
    from = end;
  }
  if (s.slice(from).trim()) out.push([from, s.length]);
  return out.map(([a, b]) => [a + s.slice(a, b).search(/\S/), b]);
}

// ---- paragraphs to claims ----

const clause = (s: string) => tidy(s).replace(/^[\s,;:.)\]–—-]+|[\s,;:–—(-]+$/g, "");

const CONTEXT = 8000; // characters: past the longest paragraph anyone reads as one

function settle(paras: Para[]): Pick<Reading, "claims" | "uncited"> {
  const claims: Claim[] = [];
  let uncited = 0;
  let n = 0;
  for (const p of paras) {
    // some pasted documents are one long paragraph, and every claim in it is sent with this
    const whole = p.text.length <= CONTEXT ? tidy([p.lead, p.text].filter(Boolean).join(" ")) : "";
    const spans = sentences(p);
    const owner = (at: number) => spans.findLastIndex(([a]) => a < at);
    const marks = p.marks.map(m => (m.whole ? { ...m, at: spans[owner(m.at + 1)]?.[1] ?? m.at } : m)).sort((a, b) => a.at - b.at);
    let waiting: string[] = [];
    spans.forEach(([from, to], i) => {
      let last: Claim | undefined;
      const context = whole || tidy([p.lead, p.text.slice(Math.max(0, from - CONTEXT / 2), to + CONTEXT / 2)].filter(Boolean).join(" "));
      let [start, at] = [from, from];
      const mine = marks.filter(m => owner(m.at) === i);
      for (const m of mine) {
        let text = clause(p.text.slice(at, m.at));
        // "burns with a blue[1] or violet[2] flame": two words alone say nothing
        if (last && text && count(text) < 3) text = clause(p.text.slice(from, m.at));
        if (/^(?:see|source|more|read more|available|link|via)\b/i.test(text) && count(text) < 4) {
          // "More at example.com" says nothing to check
        } else if (!/[\p{L}\p{N}]/u.test(text)) {
          // [1][2] back the same words
          for (const s of m.sources) if (last && !last.sources.some(x => x.id === s.id && x.pages === s.pages)) last.sources.push(s);
        } else if (m.sources.length) {
          const claim = (id: string, text: string): Claim => ({ id, text, context, ...(p.section && { section: p.section }), ...(id.includes("-") && { inherited: true }), sources });
          const sources = [...m.sources];
          n++;
          waiting.forEach((w, k) => claims.push(claim(`c${n}-${k + 1}`, w)));
          claims.push((last = claim(`c${n}`, text)));
          waiting = [];
          start = at;
        } else {
          if (p.kind === "prose") uncited += waiting.length + 1;
          waiting = [];
          last = undefined;
        }
        at = Math.max(at, m.at);
      }
      const rest = p.text.slice(at, to);
      if (!mine.length) {
        const text = tidy(rest);
        if (count(text) > 1) waiting.push(text);
      } else if (last && !/[\p{L}\p{N}]/u.test(rest)) last.text = clause(p.text.slice(start, to)); // its full stop
    });
    if (p.kind === "prose") uncited += waiting.length;
  }
  return { claims: claims.map(c => ({ ...c, sources: [...c.sources] })), uncited };
}

// The same source has the same id wherever it's cited, whatever the page.
function ids() {
  const seen = new Map<string, string>();
  return (s: Omit<Source, "id">): Source => {
    // only a DOI is the same in capitals: youtu.be/aB and youtu.be/Ab are two videos
    const key = s.doi?.toLowerCase() ?? s.urls[0] ?? (s.isbn ?? s.pmid ?? ([s.author, s.title, s.date].filter(Boolean).join("|") || s.raw)).toLowerCase();
    if (!seen.has(key)) seen.set(key, `s${seen.size + 1}`);
    return Object.fromEntries(Object.entries({ id: seen.get(key)!, ...s }).filter(([, v]) => v !== undefined && v !== "")) as Source;
  };
}

const URL_RE = /(?:https?|ftp):\/\/[^\s<>|\]}"”]+/g;
// Trailing punctuation belongs to the sentence, unless it closes a bracket in the link.
const cleanUrl = (u: string) => {
  u = show(u.replace(/[.,;:!?'’*]+$/, ""));
  while (u.endsWith(")") && u.split(")").length > u.split("(").length) u = u.slice(0, -1).replace(/[.,;:]+$/, "");
  return u;
};
const PMC = (id: string) => `https://pmc.ncbi.nlm.nih.gov/articles/PMC${id.replace(/\D/g, "")}/`;
const ARXIV = (id: string) => `https://arxiv.org/abs/${id.replace(/^arxiv:\s*/i, "").split(/\s/)[0]}`;
const DOI = /\b10\.\d{4,9}\/[^\s"<>|}\]]+/;
const uniq = (xs: (string | undefined | false)[]) => [...new Set(xs.filter(Boolean))] as string[];
const cleanDoi = (s?: string) => (s?.match(DOI)?.[0] ? cleanUrl(s.match(DOI)![0]) : undefined);

// ---- templates ----

type Template = { name: string; named: Map<string, string>; args: string[] };

// Unlike markup.ts's, this one keeps the named parameters.
function template(raw: string): Template {
  const inner = raw.slice(2, -2);
  const parts = [""];
  for (let i = 0, depth = 0; i < inner.length; i++) {
    const two = inner.slice(i, i + 2);
    if (two === "{{" || two === "[[" || two === "}}" || two === "]]") {
      depth += two === "{{" || two === "[[" ? 1 : -1;
      parts[parts.length - 1] += two;
      i++;
    } else if (inner[i] === "|" && depth <= 0) parts.push("");
    else parts[parts.length - 1] += inner[i];
  }
  const named = new Map<string, string>();
  const args: string[] = [];
  for (const part of parts.slice(1)) {
    const m = part.match(/^\s*([\w .-]+?)\s*=([\s\S]*)$/);
    if (!m) args.push(part.trim());
    else if (/^\d+$/.test(m[1])) args[Number(m[1]) - 1] = m[2].trim();
    else if (m[2].trim()) named.set(m[1].toLowerCase(), m[2].trim());
  }
  return { name: parts[0].trim().toLowerCase().replace(/_/g, " ").replace(/^template:/, ""), named, args: Array.from(args, a => a ?? "") };
}

const CITE = /^(?:cite(?! ?quote| ?needed)\b|citation$|vcite|vancite)/;
const SHORTS = /^(?:sfn[pm]?|harv(?:nb|txt|col|coltxt|colnb|p|s|ard citation no brackets|ard citation)?)$/;
const NEEDED = /^(?:citation needed|cn|fact|cite needed|citation needed span|unreferenced inline|source\?|better source needed|unreliable source\??|failed verification|not in source|original research inline|or)$/;
const NOTE = /^(?:efn(?:-\w+)?|refn|notetag|note ?tag|#tag:ref)$/;
const QUOTE = /^(?:blockquote|quote|cquote|quotation|bquote|block quote|quote box|poemquote|poem quote)$/;
const BOX = /^(?:infobox|chembox|taxobox|speciesbox|automatic taxobox|drugbox|starbox)/;
const LISTS = /^(?:ubl|unbulleted list|plainlist|flatlist|hlist|bulleted list|div col|columns-list|collapsible list|ordered list|cslist)$/;
const SILENT = /^(?:ipa.*|respell|pronunciation|anchor|visible anchor|coord|clarify|vague|who|when|which|by whom|dead link|cbignore|post-nominals|pb|clear|audio|listen|efn|main|see also|further|refbegin|refend|sfnref|harvid|ref label|note label|coordinates|flagicon|flag icon|ghs.*|zwj|wbr|shy|r|rp|\w+ inline|inflation\/fn|update after|attribution needed|page needed|circular reference|self-published inline|primary source inline|webarchive)$/;
const UNITS: Record<string, string> = { c: "°C", f: "°F", "°c": "°C", "°f": "°F", sqkm: "km²", sqmi: "square miles", sqft: "square feet", km2: "km²", m2: "m²", ft2: "square feet", m3: "m³", ft3: "cubic feet", cuft: "cubic feet", mi: "miles", oilbbl: "barrels" };
const SUP: Record<string, string> = { "-": "⁻", "−": "⁻", "–": "⁻", "+": "⁺" };
const sup = (s: string) => s.replace(/[\d+−–-]/g, c => SUP[c] ?? "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(c)]);

const month = (m?: string) => (m && /^\d+$/.test(m) ? MONTHS.split("|")[Number(m) - 1] : m);
const dateOf = ([y, m, d]: string[]) => [d && /^\d+$/.test(d) ? Number(d) : d, month(m), y].filter(Boolean).join(" ");

// What a template shows a reader, as wikitext. "…" stands for one that has
// words we can't work out, so nobody is blamed for a gap.
function shown({ name, named, args }: Template): string {
  const [a = "", b = "", c = "", d = ""] = args;
  if (SILENT.test(name)) return "";
  if (/^(?:convert|cvt)$/.test(name)) {
    const unit = (u: string) => UNITS[u.toLowerCase()] ?? u;
    const price = b.match(/^([$£€])\/(.+)/);
    if (price) return `${price[1]}${a} per ${price[2]}`;
    if (/^(?:to|-|–|and|by|x|×|or|\+\/-|±|to\(-\))$/.test(b)) return /^\w+$/.test(b) ? `${a} ${b === "x" ? "×" : b} ${c} ${unit(d)}` : `${a}${b === "-" ? "–" : b}${c} ${unit(d)}`;
    if (/^[\d.,/+]+$/.test(c) && /^(?:ft|lb|st|yd|mi|h|min)$/.test(b)) return d ? `${a} ${b} ${c} ${d}` : `${a} ${unit(b)}`;
    return `${a} ${unit(b)}`;
  }
  if (name === "chem") return args.map((x, i) => (i && /^[+−-]$/.test(x) ? sup(x) : x)).join("");
  if (name === "val") {
    const e = named.get("e");
    const per = named.get("up") ?? named.get("upl");
    return [a, b && ` ± ${b}`, e && ` × 10${sup(e)}`, ` ${named.get("u") ?? named.get("ul") ?? ""}`, per && `/${per}`].filter(Boolean).join("").trim();
  }
  if (/^(?:lang|transliteration|transl|script|langr)$/.test(name)) return args.at(-1) ?? "";
  if (name === "langx") return b;
  if (/^s?frac$/.test(name)) return args.length > 2 ? `${a} ${b}/${c}` : b ? `${a}/${b}` : `1/${a}`;
  if (/^(?:circa|c\.|ca|approx|circa\.)$/.test(name)) return a ? `c. ${a}${b && `–${b}`}` : "c.";
  if (/^(?:reign|r\.)$/.test(name)) return `r. ${args.join("–")}`;
  if (name === "floruit" || name === "fl.") return `fl. ${args.join("–")}`;
  if (/^(?:snd|spnd|spaced ndash|spaced en dash|dash)$/.test(name)) return " – ";
  if (/^(?:ndash|en dash|–)$/.test(name)) return "–";
  if (/^(?:mdash|em dash|—|spaced mdash)$/.test(name)) return "—";
  if (/^(?:nbsp|space|nnbsp|thinsp|hair space|spaces|break|br)$/.test(name)) return " ";
  if (/^(?:'|`|"|apostrophe)$/.test(name)) return name === "apostrophe" ? "’" : name;
  if (name === "'s" || name === "'") return "’s";
  if (name === "!") return "|";
  if (name === "=") return "=";
  if (name === "lit" || name === "literal translation") return `lit. ‘${a}’`;
  if (/^(?:gloss|single quote|sq|'-')$/.test(name)) return `‘${a}’`;
  if (/^(?:double quote|dq|qq|" ")$/.test(name)) return `“${a}”`;
  if (name === "sic") return named.get("hide") ? args.join("") : `${args.join("")} [sic]`;
  if (/^(?:abbr|abbrlink|tooltip|hover title|ill|interlanguage link|nowrap|nobr|nowraplinks|small|smaller|big|larger|sm|smallcaps|chem2|chem name|math|mvar|math2|em|strong|keypress|not a typo|as written|proper name|noitalic|notatypo|title case|uss|hms|ship|formatnum:?|nihongo|bdi|resize|text|color box|vanchor)$/.test(name)) {
    if (name === "ship") return [a, b, c && `(${c})`].filter(Boolean).join(" ");
    if (name === "uss" || name === "hms") return `${name.toUpperCase()} ${a}`;
    if (name === "vanchor") return a;
    if (name === "resize") return b || a;
    if (name === "ill" || name === "interlanguage link") return named.get("lt") ?? a;
    return a;
  }
  if (name.startsWith("lang-")) return a;
  if (name.startsWith("formatnum:")) return name.slice(10);
  if (name === "as of") return `${named.has("lc") ? "as" : "As"} of ${dateOf(args)}`;
  if (/^(?:birth|death|start|end|film|release|launch|opening|event)?[ -]?dates?(?:[ -]and[ -](?:age|given age|years ago))?\d?$|^(?:dts|bda|dob|start date and age|age in years)$/.test(name)) return /^\d{3,4}$/.test(a) ? dateOf(args) : a;
  if (/^(?:birth|death) year/.test(name) || /^birth-date/.test(name) || /^death-date/.test(name)) return a;
  if (name === "marriage") return `${a}${b && ` (${b}${c && `–${c}`})`}`;
  if (/^(?:us\$|usd|gbp|£|eur|€|inr|₹|cad|c\$|aud|a\$|¥|jpy)$/.test(name)) return `${{ usd: "US$", gbp: "£", eur: "€", inr: "₹", cad: "C$", aud: "A$", jpy: "¥" }[name] ?? name.toUpperCase()}${a}`;
  if (/^(?:slink|section link)$/.test(name)) return args.map(x => x.replace(/^#/, "")).join(" § ");
  if (/^(?:isbn|doi|pmid|pmc|arxiv|jstor|oclc|issn)$/.test(name)) return `${name.toUpperCase()} ${a}`;
  if (LISTS.test(name)) return args.join(BREAK);
  if (/^(?:flag|flagcountry|flagu|flagdeco|country data)$/.test(name)) return a;
  return args.some(x => /[\p{L}\p{N}]/u.test(x)) ? "…" : "";
}

// ---- wikitext ----

const ENTITIES: Record<string, string> = { nbsp: " ", thinsp: " ", ensp: " ", emsp: " ", hairsp: " ", zwnj: "", shy: "", ndash: "–", mdash: "—", minus: "−", times: "×", middot: "·", bull: "•", hellip: "…", quot: '"', apos: "'", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", deg: "°", plusmn: "±", frac12: "½", eacute: "é", ouml: "ö", uuml: "ü", auml: "ä", sect: "§", para: "¶", lt: "<", gt: ">", amp: "&", lbrack: "[", rbrack: "]" };
const entities = (s: string, mark = (c: string) => c) =>
  s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]+\d*));/gi, (all, hex?: string, dec?: string, name?: string) => {
    const code = hex ? parseInt(hex, 16) : Number(dec);
    const c = name ? ENTITIES[name] ?? ENTITIES[name.toLowerCase()] : code <= 0x10ffff ? String.fromCodePoint(code) : undefined;
    return c === undefined ? all : /^[<>[\]{}|=*#'&]$/.test(c) ? mark(c) : c;
  });

function tex(s: string): string {
  const out = s
    .replace(/\\(?:mathrm|text|mathbf|mathit|operatorname|ce|rm)\b\s*/g, "")
    .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "$1/$2")
    .replace(/\\(?:times|cdot)\b/g, "×")
    .replace(/\\(?:approx|sim)\b/g, "≈")
    .replace(/\\([,;!:]|quad\b|left\b|right\b|displaystyle\b)/g, " ")
    .replace(/[{}]/g, "");
  return /[\\]|.{120}/s.test(out) ? "…" : out;
}

// Comments and plain tags go first, so what's left is only markup that matters.
const prepare = (s: string) =>
  entities(
    s
      .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
      .replace(/<nowiki>([\s\S]*?)<\/nowiki>/gi, (_, x: string) => x.replace(/[<>[\]{}|=*#']/g, hide))
      .replace(/<nowiki\s*\/>/gi, "")
      .replace(/<(math|chem|ce)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag, x: string) => tex(x))
      .replace(/<(s|del|strike)>[\s\S]*?<\/\1>/gi, "")
      .replace(/<sup>([^<]*)<\/sup>(?=(\p{L})?)/giu, (_, x: string, letter?: string) => (/^[\d+−–-]+$/.test(x) && !letter ? sup(x) : x))
      .replace(/<br\s*\/?>/gi, BREAK)
      .replace(/<\/?(?:sup|sub|small|big|span|div|center|font|abbr|u|i|b|em|strong|p|cite|q|var|section|onlyinclude|includeonly|noinclude|kbd|samp|ins|mark|bdi|time|li|ul|ol)\b[^<>]*>/gi, ""),
    hide,
  );

const REF = /<ref\b[^<>]*\/>|<ref\b[^>]*>[\s\S]*?<\/ref\s*>/gi;
const attr = (raw: string, name: string) => raw.match(new RegExp(`^<ref\\b[^>]*?\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'/>]+))`, "i"))?.slice(1).find(Boolean)?.trim().replace(/\s+/g, " ");
const bodyOf = (raw: string) => (raw.endsWith("/>") ? "" : raw.replace(/^<ref[^>]*>|<\/ref\s*>$/gi, "").trim());
const squash = (s: string) => s.normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

const NOT_PROSE = /^(?:see also|external links?|further reading|references?(?: and .*)?|notes?(?: and .*)?|footnotes|explanatory notes|citations|bibliography|general (?:and cited )?(?:references|sources)|sources|cited sources|works cited|literature|cited works)$/i;

export function readArticle(wikitext: string): Reading {
  const full = prepare(wikitext);
  const source = ids();
  const paras: Para[] = [];
  let subject: string | undefined;
  let section: string | undefined;

  const plain = (s: string): string => {
    const p = para("aside");
    emit(p, s, true);
    return tidy(p.text);
  };

  // the full text of each named ref, wherever it is
  const named = new Map<string, string>();
  for (const [raw] of full.matchAll(REF)) {
    const [name, body] = [attr(raw, "name"), bodyOf(raw)];
    if (name && body && !named.has(name)) named.set(name, body);
  }
  // {{refn|name=}} and {{sfn}} can't be reused by name, but every full citation can be the target of a short one
  const books: { names: string[]; key: string; year: string; raw: string }[] = [];
  for (const m of full.matchAll(/\{\{\s*(?:cite\s|citation\s*\||vcite)/gi)) {
    const raw = tokenize(full.slice(m.index, m.index + 6000))[0]?.raw ?? "";
    if (!raw.startsWith("{{")) continue;
    const t = template(raw);
    const get = (k: string) => t.named.get(k);
    const own = get("ref")?.match(/^\{\{\s*(?:sfnref|harvid)\s*\|([\s\S]*)\}\}$/i)?.[1].split("|").map(x => x.trim()) ?? get("ref")?.match(/^CITEREF(.+)/)?.slice(1);
    const people = (kind: string[]) =>
      ["", "2", "3", "4"].flatMap(i => {
        for (const k of kind) {
          const v = get(k.replace("#", i)) ?? (i === "" ? get(k.replace("#", "1")) : undefined);
          if (v) return [plain(v)];
        }
        return [];
      });
    let names = people(["last#", "surname#", "author#-last", "author-last#", "author#"]);
    if (!names.length && get("vauthors")) names = get("vauthors")!.split(",").slice(0, 4).map(v => v.trim().replace(/\s+\p{Lu}+$/u, ""));
    if (!names.length) names = people(["editor-last#", "editor#-last", "editor-surname#", "editor#"]);
    const year = (get("year") ?? get("date") ?? "").match(/\b\d{3,4}[a-z]?\b/)?.[0] ?? "";
    books.push({ names, key: squash(own ? own.join("") : names.join("") + year), year, raw });
  }

  // The numbers a reader sees, given out in the order refs appear. Refs that a
  // template like {{Infobox caesium}} brings from its own page aren't here, so
  // on those articles the real numbers are higher.
  const numbers = new Map<string, string>();
  const keyOf = (raw: string) => (/^<ref/i.test(raw) ? attr(raw, "name") ?? raw : raw.replace(/\s+/g, ""));
  const numberOf = (key: string) => numbers.get(key) ?? (numbers.set(key, String(numbers.size + 1)), numbers.get(key)!);
  const body = full.replace(/<references\b[^>]*>[\s\S]*?<\/references\s*>|<references\b[^>]*\/?>/gi, "");
  // refs defined in {{reflist|refs=…}} are only listed there, not cited
  const listed = [...body.matchAll(/\{\{\s*reflist\b/gi)].map(m => [m.index, m.index + (tokenize(body.slice(m.index))[0]?.raw.length ?? 0)]);
  for (const { 0: raw, index } of body.matchAll(/<ref\b[^<>]*\/>|<ref\b[^>]*>[\s\S]*?<\/ref\s*>|\{\{\s*(?:sfn[pm]?|r)\s*\|[^{}]*\}\}/gi)) {
    if (attr(raw, "group") || listed.some(([a, b]) => index > a && index < b)) continue;
    if (/^\{\{\s*r\s*\|/i.test(raw)) template(raw).args.forEach(numberOf);
    else numberOf(keyOf(raw));
  }

  // One {{cite}} as a source.
  function cited(raw: string, label: string): Source {
    const { name, named: p, args } = template(raw);
    const get = (...keys: string[]) => {
      for (const k of keys) {
        const v = p.get(k) && plain(p.get(k)!);
        if (v) return v;
      }
    };
    const link = (...keys: string[]) => keys.map(k => p.get(k)?.match(/(?:https?:)?\/\/\S+/)?.[0]).filter(Boolean).map(u => show(u!))[0];
    const person = (i: string) => {
      const last = get(`last${i}`, `surname${i}`, `author${i}-last`, `author-last${i}`, `author${i}`, `editor-last${i}`, `editor${i}-last`, `editor${i}`);
      const first = get(`first${i}`, `given${i}`, `author${i}-first`, `author-first${i}`, `editor-first${i}`, `editor${i}-first`);
      return last && (first ? `${first} ${last}` : last);
    };
    const people = uniq(["", "1", "2", "3", "4"].map(person));
    const live = link("chapter-url", "chapterurl", "contribution-url", "url", "entry-url", "article-url", "section-url", "transcript-url", "conference-url");
    const saved = link("archive-url", "archiveurl", "chapter-archive-url");
    const status = p.get("url-status") ?? p.get("urlstatus") ?? (p.get("deadurl") === "yes" ? "dead" : "");
    // usurped: the live address belongs to someone else now
    const pair = /^(?:usurped|unfit)/.test(status) && saved ? [saved] : /^(?:dead|bot: unknown)/.test(status) ? [saved, live] : [live, saved];
    const arxiv = p.get("arxiv") ?? p.get("eprint") ?? (name === "cite arxiv" ? args[0] : undefined);
    const jstor = p.get("jstor")?.match(/[\w./-]+$/)?.[0];
    const inPages = link("page", "pages");
    const pages = get("page", "p", "pages", "pp", "at");
    return source({
      label,
      title: get("title", "script-title", "chapter", "contribution", "entry", "litigants", "trans-title"),
      author: people.length > 3 ? `${people.slice(0, 3).join(", ")} et al.` : people.join(", ") || get("vauthors", "authors", "people", "editors"),
      publisher: get("journal", "newspaper", "magazine", "work", "website", "periodical", "encyclopedia", "publisher", "institution", "agency", "via"),
      date: get("date", "year", "publication-date"),
      urls: uniq([p.get("pmc") && PMC(p.get("pmc")!), arxiv && ARXIV(arxiv), ...pair, !live && inPages, jstor && `https://www.jstor.org/stable/${jstor}`, p.get("hdl") && `https://hdl.handle.net/${p.get("hdl")}`]),
      doi: cleanDoi(p.get("doi")) ?? (live && cleanDoi(live.match(/doi\.org\/(.+)/)?.[1])),
      pmid: p.get("pmid")?.match(/\d+/)?.[0],
      isbn: p.get("isbn")?.replace(/[^\dXx-]/g, "") || undefined,
      pages: /^cite (?:book|report|encyclopedia|conference|journal|magazine|news|thesis)|^citation$/.test(name) || pages ? pages : undefined,
      quote: get("quote", "script-quote", "trans-quote"),
      raw: show(raw),
    });
  }

  // {{sfn|Hahn|1966|p=66}} is page 66 of the full citation further down.
  function short(names: string[], year: string, pages: string | undefined, label: string, raw: string): Source {
    const key = squash(names.join("") + year);
    const first = squash(names[0] ?? "");
    let found = books.find(b => b.key === key);
    if (!found) {
      const near = books.filter(b => (b.year === year || !b.year) && b.names[0] && (squash(b.names[0]).startsWith(first) || first.startsWith(squash(b.names[0]))));
      if (near.length === 1) found = near[0];
    }
    if (!found) return source({ label, author: names.join(", "), date: year, urls: [], pages, raw: show(raw) });
    const s = cited(found.raw, label);
    return { ...s, ...(pages && { pages }) };
  }
  function shorts(raw: string, label: string): Source[] {
    const { name, named: p, args } = template(raw);
    const pageOf = (i = "") => plain(p.get(`${i}p`) ?? p.get(`${i}pp`) ?? p.get(`${i}page`) ?? p.get(`${i}pages`) ?? p.get(`${i}loc`) ?? p.get(`${i}at`) ?? "") || undefined;
    if (name === "sfnm") {
      const out: Source[] = [];
      for (let i = 1; p.has(`${i}a1`) || p.has(`${i}y`); i++)
        out.push(short([1, 2, 3, 4].flatMap(k => p.get(`${i}a${k}`) ?? []), p.get(`${i}y`) ?? "", pageOf(String(i)), label, raw));
      return out;
    }
    const words = args.map(plain).filter(Boolean);
    const at = words.findLastIndex(w => /^(?:\d{3,4}[a-z]?|n\.d\.)$/.test(w));
    return [at < 0 ? short(words, "", pageOf(), label, raw) : short(words.slice(0, at), words[at], pageOf(), label, raw)];
  }

  // Everything one footnote points to.
  function footnote(text: string, label: string): Source[] {
    const out: Source[] = [];
    const extra: Partial<Source> & { urls: string[] } = { urls: [] };
    const links: { url: string; title?: string; saved: string[] }[] = [];
    let words = "";
    let cites = 0;
    for (const t of tokenize(text)) {
      if (t.raw.startsWith("{{")) {
        const p = template(t.raw);
        const id = p.args[0] ?? "";
        const last = out.at(-1);
        if (CITE.test(p.name)) (cites++, out.push(cited(t.raw, label)));
        else if (SHORTS.test(p.name)) (cites++, out.push(...shorts(t.raw, label)));
        else if (/^(?:webarchive|wayback)$/.test(p.name)) {
          const url = p.named.get("url")?.match(/https?:\/\/\S+/)?.[0];
          if (url && links.length) links.at(-1)!.saved.push(show(url));
          else if (url) (last?.urls ?? extra.urls).push(show(url));
        } else if (p.name === "doi") extra.doi = cleanDoi(id);
        else if (p.name === "pmid") extra.pmid = id;
        else if (p.name === "isbn") extra.isbn = id;
        else if (p.name === "pmc") extra.urls.push(PMC(id));
        else if (p.name === "arxiv") extra.urls.push(ARXIV(id));
        else if (p.name === "jstor") extra.urls.push(`https://www.jstor.org/stable/${id}`);
        else if (shown(p) && shown(p) !== "…") words += plain(t.raw);
        else if (p.named.size || !SILENT.test(p.name)) {
          // a citation with its own template, like {{RubberBible87th|pages=451}}
          extra.title ??= t.raw.slice(2).split(/[|}]/)[0].trim();
          extra.pages ??= p.named.get("pages") ?? p.named.get("page") ?? p.named.get("p");
        }
      } else if (/^\[(?:https?:)?\/\//.test(t.raw)) {
        links.push({ url: show(t.raw.slice(1, -1).split(/\s/)[0]).replace(/^\/\//, "https://"), title: tidy(t.label) || undefined, saved: [] });
        words += t.label;
      } else {
        for (const [url] of (t.kind === "text" ? t.raw : "").matchAll(URL_RE)) links.push({ url: cleanUrl(url), saved: [] });
        words += t.kind === "text" ? t.label.replace(URL_RE, "") : plain(t.raw);
      }
    }
    words = tidy(words);
    const pages = words.match(/\b(?:pp?|pages?)\.?\s*(\d[\d–, -]*\d|\d)/)?.[1];
    if (cites) {
      const one = out.length === 1 ? out[0] : undefined;
      if (one && pages) one.pages ??= pages;
      if (one) one.urls = uniq([...one.urls, ...links.flatMap(l => [l.url, ...l.saved])]);
      return out;
    }
    const base = { label, pages, raw: show(text) };
    const year = words.match(/\b(?:1[5-9]|20)\d\d\b/)?.[0];
    if (links.length > 1) return links.map(l => source({ ...base, title: l.title, urls: uniq([l.url, ...l.saved]) }));
    const { url, title, saved } = links[0] ?? { saved: [] };
    return [source({ ...base, date: year, ...extra, title: title ?? (/[\p{L}\p{N}]/u.test(words) ? words.slice(0, 300) : extra.title), urls: uniq([url, ...saved, ...extra.urls]) })];
  }

  const isNote = (group: string | undefined, text: string) => !!group && !/^\s*(?:\{\{\s*(?:cite|citation|sfn|harv)|\[?https?:)/i.test(text);

  // A note is words of its own, with sources of its own.
  function note(text: string) {
    const p = para("aside", section);
    emit(p, text);
    if (p.marks.length) paras.push(p);
  }

  function reference(p: Para, raw: string) {
    const name = attr(raw, "name");
    const text = bodyOf(raw) || (name && named.get(name)) || "";
    if (isNote(attr(raw, "group"), text)) return bodyOf(raw) ? note(text) : undefined;
    const label = numberOf(keyOf(raw));
    const at = attr(raw, "details");
    const sources = text ? footnote(text, label) : [source({ label, title: name, urls: [], raw: show(raw) })];
    p.marks.push({ at: p.text.length, sources: at ? sources.map(s => ({ ...s, pages: at })) : sources });
  }

  // Wikitext into a paragraph: its words, and where in them each citation is.
  function emit(p: Para, s: string, silent = false) {
    for (const t of tokenize(s)) {
      if (t.kind === "text") add(p, t.raw);
      else token(p, t.raw, silent);
    }
  }
  function add(p: Para, words: string) {
    // "end.<ref/>Next" has no space to split at
    if (p.marks.at(-1)?.at === p.text.length && /[.!?]["”]?$/.test(p.text) && /^\p{L}/u.test(words)) p.text += " ";
    p.text += words;
  }
  function token(p: Para, raw: string, silent: boolean) {
    if (/^<ref/i.test(raw)) return silent ? undefined : reference(p, raw);
    if (raw.startsWith("'")) {
      const n = raw.match(/^'+/)![0].length;
      return raw.length > n * 2 ? emit(p, raw.slice(n, -n), silent) : undefined;
    }
    if (raw.startsWith("[[")) {
      const [, inside, tail] = raw.match(/^\[\[([\s\S]*)\]\]([a-z]*)$/) ?? [];
      if (inside === undefined || /^\s*(?:file|image|category)\s*:/i.test(inside)) return;
      const pipe = inside.indexOf("|");
      emit(p, pipe < 0 ? inside.replace(/^:/, "") : inside.slice(pipe + 1), silent);
      return add(p, tail);
    }
    if (raw.startsWith("[")) {
      const label = raw.slice(1, -1).match(/^\S+\s+([\s\S]+)/)?.[1];
      if (label) return emit(p, label, silent);
      if (!silent) p.marks.push({ at: p.text.length, sources: [source({ label: "link", urls: [show(raw.slice(1, -1).trim())], raw: show(raw) })] });
      return;
    }
    if (!raw.startsWith("{{")) return;
    const t = template(raw);
    if (NOTE.test(t.name)) {
      const group = t.named.get("group") ?? (t.name === "refn" || t.name === "#tag:ref" ? undefined : "note");
      const text = t.args[0] ?? t.named.get("reftext") ?? "";
      if (silent || !text) return;
      if (group || t.name !== "#tag:ref") return note(text);
      p.marks.push({ at: p.text.length, sources: footnote(text, numberOf(keyOf(raw))) });
    } else if (SHORTS.test(t.name) || CITE.test(t.name)) {
      if (silent) return;
      const label = t.name.startsWith("sfn") ? numberOf(keyOf(raw)) : [...t.args].join(" ") || "link";
      p.marks.push({ at: p.text.length, sources: SHORTS.test(t.name) ? shorts(raw, label) : [cited(raw, label)] });
    } else if (t.name === "r") {
      if (silent) return;
      t.args.filter(Boolean).forEach((name, i) => {
        const at = t.named.get(`p${i + 1}`) ?? t.named.get(`pp${i + 1}`) ?? (i ? undefined : t.named.get("p") ?? t.named.get("pp"));
        reference(p, `<ref name="${name}" />`);
        if (at) p.marks.at(-1)!.sources = p.marks.at(-1)!.sources.map(s => ({ ...s, pages: plain(at) }));
      });
    } else if (t.name === "rp") {
      const at = plain(t.args[0] ?? [...t.named.values()][0] ?? "");
      const last = p.marks.at(-1);
      if (at && last?.sources.length && !p.text.slice(last.at).trim()) last.sources = last.sources.map((s, i, all) => (i === all.length - 1 ? { ...s, pages: at } : s));
    } else if (NEEDED.test(t.name)) {
      if (t.name === "citation needed span") emit(p, t.args[0] ?? t.named.get("text") ?? "", silent);
      if (!silent) p.marks.push({ at: p.text.length, sources: [] });
    } else emit(p, shown(t).replace(/^\*/, " *"), silent);
  }

  // "field: value" for the fields of an infobox that have a citation.
  function box(raw: string, outer = "") {
    const fields = [...template(raw).named].filter(([k]) => !/^(?:image|logo|alt|signature|map|module|embed|child)\b/.test(k));
    const read = fields.map(([key, value]) => {
      const p = para("aside", section);
      if (!/^\{\{\s*(?:infobox|chembox)/i.test(value)) emit(p, value);
      return { key, value, p };
    });
    const said = (key: string) => (raw.match(new RegExp(`\\|\\s*(${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\s*=`, "i"))?.[1] ?? key).replace(/[_-]+/g, " ").replace(/(\p{Ll})(\p{Lu})|(\p{Lu})(?=\p{Lu}\p{Ll})/gu, (_, a = "", b = "", c = "") => (c ? `${c} ` : `${a} ${b}`)).replace(/\s*\d+$/, "");
    const filled = read.filter(f => /[\p{L}\p{N}]/u.test(f.p.text));
    const lead = (outer + filled.map(f => `${said(f.key)}: ${tidy(f.p.text.replace(/\n\s*\**|\uE000/g, ", "))}`).join("; ")).slice(0, 1500);
    const put = (text: string, marks: Mark[]) => paras.push({ ...para("aside", section, text), lead: `Infobox: ${lead}.`, marks, keep: [[0, text.length]] });
    for (const { key, value, p } of read) {
      if (/^\{\{\s*(?:infobox|chembox)/i.test(value)) box(value.trim(), outer);
      if (!p.marks.some(m => m.sources.length)) continue;
      const sources = p.marks.flatMap(m => m.sources);
      if (!/[\p{L}\p{N}]/u.test(p.text)) {
        // population_footnotes holds the ref for population_total
        const stem = key.replace(/[ _-]?(?:refs?|footnotes?|notes?|source|citation)$/, "");
        if (stem === key) continue;
        const about = filled.filter(f => f.key.startsWith(stem) && !f.p.marks.length && !/\n|\uE000/.test(f.p.text.trim())).slice(0, 3);
        const text = about.map(f => `${said(f.key)}: ${tidy(f.p.text)}`).join("; ");
        if (text) put(text, [{ at: text.length, sources }]);
        continue;
      }
      // a list in a field is a claim for each item that has its own ref
      let from = 0;
      for (const piece of p.text.split(/(\n\s*\**\s*|\uE000)/)) {
        const to = from + piece.length;
        const mine = p.marks.filter(m => m.at > from && m.at <= to && m.sources.length);
        const text = `${said(key)}: ${tidy(piece)}`;
        if (mine.length && /[\p{L}\p{N}]/u.test(piece)) put(text, [{ at: text.length, sources: mine.flatMap(m => m.sources) }]);
        from = to;
      }
    }
  }

  // Cells with a citation, as "row, column: value". A ref in a column of refs
  // is for the row. One on the row's own name could be for either, so it's left.
  function table(raw: string) {
    const inner = raw.slice(2, -2);
    const mask = tokenize(inner).map(t => (t.kind === "text" ? t.raw : "x".repeat(t.raw.length))).join("");
    type Cell = { head: boolean; from: number; to: number };
    const rows: Cell[][] = [[]];
    let caption: [number, number] | undefined;
    let last: Cell | undefined;
    let at = 0;
    mask.split("\n").forEach((line, i) => {
      const from = at;
      at += line.length + 1;
      const lead = line.match(/^\s*(\|-|\|\+|\||!)/);
      if (!i) return;
      if (!lead) return void (last && (last.to = from + line.length));
      const start = from + lead[0].length;
      last = undefined;
      if (lead[1] === "|-") return void rows.push([]);
      if (lead[1] === "|+") return void (caption = [start, from + line.length]);
      let pos = start;
      for (const cell of line.slice(lead[0].length).split(lead[1] === "!" ? /!!|\|\|/ : /\|\|/)) {
        last = { head: lead[1] === "!", from: pos, to: pos + cell.length };
        rows.at(-1)!.push(last);
        pos += cell.length + 2;
      }
    });
    type Read = { head: boolean; p: Para; text: string; first: boolean };
    const grid: Read[][] = rows.filter(r => r.length).map(() => []);
    rows.filter(r => r.length).forEach((row, y) => {
      let x = 0;
      for (const c of row) {
        while (grid[y][x]) x++;
        const bar = mask.slice(c.from, c.to).search(/\|(?!\|)/);
        const style = bar < 0 ? "" : inner.slice(c.from, c.from + bar);
        const p = para("aside", section);
        emit(p, inner.slice(bar < 0 ? c.from : c.from + bar + 1, c.to));
        const span = (k: string) => Math.min(100, Number(style.match(new RegExp(`${k}\\s*=\\s*"?\\s*(\\d+)`, "i"))?.[1] ?? 1) || 1);
        const [w, h] = [span("colspan"), span("rowspan")];
        for (let dy = 0; dy < h && grid[y + dy]; dy++) for (let dx = 0; dx < w; dx++) grid[y + dy][x + dx] = { head: c.head, p, text: tidy(p.text), first: !dx && !dy };
        x += w;
      }
    });
    const tops = grid.findIndex(r => !Array.from(r).every(c => c?.head));
    if (tops < 1) return; // no header row, so no telling what a cell is
    const heads = Array.from(grid[0], (_, x) => uniq(grid.slice(0, tops).map(r => r[x]?.text)).join(" "));
    const name = caption ? plain(inner.slice(...caption)) : "";
    for (const row of grid.slice(tops)) {
      if (row.length !== heads.length || Array.from(row).some(c => !c)) continue;
      const refs = heads.map((h, x) => /^(?:refs?|references?|sources?|citations?|cites?)\.?(?:\(s\))?$/i.test(h) || (!row[x].text && row[x].p.marks.length > 0));
      const whole = row.map((c, x) => (refs[x] || !c.text ? "" : heads[x] ? `${heads[x]}: ${c.text}` : c.text)).filter(Boolean).join("; ");
      row.forEach((c, x) => {
        const sources = c.p.marks.flatMap(m => m.sources);
        if (!c.first || !sources.length || (!x && !refs[x])) return;
        const text = refs[x] ? whole : `${row[0].text}, ${heads[x]}: ${c.text}`;
        if (text) paras.push({ ...para("aside", section, text), lead: tidy(`${name ? `Table, ${name}. ` : ""}${refs[x] ? "" : `${whole}.`}`) || undefined, marks: [{ at: text.length, sources }], keep: [[0, text.length]] });
      });
    }
  }

  function caption(text: string) {
    const p = para("aside", section);
    emit(p, text);
    if (p.marks.length) paras.push(p);
  }

  // The words quoted join the sentence that introduces them, as one claim.
  function quoted(p: Para, words: string, after: string[]) {
    const held = p.marks.filter(m => m.at === p.text.length && /:\s*$/.test(p.text));
    if (p.text && !/\s$/.test(p.text)) p.text += " ";
    const from = p.text.length;
    p.text += "“";
    emit(p, words.trim().replace(/^["“]|["”]$/g, ""));
    p.text = p.text.trimEnd() + "”";
    p.keep.push([from, p.text.length]);
    for (const m of held) m.at = p.text.length;
    for (const m of p.marks) if (m.at === p.text.length - 1) m.at++;
    for (const x of after) {
      const by = para("aside");
      emit(by, x);
      p.marks.push(...by.marks.map(m => ({ ...m, at: p.text.length })));
    }
  }

  let skip = 0; // the level of the heading we're skipping under
  function rows(s: string) {
    let cur: Para | undefined;
    let prose: Para | undefined; // the last one in this section, which may introduce a list
    let near = false; // with no blank line since
    let quote = false;
    const leads: string[] = [];
    const lines: { raw: string; toks: { raw: string; text: boolean }[] }[] = [{ raw: "", toks: [] }];
    for (const t of tokenize(s)) {
      (t.kind === "text" ? t.raw.split("\n") : [t.raw]).forEach((raw, i) => {
        if (i) lines.push({ raw: "", toks: [] });
        const line = lines.at(-1)!;
        line.raw += raw;
        if (raw) line.toks.push({ raw, text: t.kind === "text" });
      });
    }
    for (const { raw, toks } of lines) {
      const head = raw.match(/^(={1,6})\s*(.+?)\s*\1\s*$/);
      if (head) {
        const [level, title] = [head[1].length, plain(head[2])];
        if (skip && level <= skip) skip = 0;
        if (!skip && NOT_PROSE.test(title)) skip = level;
        section = title;
        cur = prose = undefined;
        continue;
      }
      if (skip) continue;
      if (!raw.trim()) {
        cur = undefined;
        near = false;
        continue;
      }
      if (quote && !/^\s*(?:<ref|\{\{\s*(?:sfn|efn|r\b))/i.test(raw)) cur = undefined;
      quote = false;
      const bullet = raw.match(/^[*#:;]+/)?.[0];
      if (bullet) {
        const depth = bullet.length;
        const intro = prose && (near || /:\s*$/.test(prose.text)) ? prose.text.slice(sentences(prose).at(-1)?.[0] ?? 0) : "";
        cur = para("item", section);
        cur.lead = tidy([intro, ...leads.slice(0, depth - 1)].filter(Boolean).join(" ")) || undefined;
        paras.push(cur);
      } else if (cur) cur.text += " ";
      const open = () => {
        if (!cur) {
          paras.push((cur = prose = para("prose", section)));
          leads.length = 0;
          near = true;
        }
        return cur;
      };
      toks.forEach(({ raw: t, text }, i) => {
        if (text) {
          const words = i || !bullet ? t : t.slice(bullet.length).trimStart();
          if (words.trim() || cur) add(open(), words);
          return;
        }
        if (/^<(?:blockquote|poem)/i.test(t)) return quotation(t.replace(/^<[^>]*>|<\/\w+\s*>$/g, ""), []);
        if (/^<(?!ref)/i.test(t)) return;
        if (t.startsWith("{|")) return table(t);
        if (/^\[\[\s*(?:file|image)\s*:/i.test(t)) return caption(template(`{{${t.slice(2, -2)}}}`).args.at(-1) ?? "");
        if (t.startsWith("{{")) {
          const x = template(t);
          if (BOX.test(x.name)) return box(t);
          if (QUOTE.test(x.name)) {
            const words = x.named.get("text") ?? x.named.get("quote") ?? x.args[0] ?? "";
            const by = [...["source", "author", "title", "sign", "cite", "ref"].flatMap(k => x.named.get(k) ?? []), ...x.args.slice(x.named.has("text") || x.named.has("quote") ? 0 : 1)];
            if (x.name !== "quote box") return quotation(words, by);
            const p = para("aside", section);
            quoted(p, words, by);
            return void paras.push(p);
          }
          if (/^multiple image/.test(x.name)) return [...x.named].forEach(([k, v]) => /^(?:caption\d*|footer)$/.test(k) && caption(v));
          if (LISTS.test(x.name) && toks.length === 1) return rows(x.args.map(a => (/^[*#]/.test(a) ? a : `* ${a}`)).join("\n"));
          // alone on its line, a template we can't read is a box or a banner, not words
          if (toks.length === 1 && !cur && ["", "…"].includes(shown(x)) && !NEEDED.test(x.name)) return;
          if (/^(?:reflist|refbegin|refend|notelist|defaultsort.*|authority control|use .*|main|see also|further|short description)$/.test(x.name)) return;
        }
        const p = open();
        if (!subject && t.startsWith("'''")) subject = plain(t);
        token(p, t, false);
      });
      if (bullet) {
        leads[bullet.length - 1] = tidy(cur!.text);
        leads.length = bullet.length;
        cur = undefined;
      }

      function quotation(words: string, by: string[]) {
        if (!cur && prose && /:\s*$/.test(prose.text)) cur = prose;
        quoted(open(), words, by);
        quote = true;
      }
    }
  }
  rows(body);
  const title = wikitext.match(/\{\{\s*DISPLAYTITLE:([^{}|]+)/i)?.[1];
  return { ...(title && { title: plain(title) }), ...(subject && { subject }), ...settle(paras.filter(p => p.text.trim())) };
}

// ---- a report, brief or paper ----

const COURTS = "SCC|FCA|FCT|FC|TCC|CMAC|(?:ON|BC|AB|SK|MB|QC|NS|NB|NL|PE|YK|NT|NU|NW)[A-Z]{1,4}";
const SERIES = "(?:\\s?(?:2d|3d|4th|5th|6th|7th|8th|9th))?";
const REPORTER = `(?:U\\.\\s?S\\.|S\\.\\s?Ct\\.|L\\.\\s?Ed\\.${SERIES}|F\\.\\s?Supp\\.${SERIES}|F\\.\\s?App(?:['’]x|x)\\.?|F\\.R\\.D\\.|B\\.R\\.|Fed\\.\\s?Cl\\.|Cal\\.\\s?(?:App\\.|Rptr\\.)?${SERIES}|N\\.\\s?Y\\.\\s?(?:S\\.)?${SERIES}|A\\.\\s?D\\.${SERIES}|Ill\\.${SERIES}|Mass\\.|Pa\\.|Ohio St\\.${SERIES}|Tex\\.|Wash\\.${SERIES}|(?:N\\.\\s?[EW]|S\\.\\s?[EW]|So|F|A|P)\\.${SERIES}|WL|(?:U\\.\\s?S\\.|F\\.)[\\w. ]{0,20}LEXIS|S\\.C\\.R\\.|O\\.R\\.|D\\.L\\.R\\.|C\\.C\\.C\\.|W\\.W\\.R\\.|B\\.C\\.L\\.R\\.|O\\.A\\.C\\.|F\\.C\\.|R\\.C\\.S\\.)(?:\\s?\\(\\d(?:d|nd|rd|th)\\))?`;
const PIN = "(?:,?\\s(?:at\\s)?(?:paras?\\.?\\s|¶+\\s?|\\*)?\\d+(?:[–-]\\d+)?(?:\\s?n\\.\\s?\\d+)?(?!\\s?(?:U\\.S|S\\.\\s?Ct|L\\.\\s?Ed|F\\.|[A-Z])))*";
const CORE = `(?:(?:\\[\\d{4}\\]\\s(?:\\d+\\s)?|\\d{1,4}\\s)${REPORTER}\\s(?:at\\s)?_{0,4}\\d*|\\b(?:19|20)\\d\\d\\s(?:${COURTS})\\s\\d{1,5})`;
const LAW = new RegExp(
  `${CORE}${PIN}(?:,\\s${CORE}${PIN})*(?:\\s\\(CanLII\\))?(?:,?\\sat\\sparas?\\.?\\s\\d+(?:[–-]\\d+)?)?(?:\\s?\\((?=[^()]*\\d{4}\\))[^()]{0,60}\\))?(?:,?\\sat\\sparas?\\.?\\s\\d+(?:[–-]\\d+)?)?(?:\\s\\((?:quoting|citing|holding|finding|noting|stating|explaining|internal|emphasis|en banc|per curiam|plurality|cleaned|alteration|citations?|concluding|rejecting|affirming|reversing|same|\\w+, J)[^()]*(?:\\([^()]*\\)[^()]*)*\\))*`,
  "g",
);
const STATUTE = /\b(\d{1,2})\s(U\.?\s?S\.?\s?C\.?(?:\s?A\.?)?|C\.?\s?F\.?\s?R\.?)\s(?:§+\s?)?(\d+[\w.-]*\w|\d+)((?:\([\w]+\))*)/g;
const COMPANY = "(?:Inc|Ltd|LLC|L\\.L\\.C|LLP|L\\.P|LP|Co|Corp|N\\.A|S\\.A|P\\.C|Jr|Sr)";
const PARTY = `\\p{Lu}[\\p{L}\\p{N}'’&.-]*(?:(?:,\\s(?=${COMPANY}\\b)|\\s)(?:\\p{Lu}[\\p{L}\\p{N}'’&.-]*|&|of|the|and|for|ex rel\\.|de|la|du|et al\\.|\\d+))*`;
const NAMED = new RegExp(`((?:In re|Ex parte|(?:In the )?Matter of|Re)\\s${PARTY}|${PARTY},?\\sv\\.?\\s\\d*${PARTY}),?\\s*$`, "u");
const SIGNAL = /^(?:But see|But cf\.|See generally|See also|See|Accord|Cf\.|Compare|Also|E\.g\.|In(?! re\b)(?! the Matter\b)|Under|As|Citing|Quoting|Contra|Following|Unlike|From|With|By)(?:,?\s+e\.g\.)?,?\s+/i;
const LEADS = /(?:^|[\s(;])((?:but )?(?:see|accord|cf\.|compare|contra)(?:,? (?:also|e\.g\.|generally))*,?|e\.g\.,)\s*$/i;

const lawLink = (cite: string): string | undefined => {
  const ca = cite.match(new RegExp(`\\b((?:19|20)\\d\\d)\\s(${COURTS})\\s(\\d+)`));
  if (ca) {
    const court = ca[2].toLowerCase();
    const place = /^(?:scc|fca|fct|fc|tcc|cmac)$/.test(court) ? "ca" : court.slice(0, 2);
    return `https://www.canlii.org/en/${place}/${court}/doc/${ca[1]}/${ca[1]}${court}${ca[3]}/${ca[1]}${court}${ca[3]}.html`;
  }
  const us = cite.match(new RegExp(`\\b(\\d{1,4})\\s(${REPORTER})\\s(\\d+)`));
  if (us && !/WL|LEXIS|R\.\s?\(|S\.C\.R|O\.R|D\.L|C\.C\.C|W\.W|B\.C|O\.A|F\.C\./.test(us[2])) return `https://www.courtlistener.com/c/${encodeURIComponent(us[2])}/${us[1]}/${us[3]}/`;
};

const HTML = /<(?:!doctype|html|body|p|div|h[1-6]|li|sup|table|br)\b[^>]*>/i;

// Simple HTML as the Markdown it could have been.
function fromHtml(html: string): string {
  const s = html
    .replace(/<!--[\s\S]*?-->|<(script|style|head|nav|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/\s*\n\s*/g, " ")
    .replace(/<(sup|a)\b[^>]*>(?:(?!<\/\1>)[\s\S])*?<\/\1>/gi, all => {
      const to = all.match(/href\s*=\s*["']?#([^"'\s>]+)/i)?.[1];
      const text = all.replace(/<[^>]*>/g, "").trim();
      const n = text.match(/^\[?(\d{1,3}|[*†‡])\]?$/)?.[1];
      if (to && /^(?:↩|↑|\^|back)/i.test(text)) return "";
      if (n && (to || /^<sup/i.test(all))) return `[^${n}]`;
      return all;
    })
    .replace(/<a\b[^>]*?href\s*=\s*["']?(https?:[^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a>/gi, (_, url: string, label: string) => `[${label.replace(/<[^>]*>/g, "").trim()}](${url})`)
    .replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_, list: string) => {
      let n = 0;
      return `\n\n${list.replace(/<li\b[^>]*>/gi, () => `\n\n${++n}. `)}\n\n`;
    })
    .replace(/<h([1-6])\b[^>]*>/gi, (_, n: string) => `\n\n${"#".repeat(Number(n))} `)
    .replace(/<li\b[^>]*>/gi, "\n\n- ")
    .replace(/<tr\b[^>]*>/gi, "\n|")
    .replace(/<\/t[dh]>/gi, " |")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(?:p|div|h[1-6]|section|article|blockquote|table|ul|li|footer|header|main|aside|figcaption|hr)\b[^>]*>/gi, "\n\n")
    .replace(/<\/?[a-z][^<>]*>/gi, "");
  return entities(s);
}

export const LIST_OF_SOURCES = /^(?:\W|\d|[ivx]+\.)*(?:references?(?: list| cited)?|bibliography|works cited|(?:foot|end)?notes?|literature cited|sources|citations|table of (?:authorities|contents|cases)|authorities(?: cited)?|notes and references|see also|further reading|external links|contents)\W*$/i;
const SUPS = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const plainSup = (s: string) => [...s].map(c => (SUPS.includes(c) ? SUPS.indexOf(c) : c)).join("");
const YEAR = "(?:1[5-9]|20)\\d\\d";
const PEOPLE = "\\p{Lu}[\\p{L}'’.-]+(?:\\s\\p{Lu}[\\p{L}'’.-]+){0,4}(?:(?:,\\s|,?\\s(?:and|&)\\s)\\p{Lu}[\\p{L}'’.-]+(?:\\s\\p{Lu}[\\p{L}'’.-]+)?){0,5}(?:,?\\set\\sal\\.?)?";

type Hit = { from: number; to: number; sources: Source[]; whole?: boolean; text?: string }; // text: what stays in the sentence

// What a raised number is a power of, not a footnote on: km², s⁻², 10⁶, R²
const POWER = /⁻$|(?<![\p{L}\p{N}])(?:10|\p{L}|[kcdmµμn]m|ft|in|mi|yd|mc)$/u;

// "p.12" and "No.5" are numbers of their own
const NUMBERED = /(?<!\p{L})(?:pp?|nos?|figs?|vols?|ch|secs?|arts?|paras?|eq)\.$/iu;

export function readDocument(text: string): Reading {
  const html = HTML.test(text);
  const heading = html ? text.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] : undefined;
  const lines = (html ? fromHtml(text) : text.replace(/<sup>\s*(\d{1,3})\s*<\/sup>/gi, "[^$1]")).replace(/\r\n?/g, "\n").replace(/\u00AD/g, "").split("\n");
  const source = ids();
  let title = heading && tidy(entities(heading));

  // First, which lines are body and which define a footnote or list a source.
  const notes = new Map<string, string>();
  const entries: string[] = []; // a list of sources with no numbers
  const blocks: { text: string; section?: string; kind: Para["kind"]; lead?: string }[] = [];
  const full = lines.filter(l => l.trim());
  const wrapped = full.length > 3 && full.filter(l => l.length > 110).length < full.length / 4; // each line cut at a margin
  const spaced = lines.some((l, i) => i > 0 && !l.trim() && lines[i - 1].trim());
  let section: string | undefined;
  let listing = 0; // the level of a heading like References, while under it
  let open: "body" | "note" | "entry" | undefined;
  let last = "";
  let highest = 0; // the last footnote number seen in the body
  lines.forEach((line, i) => {
    const s = line.trim();
    if (!s) return void (open = undefined);
    const md = s.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    const under = lines[i + 1]?.trim();
    const bare = s.replace(/^\*\*(.+)\*\*:?$/, "$1").replace(/:$/, "");
    const alone = !lines[i - 1]?.trim() || open !== "body";
    const looks = alone && s.length < 90 && !/[.!?,;]$/.test(s) && (/^\*\*.+\*\*:?$/.test(s) || LIST_OF_SOURCES.test(bare) || (/^(?:\d+(?:\.\d+)*\.?|[IVX]+\.|[A-Z]\.)?\s*[\p{Lu}][^.[\]()]*$/u.test(s) && !under && count(s) < 12 && !/^[-*]/.test(s)) || (!!under && /^(?:={3,}|-{3,})$/.test(under)));
    if (/^(?:[=*_-]\s?){3,}$/.test(s)) return void (open = undefined);
    if (md || looks) {
      const words = tidy((md?.[2] ?? bare).replace(/[*_`]+/g, ""));
      const level = md?.[1].length ?? 2;
      if (LIST_OF_SOURCES.test(words)) listing = level;
      else if (!listing || !md || level <= listing) {
        // under References, a plain short line is an entry, not a heading
        if (listing && !md && !/^\*\*/.test(s)) return void (entries.push(s), (open = "entry"));
        listing = 0;
      }
      if (!title && !blocks.length && !listing && (md?.[1].length === 1 || i === 0) && !/^(?:abstract|introduction|(?:executive )?summary|background|overview)$/i.test(words)) title = words;
      section = words;
      return void (open = undefined);
    }
    const def = s.match(/^\[\^([^\]]+)\]:?\s+(.+)/) ?? s.match(/^\[(\d{1,3})\]:?\s+(.+)/) ?? s.match(/^([⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})\s*(.+)/) ?? (listing || /^_{5,}/.test(lines[i - 1] ?? "") ? s.match(/^(\d{1,3})[.)]?\s+(.+)/) : null) ?? (highest && open !== "body" && /https?:|\bId\.|\bIbid|\bv\.\s|\bdoi\b/.test(s) ? s.match(/^(\d{1,3})[.)]?\s+(.+)/) : null);
    if (def) {
      last = plainSup(def[1]);
      if (!notes.has(last)) notes.set(last, def[2]);
      return void (open = "note");
    }
    if (open === "note") return void notes.set(last, `${notes.get(last)} ${s}`);
    if (listing) {
      const more = open === "entry" && (spaced ? wrapped : /^\s{2,}/.test(line));
      if (more && !(/^\p{Lu}[\p{L}'’-]+,\s/u.test(s) && new RegExp(`\\b${YEAR}\\b`).test(s) && /[.]$|https?:\S+$/.test(entries.at(-1) ?? ""))) entries[entries.length - 1] += ` ${s}`;
      else entries.push(s.replace(/^[-*•]\s+/, ""));
      return void (open = "entry");
    }
    highest = Math.max(highest, ...[...s.matchAll(/\[\^?(\d{1,3})\]|(?<=[.,;"”)])(\d{1,3})(?=[\s,]|$)|([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g)].map(m => Number(m[1] ?? m[2] ?? plainSup(m[3]))));
    const bullet = s.match(/^(?:[-*•+]|\d{1,3}[.)])\s+(.+)/);
    const row = /^\|.*\|$/.test(s);
    if (open === "body" && !bullet && !row && (wrapped || !/[.!?:]["”)\]]*(?:\[[^\]]*\])*$/.test(lines[i - 1]?.trim() ?? ""))) {
      const b = blocks.at(-1)!;
      b.text = /\p{Ll}-$/u.test(b.text) && /^\p{Ll}/u.test(s) ? b.text.slice(0, -1) + s : `${b.text} ${s}`;
    } else {
      const intro = blocks.findLast(b => b.kind === "prose" && b.section === section);
      const lead = bullet && intro && /:\s*$/.test(intro.text) ? intro.text.slice(-300) : undefined;
      blocks.push({ text: bullet?.[1] ?? s.replace(/^>\s*/, ""), section, kind: bullet ? "item" : row ? "aside" : "prose", ...(lead && { lead }) });
    }
    open = "body";
  });

  // ---- one source, from the words of a footnote or a reference ----

  const cases: { source: Source; name: string; volume: string }[] = [];
  const volumeOf = (s: string) => s.match(new RegExp(`(\\d{1,4})\\s(${REPORTER})`))?.slice(1).join(" ").replace(/\s/g, "") ?? "";
  function lawSource(cite: string, name: string | undefined, label: string): Source {
    const volume = volumeOf(cite);
    const at = cite.match(/\bat\s(?:paras?\.?\s)?\*?([\d–-]+)/)?.[1] ?? cite.match(/\s\d+,\s(\d+(?:[–-]\d+)?)(?=[\s,;.)]|$)/)?.[1];
    if (new RegExp(`${REPORTER}\\sat\\s`).test(cite)) {
      // "123 F.3d at 460" is a case already cited in full
      const known = cases.findLast(c => c.volume === volume && (!name || c.name.includes(name.split(/\s/)[0])));
      if (known) return { ...known.source, label, ...(at && { pages: at }) };
    }
    const s = source({
      label,
      title: name,
      date: cite.match(/\((?:[^()]*\s)?(\d{4})\)/)?.[1] ?? cite.match(/^\[(\d{4})\]|^((?:19|20)\d\d)\s/)?.slice(1).find(Boolean),
      publisher: cite.match(/\(([^()]*?)\s*\d{4}\)/)?.[1]?.replace(/,?\s*(?:Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)[a-z.]*\s\d+,$/, "") || undefined,
      urls: uniq([lawLink(cite)]),
      pages: at,
      raw: [name, cite].filter(Boolean).join(", "),
    });
    cases.push({ source: s, name: name ?? "", volume });
    return s;
  }
  const statute = (m: RegExpMatchArray, label: string): Source => {
    const cfr = /C\.?\s?F/.test(m[2]);
    return source({ label, title: m[0], urls: [cfr ? `https://www.law.cornell.edu/cfr/text/${m[1]}/${m[3]}` : `https://www.law.cornell.edu/uscode/text/${m[1]}/${m[3]}`], raw: m[0] });
  };
  // The case name right before a citation, and where it starts.
  function nameBefore(before: string): { name?: string; from: number } {
    const near = Math.max(0, before.length - 300);
    const m = before.slice(near).match(NAMED);
    if (!m) return { from: before.length };
    let name = m[1];
    // "...in the States. Smith v. Jones": the name starts after the sentence
    const left = name.split(/\sv\.?\s/)[0];
    const cut = [...left.matchAll(/\p{L}{5,}\.\s+(?=\p{Lu})/gu)].at(-1);
    if (cut) name = name.slice(cut.index + cut[0].length);
    for (let next = name.replace(SIGNAL, ""); next !== name; next = name.replace(SIGNAL, "")) name = next;
    return { name, from: before.length - m[0].length + m[1].length - name.length + (m[0].length - m[0].trimStart().length) };
  }
  const urlsIn = (s: string) => [...s.matchAll(URL_RE)].map(m => cleanUrl(m[0]));

  function described(text: string, label: string): Source {
    const words = tidy(text.replace(/\[([^\]]*)\]\((https?:[^\s)]+)\)/g, "$1 $2"));
    const clean = tidy(words.replace(URL_RE, "").replace(/[*_`]+/g, m => (m.length === 1 ? m : "")));
    const year = clean.match(new RegExp(`\\(?\\b(${YEAR}[a-z]?)\\b[^()]{0,20}\\)?`));
    const quoted = clean.match(/[“"]([^”"]{8,}?)[,.]?[”"]/);
    const italic = clean.match(/(?<![\p{L}\p{N}])[*_]([^*_]{6,}?)[*_]/u);
    const apa = clean.match(new RegExp(`\\(${YEAR}[a-z]?[^()]*\\)[.,]?\\s+(?![“"])(\\p{L}.+?)(?:[.?!](?:\\s|$)|$)`, "u"));
    const name = apa?.[1] ?? quoted?.[1] ?? italic?.[1] ?? clean.slice(0, 200);
    const cut = apa ? clean.search(new RegExp(`\\(${YEAR}`)) : quoted?.index ?? italic?.index ?? 0;
    const arxiv = words.match(/arxiv[:\s.]+(?:org\/(?:abs|pdf)\/)?(\d{4}\.\d{4,5})/i)?.[1];
    const pmc = words.match(/\bPMC\s?(\d{4,})/i)?.[1];
    return source({
      label,
      title: name.replace(/[*_]+/g, "").replace(/^(?:see|source|available at)\b[:\s]*$/i, "").replace(/[.,;:\s]+$/, ""),
      author: cut > 1 && cut < 250 ? clean.slice(0, cut).replace(/[*_]+/g, "").replace(/[\s,.:(]+$/, "") : undefined,
      date: year?.[1],
      urls: uniq([pmc && PMC(pmc), arxiv && ARXIV(arxiv), ...urlsIn(words).filter(u => !/doi\.org\//.test(u) && !(arxiv && /arxiv\.org/.test(u)))]),
      doi: cleanDoi(words),
      pmid: words.match(/\bPMID:?\s*(\d+)/i)?.[1],
      isbn: words.match(/\bISBN(?:-1[03])?:?\s*([\dXx][\dXx-]{8,})/i)?.[1],
      pages: clean.match(/\b(?:pp?\.|pages?|at)\s*(\d[\d–-]*)/)?.[1] ?? clean.match(/\d\)?:\s?(\d+[–-]\d+)/)?.[1],
      raw: words,
    });
  }

  const done = new Map<string, Source[]>();
  function noted(id: string, depth = 0): Source[] {
    const have = done.get(id);
    if (have) return have;
    const label = id.match(/\d+/)?.[0] ?? id;
    const text = notes.get(id);
    if (text === undefined) return [source({ label, urls: [], raw: `[${id}]` })];
    done.set(id, []); // a note that leads back to itself
    const at = text.match(/\bat\s([\d–-]+)|\bpp?\.\s*([\d–-]+)/)?.slice(1).find(Boolean);
    const paged = (s: Source[]) => s.map(x => ({ ...x, label, ...(at && { pages: at }) }));
    const supra = text.match(/\b(?:supra|above),?\s(?:note|n\.)\s?(\d+)/i)?.[1];
    let out: Source[] = [];
    if (/^(?:see\s)?(?:id|ibid)\b/i.test(text)) out = paged(notes.has(String(Number(id) - 1)) ? noted(String(Number(id) - 1), depth + 1).slice(-1) : []);
    else if (supra && depth < 20) out = paged(noted(supra, depth + 1).slice(0, 1));
    else {
      const law = lawHits(text, label);
      if (law.length) out = law.flatMap(h => h.sources);
      // several links are several sources
      else out = (urlsIn(text).length > 1 ? text.split(/;\s+(?=\S)/).filter(p => count(p) > 0) : [text]).map(p => described(p, label));
      // no link, date or number: words to the reader, not a source
      if (!law.length && out.every(s => !s.urls.length && !s.doi && !s.date && !s.isbn && !s.pages) && /^(?:this|these|the|we|all|for|in|our|it|note)\b.*\b(?:is|are|was|were|includes?|excludes?|refers?|means?|use|used|have|has|do|does)\b/i.test(text)) out = [];
    }
    done.set(id, out);
    return out;
  }

  // ---- citations in the body ----

  function lawHits(s: string, label?: string): Hit[] {
    const out: Hit[] = [];
    let previous: Source | undefined;
    const place = (from: number, to: number, begins: number, sources: Source[]) => {
      // on its own after the sentence, it's for what came before. Inside one
      // ("In Smith v. Jones, … the court held"), it's for all of it.
      let a = begins;
      const lead = s.slice(0, a).match(LEADS);
      if (lead) a = a - lead[0].length + lead[0].search(/\S/) + (/^[(;]/.test(lead[0].trimStart()) ? 1 : 0);
      const before = s.slice(0, a).trimEnd();
      const after = s.slice(to);
      const apart = !before || /[.!?;(][”"’)\]]*(?:\[\^?\d+\])*$/.test(before) || !!lead || (/,$/.test(before) && /^\s*(?:[.;)]|$)/.test(after)) || (out.at(-1)?.to === before.length && !out.at(-1)!.whole);
      if (!apart) return out.push({ from, to, sources, whole: true, text: "" });
      const end = to + (/^\s*[.;]?(?:\s*\))?/.exec(after)?.[0].length ?? 0);
      const bracket = /\($/.test(before) && s.slice(to, end).includes(")");
      const stop = bracket || !/[.!?;][”"’)\]]*$/.test(before) ? to + (bracket ? after.indexOf(")") + 1 : 0) : end;
      out.push({ from: bracket ? before.length - 1 : a, to: stop, sources });
    };
    const found = [
      ...[...s.matchAll(LAW)].filter(m => /\d$|\)$|_$/.test(m[0])).map(m => ({ m, law: true, id: false })),
      ...[...s.matchAll(STATUTE)].map(m => ({ m, law: false, id: false })),
      ...[...s.matchAll(/\b(?:Id|Ibid)\.(?:,?\sat\s(?:paras?\.?\s)?\*?([\d–-]+))?/gi)].filter(m => /^[Ii]/.test(m[0])).map(m => ({ m, law: false, id: true })),
    ].sort((a, b) => a.m.index - b.m.index);
    for (const { m, law, id } of found) {
      const to = m.index + m[0].length;
      if (out.length && m.index < out.at(-1)!.to) continue;
      if (id) {
        const from = previous ?? cases.at(-1)?.source;
        if (from) place(m.index, to, m.index, [{ ...from, label: label ?? m[0], ...(m[1] && { pages: m[1] }) }]);
        continue;
      }
      if (!law) {
        previous = statute(m, label ?? m[0]);
        const before = out.length;
        place(m.index, to, m.index, [previous]);
        const hit = out[before];
        if (hit?.whole) hit.text = m[0]; // "Under 42 U.S.C. § 1983, …" needs it to read
        continue;
      }
      const start = out.at(-1)?.to ?? 0;
      let { name, from } = nameBefore(s.slice(start, m.index));
      // "Smith, 123 F.3d at 460"
      if (!name && /\sat\s/.test(m[0])) {
        const one = s.slice(start, m.index).match(/(\p{Lu}[\p{L}'’&-]+),\s*$/u);
        if (one) [name, from] = [one[1], one.index!];
      }
      previous = lawSource(m[0], name, label ?? name ?? m[0]);
      place(start + from + (name?.length ?? 0), to, start + from, [previous]);
    }
    return out;
  }

  const surname = (s: string) => squash(s.replace(/^(?:see|e\.g\.,?|cf\.?|also)\s+/i, "").match(/[\p{L}'’-]+(?=\s*(?:,|&|\band\b|\bet\b|$))/u)?.[0] ?? s);
  function entry(people: string, year: string): Source | undefined {
    const [first, ...others] = people.split(/,\s|\s(?:and|&)\s|\set\sal/).map(surname).filter(Boolean);
    const fits = entries.filter(e => {
      const at = e.search(new RegExp(`\\b${year}\\b`));
      return at >= 0 && squash(e.slice(0, 120).split(/\d/)[0]).includes(first);
    });
    const best = fits.find(e => squash(e.slice(0, 40)).startsWith(first) && others.every(o => squash(e).includes(o))) ?? fits.find(e => squash(e.slice(0, 40)).startsWith(first)) ?? fits[0];
    return best ? described(best, `${people} ${year}`) : undefined;
  }

  function hits(s: string): Hit[] {
    const out: Hit[] = [];
    const push = (m: RegExpMatchArray, h: Omit<Hit, "from" | "to">, from = m.index!, to = m.index! + m[0].length) => out.push({ from, to, ...h });
    const numbered = (list: string) =>
      list.split(/\s*[,;]\s*/).flatMap(part => {
        const [a, b = a] = part.split(/[–-]/).map(Number);
        return Array.from({ length: Math.min(b - a, 30) + 1 }, (_, i) => String(a + i));
      });
    for (const m of s.matchAll(/\s*\[\^([^\]]+)\]/g)) push(m, { sources: noted(plainSup(m[1])) });
    for (const m of s.matchAll(/\s*\[(\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*)(?:,?\s(?:pp?\.|at|para\.?)\s?([\d–-]+))?\](?!\()/g)) {
      const all = numbered(m[1]);
      if (notes.size && all.some(n => notes.has(n))) push(m, { sources: all.flatMap(n => noted(n)).map(x => (m[2] ? { ...x, pages: m[2] } : x)) });
    }
    for (const m of s.matchAll(/(?<=\S)([⁰¹²³⁴⁵⁶⁷⁸⁹]+(?:[,–⁻][⁰¹²³⁴⁵⁶⁷⁸⁹]+)*)/g)) {
      const all = numbered(plainSup(m[1]).replace("⁻", "-"));
      if (POWER.test(s.slice(Math.max(0, m.index - 8), m.index))) continue;
      if (all.every(n => notes.has(n))) push(m, { sources: all.flatMap(n => noted(n)) });
    }
    // pasted from a PDF, the raised number is just a number: "the rule.12 The"
    for (const m of s.matchAll(/(?<=[\p{L})%”"’][.,;:?!]?["”’)]?)(?<=[.,;:?!”"’)])(\d{1,3}(?:[,–-]\d{1,3})*)(?=\s|$)/gu)) {
      if (NUMBERED.test(s.slice(Math.max(0, m.index - 8), m.index))) continue;
      const all = numbered(m[1]);
      if (all.every(n => notes.has(n))) push(m, { sources: all.flatMap(n => noted(n)) });
    }
    // a link on the words of a sentence backs the sentence. ([CNN](…)) is a footnote
    for (const m of s.matchAll(/(\(\s*)?(!?)\[([^\]]*)\]\(<?(https?:[^\s)>]+(?:\([^\s)]*\)[^\s)>]*)?)>?(?:\s+"[^"]*")?\)(\s*\))?/g)) {
      const [, before, image, label, url, after] = m;
      const at = m.index + (before && !after ? before.length : 0);
      const to = m.index + m[0].length - (after && !before ? after.length : 0);
      const sources = [source({ label: tidy(label) || "link", title: tidy(label) || undefined, urls: [cleanUrl(url)], raw: m[0] })];
      if (image) push(m, { sources: [], text: "" });
      else if ((before && after) || /^(?:\d+|source|link|ref|\[?\d+\]?|[\w-]+(?:\.[\w-]+)+(?:\/\S*)?|https?:.*)$/i.test(label.trim())) push(m, { sources }, at, to);
      else push(m, { sources, whole: true, text: label }, at, to);
    }
    for (const m of s.matchAll(/(?:\(\s*(?:source:?|see:?|available at:?)?\s*|<|(?:source|available at|see):?\s+)?(https?:\/\/[^\s<>"”]+)>?/gi)) {
      const url = cleanUrl(m[1]);
      const start = m[0].indexOf(m[1]);
      let to = m.index + start + url.length;
      if (/^</.test(m[0]) && s[to] === ">") to++;
      const bracket = m[0].startsWith("(") && s.slice(to).match(/^\s*\)/)?.[0].length;
      push(m, { sources: [source({ label: "link", urls: [url], raw: url })] }, m.index + (m[0].startsWith("(") && !bracket ? 1 : 0), to + (bracket || 0));
    }
    out.push(...lawHits(s));
    if (entries.length) {
      for (const m of s.matchAll(new RegExp(`\\s*[([]([^()[\\]]*?\\b${YEAR}[a-z]?\\b[^()[\\]]*)[)\\]]`, "gu"))) {
        const parts = m[1].split(/;\s*/).map(p => p.match(new RegExp(`^(?:see(?: also)?\\s|e\\.g\\.,?\\s|cf\\.?\\s)?(${PEOPLE}),?\\s(${YEAR}[a-z]?)((?:,\\s${YEAR}[a-z]?)*)(?:,?\\s?(?:pp?\\.|para\\.?|:)?\\s?([\\d–-]+))?$`, "iu")));
        if (!parts.every(Boolean) || new RegExp(`^(?:${MONTHS}|Spring|Summer|Autumn|Fall|Winter|In|Since)\\b`).test(m[1])) continue;
        push(m, {
          sources: parts.flatMap(p =>
            [p![2], ...p![3].split(/,\s/).filter(Boolean)].map(year => ({
              ...(entry(p![1], year) ?? source({ label: `${p![1]} ${year}`, author: p![1], date: year, urls: [], raw: p![0] })),
              ...(p![4] && { pages: p![4] }),
            })),
          ),
        });
      }
      // "Smith and Lee (2020) found that …"
      for (const m of s.matchAll(new RegExp(`(${PEOPLE})(?:['’]s)?\\s\\((${YEAR}[a-z]?)(?:,\\s?(?:pp?\\.\\s?)?([\\d–-]+))?\\)`, "gu"))) {
        const found = entry(m[1], m[2]);
        if (found) push(m, { whole: true, text: m[0], sources: [{ ...found, ...(m[3] && { pages: m[3] }) }] });
      }
    }
    // the first to start wins where two overlap
    return out.sort((a, b) => a.from - b.from || b.to - a.to).filter((h, i, all) => !all.slice(0, i).some(x => x.from <= h.from && x.to > h.from));
  }

  const paras: Para[] = [];
  let head: string[] | undefined;
  for (const b of blocks) {
    const words = b.text.replace(/(\*\*|__)(?=\S)([^*_]+?)\1/g, "$2").replace(/(?<![\p{L}\p{N}*_/])([*_])(?=\S)([^*_\n]+?)(?<=\S)\1(?![\p{L}\p{N}*_])/gu, "$2").replace(/`([^`]+)`/g, "$1");
    const read = (s: string) => {
      const p = para(b.kind, b.section);
      if (b.lead) p.lead = b.lead;
      let at = 0;
      for (const h of hits(s)) {
        p.text += s.slice(at, h.from) + (h.text ?? "");
        // "[1]Next" has no space to split at
        if (/[.!?]["”]?$/.test(p.text) && /^\p{L}/u.test(s.slice(h.to))) p.text += " ";
        if (h.sources.length) p.marks.push({ at: p.text.trimEnd().length, sources: h.sources, ...(h.whole && { whole: true }) });
        at = h.to;
      }
      p.text += s.slice(at);
      return p;
    };
    if (b.kind !== "aside") {
      head = undefined;
      paras.push(read(words));
      continue;
    }
    // a Markdown table: "row, column: value"
    const cells = words.slice(1, -1).split(/(?<!\\)\|/).map(c => c.trim());
    if (!head) head = cells.map(c => tidy(c));
    else if (cells.length === head.length && !cells.every(c => /^:?-*:?$/.test(c))) {
      const ps = cells.map(read);
      const said = ps.map((p, x) => (/[\p{L}\p{N}]/u.test(p.text) ? `${head![x] ? `${head![x]}: ` : ""}${tidy(p.text)}` : ""));
      const whole = said.filter(Boolean).join("; ");
      ps.forEach((p, x) => {
        const text = said[x] ? (x ? `${tidy(ps[0].text)}, ${said[x]}` : "") : whole;
        if (p.marks.length && text) paras.push({ ...para("aside", b.section, text), lead: `${whole}.`, marks: [{ at: text.length, sources: p.marks.flatMap(m => m.sources) }], keep: [[0, text.length]] });
      });
    }
  }
  return { ...(title && { title }), ...settle(paras.filter(p => p.text.trim())) };
}
