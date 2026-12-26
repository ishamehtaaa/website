import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readArticle, readDocument } from "./claims.ts";
import type { Reading } from "./types.ts";

const cite = (n: string, more = "") => `<ref name="${n}">{{cite web |title=${n} |url=https://example.com/${n} ${more}}}</ref>`;
const pairs = (r: Reading) => r.claims.map(c => [c.text, ...c.sources.map(s => s.title ?? s.label)]);
const only = (r: Reading) => r.claims.flatMap(c => c.sources)[0];

test("a ref covers the words back to the one before it, and earlier uncited sentences are claims of their own", () => {
  const r = readArticle(`It opened in 1874. Dr. J. Smith built it in the U.S. in 1880.${cite("a")}${cite("b")} It fell,<ref name="a" /> then rose again.${cite("c")} Nobody came.\n\nA new paragraph.${cite("d")}`);
  assert.deepEqual(pairs(r), [
    ["It opened in 1874.", "a", "b"],
    ["Dr. J. Smith built it in the U.S. in 1880.", "a", "b"],
    ["It fell", "a"],
    ["then rose again.", "c"],
    ["A new paragraph.", "d"],
  ]);
  assert.deepEqual(r.claims.map(c => c.id), ["c1-1", "c1", "c2", "c3", "c4"]);
  assert.equal(r.uncited, 1);
  assert.equal(r.claims[1].sources[0].id, r.claims[2].sources[0].id);
});

test("citation needed ends what the next ref covers", () => {
  const r = readArticle(`He swam daily.{{Citation needed|date=May 2025}} He won in 1990.${cite("a")}`);
  assert.deepEqual(pairs(r), [["He won in 1990.", "a"]]);
  assert.equal(r.uncited, 1);
});

test("named refs, list-defined refs, {{r}}, {{rp}} and undefined names", () => {
  const r = readArticle(`One is here.<ref name=x />{{rp|23}} Two is here.{{r|x|y|p1=5}} Three is here.<ref name="lost" />\n\n== References ==\n{{reflist|refs=\n<ref name="x">{{cite book|title=Book X|pages=1–99}}</ref>\n<ref name="y">{{cite book|title=Book Y}}</ref>}}`);
  assert.deepEqual(pairs(r), [["One is here.", "Book X"], ["Two is here.", "Book X", "Book Y"], ["Three is here.", "lost"]]);
  assert.deepEqual(r.claims.map(c => c.sources[0].pages), ["23", "5", undefined]);
  assert.deepEqual(r.claims.map(c => c.sources.map(s => s.label)), [["1"], ["1", "2"], ["3"]]);
});

test("short cites find the full one, by author, editor or its own anchor", () => {
  const r = readArticle(`Aa bb cc.{{sfn|Hahn|1966|pp=2–6}} Dd ee ff.<ref>{{harvnb|Shea|1983|p=4}}; {{harvnb|MFA|2014}}</ref> Gg hh ii.{{sfn|Nobody|1900}}
== Sources ==
* {{cite book|last=Hahn|first=Otto|title=My Life|year=1966|isbn=0-19-000000-1}}
* {{cite book|editor-last=Shea|title=Edited|date=May 1983}}
* {{cite book|title=List|year=2014|ref={{sfnref|MFA|2014}} }}`);
  assert.deepEqual(pairs(r), [["Aa bb cc.", "My Life"], ["Dd ee ff.", "Edited", "List"], ["Gg hh ii.", "3"]]);
  assert.equal(only(r).pages, "2–6");
  assert.deepEqual(r.claims[2].sources[0].urls, []);
});

