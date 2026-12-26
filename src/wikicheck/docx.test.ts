import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { readDocument } from "./claims.ts";
import { readDocx } from "./docx.ts";

// ---- a .docx, from the XML of its parts ----

function zip(files: Record<string, string | Buffer>, stored = false): Buffer {
  const [locals, central]: Buffer[][] = [[], []];
  let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const [raw, path] = [Buffer.from(body as string), Buffer.from(name)];
    const data = stored ? raw : deflateRawSync(raw);
    const head = Buffer.alloc(26); // from the version needed to the extra field's length: the same in both places
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(stored ? 0 : 8, 4);
    head.writeUInt32LE(data.length, 14);
    head.writeUInt32LE(raw.length, 18);
    head.writeUInt16LE(path.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    locals.push(Buffer.from("PK\x03\x04"), head, path, data);
    central.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), head, tail, path);
    at += 30 + path.length + data.length;
  }
  const list = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06");
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, list, end]);
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const rels = (all: [id: string, type: string, target: string][]) => `<Relationships>${all.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join("")}</Relationships>`;
const r = (text: string, props = "") => `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (inside: string, props = "") => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}${inside}</w:p>`;
const style = (id: string) => `<w:pStyle w:val="${id}"/>`;
const foot = (id: number) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`;
const end = (id: number) => `<w:r><w:endnoteReference w:id="${id}"/></w:r>`;
const cell = (inside: string, props = "") => `<w:tc>${props && `<w:tcPr>${props}</w:tcPr>`}${p(inside)}</w:tc>`;
const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
const field = (code: string, shown: string) => `${char("begin")}<w:r><w:instrText>${code}</w:instrText></w:r>${char("separate")}${shown}${char("end")}`;
const item = (list: number, inside: string) => p(inside, `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${list}"/></w:numPr>`);
const level = (id: number, format: string, text: string) => `<w:abstractNum w:abstractNumId="${id}"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/></w:lvl></w:abstractNum>`;

const STYLES = `<w:styles ${NS}><w:style w:styleId="Titel"><w:name w:val="Title"/></w:style><w:style w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="Clause"><w:name w:val="Clause"/><w:basedOn w:val="berschrift1"/></w:style><w:style w:styleId="TOC1"><w:name w:val="toc 1"/></w:style></w:styles>`;
const LISTS = `<w:numbering ${NS}>${level(0, "bullet", "*")}${level(1, "decimal", "%1.")}${level(2, "decimal", "[%1]")}${[0, 1, 2].map(n => `<w:num w:numId="${n + 1}"><w:abstractNumId w:val="${n}"/></w:num>`).join("")}</w:numbering>`;

function docx(body: string, notes: { feet?: string[]; ends?: string[] } = {}, stored = false): Buffer {
  const listed = (name: string, all: string[] = []) => `<w:${name}s ${NS}><w:${name} w:type="separator" w:id="0"><w:p/></w:${name}>${all.map((n, i) => `<w:${name} w:id="${i + 1}">${p(`<w:r><w:${name}Ref/></w:r>${n.startsWith("<") ? n : r(` ${n}`)}`)}</w:${name}>`).join("")}</w:${name}s>`;
  return zip(
    {
      "_rels/.rels": rels([["rId1", "officeDocument", "word/document.xml"]]),
      "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?><w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`,
      "word/_rels/document.xml.rels": rels([["a", "styles", "styles.xml"], ["b", "numbering", "/word/numbering.xml"], ["c", "footnotes", "footnotes.xml"], ["d", "endnotes", "endnotes.xml"], ["web", "hyperlink", "https://example.com/a_(b)?x=1&amp;y=2"]]),
      "word/styles.xml": STYLES,
      "word/numbering.xml": LISTS,
      "word/footnotes.xml": listed("footnote", notes.feet),
      "word/_rels/footnotes.xml.rels": rels([["web", "hyperlink", "https://example.com/note"]]),
      "word/endnotes.xml": listed("endnote", notes.ends),
    },
    stored,
  );
}
const read = (...args: Parameters<typeof docx>) => readDocx(docx(...args));

// ---- tests ----

