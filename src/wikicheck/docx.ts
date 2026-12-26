import { inflateRawSync } from "node:zlib";
import { LIST_OF_SOURCES } from "./claims.ts";

// A Word file's text, as the Markdown readDocument reads best. A .docx is a
// zip of XML files. Only the ones with words in them are opened, and what a
// reader of the page wouldn't see (deleted text, field codes, comments) is
// left out.

const MAX_INFLATED = 20_000_000; // bytes, over every part that's opened
const MAX_NODES = 2_000_000; // elements in one part: a 1,000 page book has fewer
const MAX_DEPTH = 400;

// ---- zip ----

// Opens one file by name. The cap holds while inflating, whatever sizes the zip claims.
function unzip(bytes: Uint8Array): (name: string) => string | undefined {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = buf.lastIndexOf(Buffer.from("PK\x05\x06"));
  if (end < 0) throw new Error("not a zip, or cut short");
  const files = new Map<string, { method: number; size: number; at: number }>();
  let at = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error("the zip's list of files is broken");
    const [name, extra, comment] = [28, 30, 32].map(o => buf.readUInt16LE(at + o));
    files.set(buf.toString("utf8", at + 46, at + 46 + name).toLowerCase(), { method: buf.readUInt16LE(at + 10), size: buf.readUInt32LE(at + 20), at: buf.readUInt32LE(at + 42) });
    at += 46 + name + extra + comment;
  }
  let left = MAX_INFLATED;
  return name => {
    const file = files.get(name.toLowerCase());
    if (!file) return;
    if (buf.readUInt32LE(file.at) !== 0x04034b50) throw new Error(`${name} isn't where the zip says`);
    const from = file.at + 30 + buf.readUInt16LE(file.at + 26) + buf.readUInt16LE(file.at + 28);
    const packed = buf.subarray(from, from + file.size);
    if (packed.length < file.size) throw new Error(`${name} is cut short`);
    if (file.method !== 0 && file.method !== 8) throw new Error(`${name} is packed in a way this can't read`);
    if (left <= 0 || (!file.method && packed.length > left)) throw new Error("too big once unzipped");
    const out = file.method ? inflateRawSync(packed, { maxOutputLength: left }) : packed;
    left -= out.length;
    const utf16 = out[0] === 0xff && out[1] === 0xfe ? "utf-16le" : out[0] === 0xfe && out[1] === 0xff ? "utf-16be" : "utf-8";
    return new TextDecoder(utf16).decode(out);
  };
}

// ---- xml ----

type Node = { name: string; attrs: string; kids: Node[]; text: string };

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(lt|gt|amp|quot|apos));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return NAMED[name] ?? all;
    const code = dec ? Number(dec) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

function parse(xml: string): Node {
  const root: Node = { name: "", attrs: "", kids: [], text: "" };
  const stack = [root];
  let nodes = 0;
  const past = (what: string, from: number) => {
    const i = xml.indexOf(what, from);
    if (i < 0) throw new Error("the XML is cut short");
    return i + what.length;
  };
  for (let at = 0; ; ) {
    const open = xml.indexOf("<", at);
    const top = stack.at(-1)!;
    if (open !== at) top.text += decode(xml.slice(at, open < 0 ? undefined : open));
    if (open < 0) break;
    if (xml.startsWith("<!--", open)) at = past("-->", open + 4);
    else if (xml.startsWith("<![CDATA[", open)) {
      at = past("]]>", open);
      top.text += xml.slice(open + 9, at - 3);
    } else if (xml.startsWith("<?", open)) at = past("?>", open);
    else if (xml.startsWith("<!", open)) throw new Error("a Word file has no DOCTYPE"); // so no entities of its own
    else if (xml[open + 1] === "/") {
      at = past(">", open);
      if (stack.length < 2 || xml.slice(open + 2, at - 1).trim() !== top.name) throw new Error("the XML's tags don't match");
      stack.pop();
    } else {
      // a quoted value can hold a >
      let to = open + 1;
      for (; xml[to] !== ">"; to++) {
        if (to >= xml.length) throw new Error("the XML is cut short");
        if (xml[to] === '"' || xml[to] === "'") to = past(xml[to], to + 1) - 1;
      }
      const closed = xml[to - 1] === "/";
      const tag = xml.slice(open + 1, closed ? to - 1 : to);
      const name = tag.match(/^\S+/)?.[0] ?? "";
      const node: Node = { name, attrs: tag.slice(name.length), kids: [], text: "" };
      if (++nodes > MAX_NODES || stack.length > MAX_DEPTH) throw new Error("too much XML");
      top.kids.push(node);
      if (!closed) stack.push(node);
      at = to + 1;
    }
  }
  if (stack.length > 1) throw new Error("the XML is cut short");
  return root;
}