test("links come best first: open copies, then the live page, then the archive, unless it's dead", () => {
  const archive = "|archive-url=https://web.archive.org/web/2020/https://example.com/a";
  assert.deepEqual(only(readArticle(`Aa bb cc.${cite("a", archive)}`)).urls, ["https://example.com/a", "https://web.archive.org/web/2020/https://example.com/a"]);
  assert.deepEqual(only(readArticle(`Aa bb cc.${cite("a", archive + "|url-status=dead")}`)).urls[0], "https://web.archive.org/web/2020/https://example.com/a");
  const s = only(readArticle(`Aa bb cc.<ref>{{cite journal|title=T|doi=10.1000/x(1)|pmid=77|pmc=PMC123|arxiv=2101.00001|quote=Its ''own'' words}}</ref>`));
  assert.deepEqual([s.doi, s.pmid, s.quote], ["10.1000/x(1)", "77", "Its own words"]);
  assert.deepEqual(s.urls, ["https://pmc.ncbi.nlm.nih.gov/articles/PMC123/", "https://arxiv.org/abs/2101.00001"]);
  const bare = only(readArticle("Aa bb cc.<ref>[http://example.com/oed OED entry] {{Webarchive|url=https://web.archive.org/web/2024/x |date=5 March 2024}}. Retrieved 2012.</ref>"));
  assert.deepEqual([bare.title, ...bare.urls], ["OED entry", "http://example.com/oed", "https://web.archive.org/web/2024/x"]);
});

test("markup reads as plain words", () => {
  const r = readArticle(`'''Cs''' melts at {{convert|28.5|C|F K}}, weighs {{convert|5|to|10|kg}}, is {{lang|la|caesius}}, [[Alkali metal|an alkali]]&nbsp;[[metal]]s, {{chem|H|2|O}}, 10<sup>5</sup> m<sup>2</sup>, <sup>137</sup>Cs{{snd}}&lt;1 ({{Inflation|DE|1|1906}}) ({{IPA|x}}).${cite("a")}`);
  assert.equal(r.claims[0].text, "Cs melts at 28.5 °C, weighs 5 to 10 kg, is caesius, an alkali metals, H2O, 10⁵ m², 137Cs – <1 (…).");
  assert.equal(r.subject, "Cs");
});

test("notes aren't sources, but a note with its own ref is a claim", () => {
  const r = readArticle(`It is tall.{{efn|Some say it is short.${cite("a")}}} It is old.<ref group="note">Roughly speaking.</ref>${cite("b")}`);
  assert.deepEqual(pairs(r), [["It is tall.", "b"], ["It is old.", "b"], ["Some say it is short.", "a"]]);
});

test("a quotation joins the sentence that introduces it", () => {
  const r = readArticle(`He left. The paper said:\n{{blockquote|It was bad. It was very bad.${cite("a")}}}\nThen he slept.`);
  assert.deepEqual(pairs(r), [["He left.", "a"], ["The paper said: “It was bad. It was very bad.”", "a"]]);
  assert.equal(r.uncited, 1);
});

test("infobox fields, tables and lists", () => {
  const r = readArticle(`{{Infobox town\n| name = Ayr\n| population_total = 46,982\n| population_footnotes = ${cite("p")}\n| mayor = [[Jo Li]]${cite("m")}\n| area = 5\n}}
{| class="wikitext"
! Year !! Winner !! Score !! Ref.
|-
| rowspan="2" | 1990 || Ann || 7${cite("s")} || ${cite("t")}
|-
| style="color:red" | Bob || 8 ||
|}
He won:
* the Cup,${cite("c")}
* the Bowl.`);
  assert.deepEqual(pairs(r), [
    ["population total: 46,982", "p"],
    ["mayor: Jo Li", "m"],
    ["1990, Score: 7", "s"],
    ["Year: 1990; Winner: Ann; Score: 7", "t"],
    ["the Cup", "c"],
  ]);
  assert.equal(r.claims.at(-1)!.context, "He won: the Cup,");
});

test("nothing is read from See also, External links or comments", () => {
  assert.deepEqual(readArticle(`<!-- Aa bb cc.${cite("z")} -->\n== See also ==\n* [[X]] is nice.${cite("a")}\n=== More ===\nAa bb cc.${cite("b")}\n== External links ==\nAa bb cc.${cite("c")}`).claims, []);
});

