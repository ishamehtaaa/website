import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAll, checkClaim } from "./check.ts";
import { findQuote, passages } from "./passages.ts";
import { NoAnswer, type Ask, type Claim, type Opened, type Source } from "./types.ts";

const source = (id = "1"): Source => ({ id, label: id, urls: ["https://example.com/" + id], raw: "" });
const claim = (text: string, sources = [source()]): Claim => ({ id: text, text, context: text, sources });
const page = (text: string, more = {}): Opened => ({ ok: true, url: "https://example.com/1", text, ...more });
const says = (...answers: object[]): Ask & { asked: string[] } => {
  const asked: string[] = [];
  const ask = async (_: string, user: string) => (asked.push(user), { quote: "", problem: "", reason: "why", unseen: "", source: 1, ...answers[Math.min(asked.length, answers.length) - 1] });
  return Object.assign(ask, { asked });
};

test("a quote is found through line breaks, quotes and hyphens, and returned as the source has it", () => {
  assert.equal(findQuote("It was “lost\n in the gale” of 1931. Then", 'It was "lost in the gale" of 1931'), "It was “lost in the gale” of 1931.");
  assert.equal(findQuote("It was lost in the gale of 1931.", "It was lost in the storm of 1931"), undefined);
  assert.equal(findQuote("The tower fell in 1931. Much later it was rebuilt.", "The tower fell … it was rebuilt"), "The tower fell … it was rebuilt.");
});

test("a long source keeps the part that matters", () => {
  const filler = Array.from({ length: 400 }, (_, i) => `Paragraph ${i} is about the harbour and its many boats, which come and go.`);
  filler[277] = "The keeper, Ada Thorne, retired in 1931.";
  const { text, cut } = passages(filler.join("\n"), "Ada Thorne retired in 1931.", "", 6000);
  assert.ok(cut && text.length < 7000 && text.includes("Ada Thorne, retired in 1931"));
});

test("supported with a real quote takes one question", async () => {
  const ask = says({ verdict: "supported", quote: "opened in 1874" });
  const f = await checkClaim("x", claim("It opened in 1874."), { open: async () => page("The light opened in 1874."), ask });
  assert.equal(f.verdict, "supported");
  assert.equal(ask.asked.length, 1);
});

test("supported by words that aren't there is looked at again", async () => {
  const ask = says({ verdict: "supported", quote: "it surely opened in 1874" }, { verdict: "not supported", problem: "1874" });
  const f = await checkClaim("x", claim("It opened in 1874."), { open: async () => page("Nothing about that."), ask });
  assert.equal(f.verdict, "not supported");
});

test("a doubt needs both looks, and the kinder one wins", async () => {
  const open = async () => page("The light opened in 1874.");
  assert.equal((await checkClaim("x", claim("c"), { open, ask: says({ verdict: "contradicted" }, { verdict: "supported", quote: "opened in 1874" }) })).verdict, "supported");
  assert.equal((await checkClaim("x", claim("c"), { open, ask: says({ verdict: "partly" }, { verdict: "not supported" }) })).verdict, "partly");
});

test("a source that didn't open, or only partly, never makes a claim look false", async () => {
  const no = says({ verdict: "not supported" });
  const paywall: Opened = { ok: false, why: "paywall" };
  assert.equal((await checkClaim("x", claim("c"), { open: async () => paywall, ask: no })).verdict, "can't open");
  assert.equal(no.asked.length, 0);
  assert.equal((await checkClaim("x", claim("c"), { open: async () => page("abstract", { partial: true }), ask: no })).verdict, "can't open");
  const figure = says({ verdict: "not supported", unseen: "Figure 4" });
  assert.equal((await checkClaim("x", claim("c"), { open: async () => page("Sizes are in Figure 4."), ask: figure })).verdict, "can't open");
  const two = claim("c", [source("1"), source("2")]);
  assert.equal((await checkClaim("x", two, { open: async s => (s.id === "1" ? page("something else") : paywall), ask: no })).verdict, "can't open");
});

test("a sentence that only borrows the next one's citation is called uncited, unless the source disagrees", async () => {
  const open = async () => page("The tower was lost in 1931.");
  const borrowed: Claim = { ...claim("c"), inherited: true };
  assert.equal((await checkClaim("x", borrowed, { open, ask: says({ verdict: "not supported" }) })).verdict, "no citation");
  assert.equal((await checkClaim("x", borrowed, { open, ask: says({ verdict: "contradicted", quote: "lost in 1931" }) })).verdict, "contradicted");
});

test("contradicted needs the source's words", async () => {
  const open = async () => page("The tower was lost in 1931.");
  assert.equal((await checkClaim("x", claim("c"), { open, ask: says({ verdict: "contradicted", quote: "The tower was lost in 1931" }) })).verdict, "contradicted");
  assert.equal((await checkClaim("x", claim("c"), { open, ask: says({ verdict: "contradicted", quote: "lost in 1944, records show" }) })).verdict, "not supported");
});

test("one question without an answer doesn't stop the rest, and nothing is called backed without the words", async () => {
  const open = async () => page("The light opened in 1874.");
  assert.equal((await checkClaim("x", claim("c"), { open, ask: async () => { throw new NoAnswer("refusal"); } })).verdict, "can't open");
  assert.equal((await checkClaim("x", claim("c"), { open, ask: says({ verdict: "supported", quote: "never written there" }) })).verdict, "can't open");
  assert.equal((await checkClaim("x", claim("c"), { open: async () => page("The light opened in 1874.", { partial: true }), ask: says({ verdict: "contradicted", quote: "opened in 1874" }) })).verdict, "can't open");
});

test("every claim comes back once, a shared source is opened once, and a failure stops it", async () => {
  let opens = 0;
  const open = async () => (opens++, page("The light opened in 1874."));
  const claims = Array.from({ length: 20 }, (_, i) => claim("c" + i));
  const seen: string[] = [];
  for await (const f of checkAll({ claims, uncited: 0 }, { open, ask: says({ verdict: "supported", quote: "opened in 1874" }) })) seen.push(f.claim.id);
  assert.deepEqual(seen.sort(), claims.map(c => c.id).sort());
  assert.equal(opens, 1);
  await assert.rejects(async () => {
    for await (const _ of checkAll({ claims, uncited: 0 }, { open, ask: async () => { throw new Error("no"); } }));
  }, /no/);
});

test("no part of a source goes missing when it has no spaces to split at", () => {
  const long = `東京の人口は千四百万人。${"これは日本語の文章です。".repeat(400)}`;
  assert.ok(passages(long, "東京の人口", "", 2000).text.includes("千四百万人"));
  // in another language nothing matches, so the budget is spent reading from the top
  assert.ok(passages(`${"Der Hafen liegt still. ".repeat(60)}\n`.repeat(20), "The boat sank", "", 6000).text.length > 5000);
  const started = Date.now();
  passages("a".repeat(3_000_000), "The boat sank", "", 6000);
  assert.ok(Date.now() - started < 2000);
});