test("a brief made by pandoc comes out as its five claims, each on its own source", () => {
  const got = readDocument(readDocx(readFileSync(new URL("./fixtures/brief.docx", import.meta.url))));
  assert.equal(got.title, "Harbour Tolls Brief");
  assert.deepEqual(
    got.claims.map(c => [c.text, c.section, ...c.sources.map(s => [s.label, s.title, s.urls[0], s.pages])]),
    [
      ["The harbour opened in 1874.", "Background", ["1", "The Light at Sea", "https://example.com/light", undefined]],
      ["It was rebuilt after the fire of 1902", "Background", ["2", "Smith v. Jones", "https://www.courtlistener.com/c/F.3d/123/456/", "460"]],
      ["then sold to the city.", "Background", ["3", "Smith v. Jones", "https://www.courtlistener.com/c/F.3d/123/456/", "462"]],
      ["Traffic grew by 40 percent between 2019 and 2021.", "Traffic", ["4", "Annual Traffic Report", "https://example.com/traffic", undefined]],
      ["2021, Boats: 434", "Traffic", ["5", "The Light at Sea", "https://example.com/light", "9"]],
    ],
  );
  assert.equal(got.uncited, 2);
});

test("headings by style, in any language, and no table of contents", () => {
  const long = "The defendant shall keep the pier in good repair at its own cost for as long as the lease runs, and shall tell the owner of any damage.";
  assert.equal(
    read(p(r("Contents")) + p(field("TOC \\o", r("Plan 1")), style("TOC1")) + p(r("Costs 2") + char("end"), style("TOC1")) + p(r("Pier"), style("Titel")) + p(r("Plan"), style("berschrift1")) + p(r(long), style("Clause")) + p(r("In short", "<w:b/>"))),
    `# Pier\n\n# Plan\n\n${long}\n\n**In short**`,
  );
});

test("tracked changes read as if accepted, with deleted notes not counted", () => {
  const cut = (s: string) => `<w:del w:id="9"><w:r><w:delText>${s}</w:delText></w:r></w:del>`;
  const body =
    p(r("It cost ") + cut("$3m") + `<w:ins w:id="8">${r("$4m")}</w:ins>` + r(".") + `<w:del w:id="7">${foot(1)}</w:del>` + foot(2)) +
    p(r("One half"), `<w:rPr><w:del w:id="6"/></w:rPr>`) +
    p(r(" and the other.")) +
    p(`<w:moveFrom w:id="5">${r("Moved.")}</w:moveFrom><w:del w:id="4">${field('HYPERLINK "https://example.com/old"', r("old"))}</w:del>`) +
    p(`<w:moveTo w:id="5">${r("Moved.")}</w:moveTo>`);
  assert.equal(read(body, { feet: ["Gone.", "Budget 2024."] }), "It cost $4m.[^1]\n\nOne half and the other.\n\nMoved.\n\n[^1]: Budget 2024.");
});

test("tables, with merged cells, and a box that is only drawn as one", () => {
  const row = (...cells: string[]) => `<w:tr>${cells.join("")}</w:tr>`;
  const body =
    `<w:tbl>${row(cell(r("Item")), cell(r("Cost"), '<w:gridSpan w:val="2"/>'))}${row(cell(r("Roads"), '<w:vMerge w:val="restart"/>'), cell(r("$2m") + foot(1)), cell(r("a|b")))}${row(cell("", "<w:vMerge/>"), cell(r("$3m")), cell(""))}</w:tbl>` +
    `<w:tbl>${row(cell(r("Boxed words.") + foot(1)))}</w:tbl>`;
  const got = read(body, { feet: ["Budget 2024."] });
  assert.equal(got, "| Item | Cost | Cost |\n| --- | --- | --- |\n| Roads | $2m[^1] | a\\|b |\n| Roads | $3m |  |\n\nBoxed words.[^1]\n\n[^1]: Budget 2024.");
  assert.deepEqual(readDocument(got).claims.map(c => c.text), ["Roads, Cost: $2m", "Boxed words."]);
});