test("every ref in the saved articles ends up on a claim", () => {
  const dir = new URL("../../wikidetect/tests/fixtures/wikitext/", import.meta.url);
  const got = (["ahmed-metani", "caesium", "otto-hahn"] as const).map(f => {
    const { claims } = readArticle(readFileSync(new URL(`${f}.wikitext`, dir), "utf8"));
    assert.ok(claims.every(c => !/[{}]|\[\[|<\/?\w|[\uE000-\uE17F]/.test(c.text + c.context)));
    return claims.filter(c => !c.id.includes("-")).flatMap(c => c.sources).length;
  });
  assert.deepEqual(got, [11, 174, 260]);
});

// ---- documents ----

test("footnotes in Markdown, with ibid and supra", () => {
  const r = readDocument(`# Harbour\n\nIt opened in 1874.[^1] It was lost,[^2] then rebuilt.[^3]\n\nNobody came.\n\n[^1]: Thorne, Ada. "The Light at Sea." Coastal Review (1990). https://example.com/light\n[^2]: Ibid., at 7.\n[^3]: Thorne, supra note 1, at 9.`);
  assert.equal(r.title, "Harbour");
  assert.deepEqual(r.claims.map(c => [c.text, c.sources[0].title, c.sources[0].pages]), [["It opened in 1874.", "The Light at Sea", undefined], ["It was lost", "The Light at Sea", "7"], ["then rebuilt.", "The Light at Sea", "9"]]);
  assert.equal(new Set(r.claims.map(c => c.sources[0].id)).size, 1);
  assert.equal(r.uncited, 1);
});

test("numbered lists, a PDF's raised numbers, and lines cut at a margin", () => {
  const r = readDocument(`Remote work grew by 40 percent between 2019 and 2021,\naccording to the survey.1 The effect was larger in\ncities.2,3 It was 3.5 million [1, 3].\n\nREFERENCES\n\n1. Lee, K. (2022). Remote work. Labour Review.\nhttps://example.com/lee\n2. Patel (2021). Cities. ISBN 978-0-19-507010-1\n3. Data from arXiv:2101.12345.`);
  assert.deepEqual(r.claims.map(c => [c.text, c.sources.map(s => s.label).join()]), [["Remote work grew by 40 percent between 2019 and 2021, according to the survey.", "1"], ["The effect was larger in cities.", "2,3"], ["It was 3.5 million.", "1,3"]]);
  assert.equal(r.claims[0].sources[0].urls[0], "https://example.com/lee");
  assert.deepEqual(r.claims[1].sources[1].urls, ["https://arxiv.org/abs/2101.12345"]);
});

test("author and year, matched to the bibliography", () => {
  const r = readDocument(`Sleep helps memory (Walker & Stickgold, 2006; Born, 2010, p. 114). Rasch and Born (2013) agreed. Few did (Nobody, 2019). Coffee sold well (May 2020).\n\nReferences\n\nBorn, J. (2010). Sleep. Nature. https://doi.org/10.1038/nrn2762\nRasch, B., & Born, J. (2013). About sleep. Reviews.\nWalker, M. P., & Stickgold, R. (2006). Sleep and plasticity. Annual Review.`);
  assert.deepEqual(pairs(r), [["Sleep helps memory.", "Sleep and plasticity", "Sleep"], ["Rasch and Born (2013) agreed.", "About sleep"], ["Few did.", "Nobody 2019"]]);
  assert.deepEqual([r.claims[0].sources[1].doi, r.claims[0].sources[1].pages, r.uncited], ["10.1038/nrn2762", "114", 1]);
});

test("links in the text", () => {
  const r = readDocument("It has [a new pier](https://example.com/pier) and 40 boats. Fish are sold ([News](https://example.com/fish)). Boats are blue (https://example.com/x_(y)). More at https://example.com/z.");
  assert.deepEqual(r.claims.map(c => [c.text, c.sources[0].urls[0]]), [["It has a new pier and 40 boats.", "https://example.com/pier"], ["Fish are sold.", "https://example.com/fish"], ["Boats are blue.", "https://example.com/x_(y)"]]);
});

test("US and Canadian cases, statutes, id. and short forms", () => {
  const r = readDocument(`Speech is protected. Smith v. Jones, 123 F.3d 456, 460 (9th Cir. 1997). Harm must be weighed. See Doe v. 2TheMart.com, Inc., 140 F. Supp. 2d 1088 (W.D. Wash. 2001) (quoting Reno v. ACLU, 521 U.S. 844 (1997)); In re Speakers, 661 F.3d 1168 (9th Cir. 2011). That is settled. Id. at 1170. In Smith v. Jones, 123 F.3d 456 (9th Cir. 1997), the court held otherwise. The burden shifts. Smith, 123 F.3d at 462. Under 42 U.S.C. § 1983, a plaintiff may sue. Judgment must be fair, Hryniak v. Mauldin, 2014 SCC 7 at para 28. Canada agrees. R. v. Oakes, [1986] 1 S.C.R. 103. Nobody objects.`);
  assert.deepEqual(pairs(r), [
    ["Speech is protected.", "Smith v. Jones"],
    ["Harm must be weighed.", "Doe v. 2TheMart.com, Inc.", "In re Speakers"],
    ["That is settled.", "In re Speakers"],
    ["In Smith v. Jones, the court held otherwise.", "Smith v. Jones"],
    ["The burden shifts.", "Smith v. Jones"],
    ["Under 42 U.S.C. § 1983, a plaintiff may sue.", "42 U.S.C. § 1983"],
    ["Judgment must be fair.", "Hryniak v. Mauldin"],
    ["Canada agrees.", "R. v. Oakes"],
  ]);
  assert.deepEqual(r.claims.map(c => c.sources[0].pages), ["460", undefined, "1170", undefined, "462", undefined, "28", undefined]);
  assert.equal(only(r).urls[0], "https://www.courtlistener.com/c/F.3d/123/456/");
  assert.equal(r.uncited, 1);
});

test("simple HTML", () => {
  const r = readDocument(`<html><head><title>Plan &amp; costs</title></head><body><h1>Plan</h1><p>It costs $4m.<sup><a href="#fn1">1</a></sup> It starts in May.</p><table><tr><th>Item</th><th>Cost</th></tr><tr><td>Roads</td><td>$2m<sup>1</sup></td></tr></table><h2>Notes</h2><ol><li id="fn1">Budget 2024, <a href="https://example.com/b">City</a> <a href="#x">↩</a></li></ol></body></html>`);
  assert.equal(r.title, "Plan & costs");
  assert.deepEqual(r.claims.map(c => [c.text, c.sources[0].urls[0]]), [["It costs $4m.", "https://example.com/b"], ["Roads, Cost: $2m", "https://example.com/b"]]);
  assert.equal(r.uncited, 1);
});

test("a power or a page number isn't a footnote", () => {
  const notes = "\n\n[^1]: https://a.com/one\n[^2]: https://a.com/two\n[^3]: https://a.com/three";
  for (const text of ["The park covers 500 km² of forest.", "Gravity there is 9.8 m s⁻² at sea level.", "The fit had an R² of 0.9 overall.", "The town grew by 10³ people.", "As p.2 of the report shows, sales rose."]) {
    assert.deepEqual(readDocument(`${text}[^1]${notes}`).claims.map(c => [c.text, c.sources.map(s => s.urls[0])]), [[text, ["https://a.com/one"]]]);
  }
  assert.deepEqual(readDocument(`It opened in 2019.³${notes}`).claims[0].sources[0].urls, ["https://a.com/three"]);
});

test("two links that differ only in capitals are two sources", () => {
  const { claims } = readDocument("The dog barked loudly (https://youtu.be/aBc). The cat slept all day (https://youtu.be/AbC).");
  assert.notEqual(claims[0].sources[0].id, claims[1].sources[0].id);
});

test("a document that's one long paragraph sends each claim with only what's near it", () => {
  const text = Array.from({ length: 3000 }, (_, i) => `Boat ${i} left the harbour at dawn.[^1]`).join(" ");
  const { claims } = readDocument(`${text}\n\n[^1]: https://a.com/one`);
  assert.equal(claims.length, 3000);
  assert.ok(claims.every(c => c.context.length < 9000 && c.context.includes(c.text)));
});