const attr = (node: Node | undefined, name: string) => {
  const m = node?.attrs.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
  return m ? decode(m[1] ?? m[2]) : undefined;
};
const child = (node: Node | undefined, ...path: string[]) => path.reduce((n, name) => n?.kids.find(k => k.name === name), node);
const val = (node: Node | undefined, ...path: string[]) => attr(child(node, ...path), "w:val");
const on = (node: Node | undefined, ...path: string[]) => !!child(node, ...path) && !/^(?:0|false|off)$/.test(val(node, ...path) ?? "");
const number = (s: string | undefined) => (s !== undefined && /^\d{1,9}$/.test(s) ? Number(s) : undefined);

// ---- the document ----

type Block = { text: string; level?: number; bold?: boolean; item?: boolean; num?: string; cells?: string[]; table?: number }; // level: a heading's, from 0. num: "3." or "[3]", in an automatic list
type Field = { code: string; hides: boolean; from?: number; at: number }; // from, at: the paragraph and place its shown text starts

const MARK = /\[\^\uE000(\d+)\]/g; // a note's marker, until every note has its number
const SUPS = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const NUMBERED = new RegExp(`^(?:\\[\\d{1,3}\\]:?\\s+|\\d{1,3}[.)]\\s+|[${SUPS}]{1,3}\\s*)`);
const CONTENTS = /^(?:table of |list of )?(?:contents|authorities|cases|figures|tables)$/i;
const WRAPS = new Set(["w:sdt", "w:sdtContent", "w:customXml", "w:ins", "w:moveTo", "w:smartTag"]);
const UNSEEN = new Set(["mc:Fallback", "w:pPr", "w:rPr", "w:sdtPr", "w:tblPr", "w:rt"]); // Fallback says its Choice again, for old readers
const squeeze = (s: string) => s.replace(/[^\S\n]+/g, " ").trim();
const within = (node: Node, name: string): Node[] => node.kids.flatMap(k => (k.name === name ? [k] : WRAPS.has(k.name) ? within(k, name) : []));