test("links and field codes show their words, and endnotes follow the footnotes", () => {
  const body =
    p(`<w:hyperlink r:id="web">${r("A pier")}</w:hyperlink>` + r(" &amp; ") + field('HYPERLINK "https://example.com/f"', r("a field")) + r(" &#8212; &lt;b&gt; &bogus;")) +
    p(r("Zotero") + field("ADDIN ZOTERO_ITEM CSL_CITATION {json}", r("(Lee, 2020)")) + `<w:fldSimple w:instr="CITATION a > b">${r("(Word, 2021)")}</w:fldSimple>` + r("secret", "<w:vanish/>")) +
    p(r("First.") + end(1) + r(" Second.") + foot(1));
  assert.equal(
    read(body, { feet: [`<w:hyperlink r:id="web">${r("https://example.com/no...")}</w:hyperlink>`], ends: ["An endnote."] }),
    "[A pier](https://example.com/a_%28b%29?x=1&y=2) & [a field](https://example.com/f) — < b> &bogus;\n\nZotero(Lee, 2020)(Word, 2021)\n\nFirst.[^2] Second.[^1]\n\n[^2]: An endnote.\n[^1]: https://example.com/note",
  );
});

test("numbered sources and Word's notes don't get mixed up", () => {
  const list = p(r("References"), style("berschrift1")) + item(3, r("Lee, K. (2022). Remote work.")) + item(3, r("Patel, S. (2021). Cities."));
  const titles = (text: string) => readDocument(text).claims.map(c => [c.text, ...c.sources.map(s => s.title)]);
  assert.deepEqual(titles(read(p(r("Work moved [2].")) + p(r("Few came.") + foot(1)) + list, { feet: ["Budget Office, 2024."] })), [["Work moved.", "Cities"], ["Few came.", "Budget Office, 2024"]]);
  // nothing cites the list by number, so note 1 is still note 1
  assert.deepEqual(titles(read(p(r("Few came.") + foot(1) + r(" None stayed.") + foot(2)) + list, { feet: ["Budget Office, 2024.", "Ibid., at 7."] })), [["Few came.", "Budget Office, 2024"], ["None stayed.", "Budget Office, 2024"]]);
  // raised by hand, but not the 2 in m2
  assert.deepEqual(titles(read(p(r("It covers 40 m") + r("2", '<w:vertAlign w:val="superscript"/>') + r(" of land.") + r("1", '<w:vertAlign w:val="superscript"/>')) + list)), [["It covers 40 m2 of land.", "Remote work"]]);
});

test("a paragraph that starts with a number isn't taken for a note", () => {
  const got = readDocument(read(p(r("It opened.") + foot(1)) + p(r("12. In Smith v. Jones, the pier was sold.") + foot(2)) + item(1, r("Boats came.") + foot(1)), { feet: ["Budget 2024.", "City 2023."] }));
  assert.deepEqual(got.claims.map(c => [c.text, c.sources[0].title]), [["It opened.", "Budget 2024"], ["In Smith v. Jones, the pier was sold.", "City 2023"], ["Boats came.", "Budget 2024"]]);
});

test("a stored zip reads the same as a deflated one", () => {
  assert.equal(read(p(r("Hello.")), {}, true), "Hello.");
});

test("bombs stop at the cap", () => {
  const bomb = docx(p(r("a".repeat(60_000_000))));
  assert.ok(bomb.length < 100_000);
  assert.throws(() => readDocx(bomb), { code: "ERR_BUFFER_TOO_LARGE" });
  // no one part is over it, but together they are
  assert.throws(() => read(p(r("a".repeat(30_000_000)) + foot(1)), { feet: ["b".repeat(30_000_000)] }), { code: "ERR_BUFFER_TOO_LARGE" });
  assert.throws(() => read("<w:p>".repeat(100_000)), /too much XML/);
  assert.throws(() => readDocx(zip({ "word/document.xml": `<!DOCTYPE a [<!ENTITY b "c">]><w:document><w:body>&b;</w:body></w:document>` })), /DOCTYPE/);
});

test("broken files fail, and don't come out half read", () => {
  const good = docx(p(r("Hello.")));
  assert.throws(() => readDocx(new Uint8Array()));
  assert.throws(() => readDocx(Buffer.from("not a zip")), /not a zip/);
  assert.throws(() => readDocx(good.subarray(0, good.length - 200)));
  const bent = Buffer.from(good);
  bent.fill(0xff, 60, 200);
  assert.throws(() => readDocx(bent));
  assert.throws(() => read("<w:p><w:r>"), /tags don't match/);
  assert.throws(() => readDocx(zip({ "xl/workbook.xml": "<workbook/>" })), /not a Word document/);
});