function link(label: string, target: string): string {
  const url = target.trim().replace(/[\s()<>|"[\]]/g, c => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`);
  const words = label.replace(MARK, "").replace(/[[\]]/g, "");
  if (!/^https?:\/\//i.test(url) || !words.trim()) return label;
  const said = /^https?:\/\/\S+$/i.test(words.trim()) ? url : `[${words.trim()}](${url})`;
  return `${/^\s/.test(words) ? " " : ""}${said}${(label.match(MARK) ?? []).join("")}${/\s$/.test(words) ? " " : ""}`;
}

export function readDocx(bytes: Uint8Array): string {
  const open = unzip(bytes);
  // A part's links to other parts and to the web, by id.
  function relsOf(path: string) {
    const xml = open(path.replace(/([^/]*)$/, "_rels/$1.rels"));
    return new Map((xml ? parse(xml).kids[0]?.kids ?? [] : []).map(r => [attr(r, "Id") ?? "", { type: attr(r, "Type")?.split("/").at(-1), target: attr(r, "Target") ?? "" }]));
  }
  type Rels = ReturnType<typeof relsOf>;
  const pathOf = (rels: Rels, type: string, from: string) => {
    const rel = [...rels.values()].find(r => r.type === type);
    return rel && decodeURIComponent(URL.parse(rel.target, `http://x/${from}`)?.pathname.slice(1) ?? "");
  };
  const main = pathOf(relsOf(""), "officeDocument", "") ?? "word/document.xml";
  const xml = open(main);
  const body = xml && child(parse(xml), "w:document", "w:body");
  if (!body) throw new Error("not a Word document");
  const mainRels = relsOf(main);
  const part = (type: string) => {
    const path = pathOf(mainRels, type, main);
    const text = path && open(path);
    return path && text ? { path, root: parse(text).kids[0] } : undefined;
  };

  const styles = new Map((part("styles")?.root?.kids ?? []).filter(k => k.name === "w:style").map(s => [attr(s, "w:styleId") ?? "", s]));
  // What a paragraph's own settings say, or its style's, or the style that one is based on.
  function styled<T>(pPr: Node | undefined, get: (props: Node | undefined, name: string) => T | undefined): T | undefined {
    let got = get(pPr, "");
    let id = val(pPr, "w:pStyle");
    for (let i = 0; got === undefined && id && i < 20; i++) {
      const style = styles.get(id);
      got = get(child(style, "w:pPr"), val(style, "w:name") ?? "");
      id = val(style, "w:basedOn");
    }
    return got;
  }

  // ---- list numbers ----

  const lists = part("numbering")?.root?.kids ?? [];
  const kinds = new Map(lists.filter(k => k.name === "w:abstractNum").map(k => [attr(k, "w:abstractNumId"), k]));
  const nums = new Map(lists.filter(k => k.name === "w:num").map(k => [attr(k, "w:numId"), k]));
  const counts = new Map<string, number[]>();
  const started = new Set<string>();
  // Word counts a list as it goes, so every item has to pass through here.
  function listed(pPr: Node | undefined): Pick<Block, "item" | "num"> {
    const id = styled(pPr, p => val(p, "w:numPr", "w:numId"));
    const list = nums.get(id);
    if (!id || !list) return {};
    const depth = Math.min(8, number(styled(pPr, p => val(p, "w:numPr", "w:ilvl"))) ?? 0);
    const kind = val(list, "w:abstractNumId") ?? "";
    const at = (nodes: Node[] | undefined, name: string) => nodes?.find(k => k.name === name && attr(k, "w:ilvl") === String(depth));
    const level = at(kinds.get(kind)?.kids, "w:lvl");
    const again = number(val(at(list.kids, "w:lvlOverride"), "w:startOverride"));
    const count = (counts.get(kind) ?? []).slice(0, depth + 1);
    if (again !== undefined && !started.has(`${id} ${depth}`)) count[depth] = again - 1;
    started.add(`${id} ${depth}`);
    count[depth] = (count[depth] ?? (number(val(level, "w:start")) ?? 1) - 1) + 1;
    counts.set(kind, count);
    if (val(level, "w:numFmt") !== "decimal") return { item: true };
    return { item: true, num: val(level, "w:lvlText")?.startsWith("[") ? `[${count[depth]}]` : `${count[depth]}.` };
  }

  // ---- words ----

  const refs: { type: string; id: string; mark?: string }[] = [];
  let rels = mainRels;
  let out: Block[] = [];
  let buf = ""; // the paragraph being read
  let here = 0; // which one that is
  let last = 0;
  let bold = false; // the words being read are
  let plain = false; // some of the paragraph isn't
  let gone = 0; // inside this many deletions
  let hidden = 0; // inside this many field codes, or fields that aren't prose
  let skipped = false; // this paragraph had one of those
  const fields: Field[] = [];

  function say(s: string) {
    if (gone || hidden) return;
    buf += s.replace(/\uE000/g, "");
    if (!bold && s.trim()) plain = true;
  }
  const walk = (node: Node) => node.kids.forEach(inline);
  function linked(node: Node, url: string) {
    const at = buf.length;
    walk(node);
    if (url) buf = buf.slice(0, at) + link(buf.slice(at), url);
  }
  const fieldLink = (code: string) => {
    const m = code.match(/^\s*HYPERLINK\s+"([^"]*)"(?:.*?\\l\s+"([^"]*)")?/i);
    return m ? m[1] + (m[2] ? `#${m[2]}` : "") : "";
  };
  const notProse = (code: string) => /^\s*(?:TOC|TOA|INDEX|PAGE|NUMPAGES)\b/i.test(code);

  // A field is its code, then what it shows: Zotero, EndNote and Word's own
  // citations are all this. A deleted one still has to be counted closed.
  function field(kind: string | undefined) {
    if (kind === "begin") {
      fields.push({ code: "", hides: true, at: 0 });
      hidden++;
      return;
    }
    const f = fields.at(-1);
    if (!f) return;
    if (kind === "separate") {
      skipped ||= notProse(f.code);
      if (f.hides && !notProse(f.code)) [f.hides, hidden] = [false, hidden - 1];
      [f.from, f.at] = [here, buf.length];
    } else if (kind === "end") {
      fields.pop();
      if (f.hides) hidden--;
      const url = f.hides || f.from !== here ? "" : fieldLink(f.code);
      if (url) buf = buf.slice(0, f.at) + link(buf.slice(f.at), url);
    }
  }

  function run(node: Node) {
    const props = child(node, "w:rPr");
    if (on(props, "w:vanish")) return node.kids.filter(k => k.name === "w:fldChar" || k.name === "w:instrText").forEach(inline);
    const own = node.kids.find(k => /^w:(?:foot|end)noteReference$/.test(k.name) && /^(?:1|true|on)$/.test(attr(k, "w:customMarkFollows") ?? ""));
    if (own) return note(own, node.kids.filter(k => k.name === "w:t").map(k => k.text).join("").trim() || "*");
    const at = buf.length;
    bold = on(props, "w:b");
    walk(node);
    if (val(props, "w:vertAlign") !== "superscript") return;
    // a raised number by hand is a footnote's, unless it's the 2 in m2 or 10 to the 6
    const [said, before] = [buf.slice(at), buf.slice(Math.max(0, at - 3), at)];
    if (/^[\d,\s–-]+$/.test(said) && (!before.trim() || new RegExp(`^\\p{L}{3}$|[.,;:!?)"”’\\]${SUPS}]$`, "u").test(before)))
      buf = buf.slice(0, at) + said.replace(/\s/g, "").replace(/-/g, "–").replace(/\d/g, d => SUPS[Number(d)]);
  }

  function note(node: Node, mark?: string) {
    if (gone || hidden) return;
    const [type, id] = [node.name === "w:endnoteReference" ? "endnotes" : "footnotes", attr(node, "w:id") ?? ""];
    let i = refs.findIndex(r => r.type === type && r.id === id);
    if (i < 0) i = refs.push({ type, id, mark }) - 1;
    buf += `[^\uE000${i}]`;
  }

  function inline(node: Node): void {
    const { name } = node;
    if (UNSEEN.has(name)) return;
    if (name === "w:t" || name === "m:t") return say(node.text);
    if (name === "w:r") return run(node);
    if (name === "w:tab" || name === "w:ptab") return say(" ");
    if (name === "w:br" || name === "w:cr") return say("\n");
    if (name === "w:noBreakHyphen") return say("-");
    if (name === "w:footnoteReference" || name === "w:endnoteReference") return note(node);
    if (name === "w:fldChar") return field(attr(node, "w:fldCharType"));
    if (name === "w:instrText") return void (fields.length && (fields.at(-1)!.code += node.text));
    if (name === "w:fldSimple") {
      const code = attr(node, "w:instr") ?? "";
      if (!notProse(code)) return linked(node, fieldLink(code));
      return void (skipped = true);
    }
    if (name === "w:hyperlink") {
      const [target, anchor] = [rels.get(attr(node, "r:id") ?? "")?.target ?? "", attr(node, "w:anchor")];
      return linked(node, anchor && !target.includes("#") ? `${target}#${anchor}` : target);
    }
    if (name === "w:del" || name === "w:moveFrom") {
      gone++;
      walk(node);
      return void gone--;
    }
    if (name === "w:txbxContent") {
      // a text box sits inside a paragraph, but reads as its own
      const host = [buf, plain, here] as const;
      buf = "";
      if (!gone && !hidden) blocks(node);
      return void ([buf, plain, here] = host);
    }
    if (name === "m:den") say("/");
    if (name === "m:sup") say("^");
    walk(node);
  }

  // ---- paragraphs and tables ----

  function paragraph(node: Node) {
    const pPr = child(node, "w:pPr");
    skipped = hidden > 0;
    if (!buf) [plain, here] = [false, ++last];
    walk(node);
    // its end was deleted, so the next one carries on from here
    const mark = child(pPr, "w:rPr");
    if (child(mark, "w:del") || child(mark, "w:moveFrom")) return;
    const text = squeeze(buf);
    buf = "";
    const contents = styled(pPr, (_, name) => /^(?:to[ca] |table of )/i.test(name) || undefined);
    const list = listed(pPr);
    if (contents || (skipped && !text)) return void (CONTENTS.test(out.at(-1)?.text ?? "") && out.pop());
    if (!text) return;
    const level = styled(pPr, (p, name) => number(val(p, "w:outlineLvl")) ?? (/^title$/i.test(name) ? 0 : /^heading [1-9]$/i.test(name) ? Number(name.slice(-1)) - 1 : undefined));
    const words = text.replace(MARK, "").trim();
    // lawyers number whole paragraphs with heading styles
    const sentence = words.length > 120 && /[.;:?!]["”’)\]]*$/.test(words);
    if (level !== undefined && level < 9 && !sentence) return void (words && out.push({ text: words.replace(/\s+/g, " "), level }));
    const heavy = !plain && words.length < 85 && !/[.!?,;]$/.test(words) && words === text;
    // two line breaks in a row are a new paragraph to a reader
    text.split(/\s*\n\s*\n\s*/).forEach((t, i) => out.push({ text: t.replace(/\s+/g, " "), bold: heavy, ...(!i && !(sentence && list.num) && list) }));
  }

  function blocks(node: Node) {
    for (const k of node.kids) {
      if (UNSEEN.has(k.name)) continue;
      if (k.name === "w:p") paragraph(k);
      else if (k.name === "w:tbl") table(k);
      else if (k.name === "w:sdt" && child(k, "w:sdtPr", "w:showingPlcHdr")) continue; // "click to enter text"
      else if (/^w:(?:del|moveFrom)$/.test(k.name)) inline(k);
      else blocks(k);
    }
  }

  function inside(cell: Node): Block[] {
    const was = out;
    out = [];
    blocks(cell);
    if (squeeze(buf)) out.push({ text: squeeze(buf).replace(/\s+/g, " ") });
    buf = "";
    const got = out;
    out = was;
    return got;
  }

  let tables = 0;
  function table(node: Node) {
    const above: string[] = []; // the last words in each column, for cells merged downwards
    const cells: Block[][] = [];
    const rows = within(node, "w:tr").map(tr => {
      const row: string[] = Array(Math.min(63, number(val(tr, "w:trPr", "w:gridBefore")) ?? 0)).fill("");
      const spans: string[] = [];
      for (const tc of within(tr, "w:tc")) {
        const props = child(tc, "w:tcPr");
        const got = inside(tc);
        cells.push(got);
        let text = got.map(b => b.cells?.join(" ") ?? b.text).join(" ").replace(/\\?\|/g, "\\|");
        const merged = child(props, "w:vMerge");
        if (merged && attr(merged, "w:val") !== "restart") text = above[row.length] ?? "";
        above[row.length] = text.replace(MARK, "");
        spans[row.length] = text;
        row.push(text);
        for (let n = Math.min(63, number(val(props, "w:gridSpan")) ?? 1); n > 1; n--) {
          spans[row.length] = text.replace(MARK, "");
          row.push("");
        }
      }
      return { row, spans, head: on(tr, "w:trPr", "w:tblHeader") };
    });
    const filled = rows.filter(r => r.row.some(Boolean));
    const width = Math.max(0, ...filled.map(r => r.row.length));
    // one row or one column is a box drawn round some words, with no header to read
    if (filled.length < 2 || width < 2) return void cells.forEach(c => c.forEach(b => out.push(b)));
    const tops = filled.findIndex(r => !r.head);
    const heads = filled.slice(0, Math.max(1, tops));
    const head = Array.from({ length: width }, (_, x) => [...new Set(heads.map(r => r.spans[x]).filter(Boolean))].join(" "));
    tables++;
    for (const row of [head, head.map(() => "---"), ...filled.slice(heads.length).map(r => r.row)]) {
      out.push({ text: "", table: tables, cells: Array.from({ length: width }, (_, x) => row[x] ?? "") });
    }
  }

  blocks(body);
  if (squeeze(buf)) out.push({ text: squeeze(buf).replace(/\s+/g, " ") });

  // ---- as Markdown ----

  const read = out;
  const parts = refs.map(ref => ref.type).filter((t, i, all) => all.indexOf(t) === i).map(type => {
    const p = part(type);
    const byId = new Map((p?.root?.kids ?? []).map(k => [attr(k, "w:id"), k]));
    return { type, byId, rels: p && relsOf(p.path) };
  });
  fields.length = gone = hidden = 0;
  const said = refs.map(({ type, id }) => {
    const from = parts.find(n => n.type === type)!;
    const node = from.byId.get(id);
    rels = from.rels ?? mainRels;
    return node ? inside(node).map(b => b.cells?.join(" ") ?? b.text).join(" ").replace(MARK, "") : "";
  });

  // Which blocks are in a list of sources, where a number is one to cite.
  let sources = false;
  const listing = read.map(b => {
    const heading = b.level !== undefined || b.bold;
    if ((!b.item || b.bold) && !b.cells && b.text.length < 90 && LIST_OF_SOURCES.test(b.text)) sources = true;
    else if (heading) sources = false;
    return sources;
  });
  const cites = read.some((b, i) => !listing[i] && new RegExp(`\\[\\d{1,3}(?:\\s*[,;–-]\\s*\\d{1,3})*\\]|[${SUPS}]`).test(b.cells?.join(" ") ?? b.text));
  const numbered = read.some((b, i) => listing[i] && (b.num || NUMBERED.test(b.text)));
  // With Word's notes and a numbered list of sources, [1] and note 1 aren't the
  // same thing: the notes give way. If nothing cites the list by number, it does.
  const apart = refs.length > 0 && cites && numbered;
  const feet = refs.filter(r => r.type === "footnotes" && !r.mark).length;
  const taken = new Set<string>();
  const seen = { footnotes: 0, endnotes: feet }; // endnotes carry on from the footnotes, so each number is one note
  const names = refs.map(r => {
    let name = `${apart ? "n" : ""}${r.mark?.replace(/[\]\s]/g, "") || ++seen[r.type as keyof typeof seen]}`;
    while (taken.has(name)) name += "'";
    taken.add(name);
    return name;
  });

  const lines = read.map((b, i) => {
    if (b.cells) return `| ${b.cells.join(" | ")} |`;
    if (b.level !== undefined) return `${"#".repeat(Math.min(6, b.level + 1))} ${b.text}`;
    if (b.bold) return `**${b.text}**`;
    if (listing[i] && refs.length && !apart) return b.item || NUMBERED.test(b.text) ? `- ${b.num ? b.text : b.text.replace(NUMBERED, "")}` : b.text;
    if (listing[i] && b.num) return `${b.num} ${b.text}`;
    if (b.item) return `- ${b.text}`;
    // "12. In Smith v. Jones" isn't note 12. Marked as a quote, it can't be taken for one
    if (refs.length && !listing[i] && (/^\[\d{1,3}\]/.test(b.text) || SUPS.includes(b.text[0]) || (/^\d{1,3}[.)]?\s/.test(b.text) && /https?:|\bId\.|\bIbid|\bv\.\s|\bdoi\b/.test(b.text)))) return `> ${b.text}`;
    return b.text;
  });
  const text = lines.map((line, i) => (i ? (read[i].table && read[i].table === read[i - 1].table ? "\n" : "\n\n") : "") + line).join("");
  const list = said.map((s, i) => s && `[^${names[i]}]: ${s}`).filter(Boolean).join("\n");
  return [text.replace(/(https?:\/\/[^\s[\]]+)(?=\[\^)/g, "$1 ").replace(MARK, (_, i: string) => `[^${names[Number(i)]}]`), list]
    .filter(Boolean)
    .join("\n\n")
    .replace(/<(?=[!/]?[a-z][a-z\d]*\b(?!:))/gi, "< "); // a tag someone typed would have it all read as HTML
}
