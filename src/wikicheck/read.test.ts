import assert from "node:assert/strict";
import { test } from "node:test";
import { readApart } from "./read.ts";

test("an article and a document are read in a thread of their own", async () => {
  assert.equal((await readApart("article", "It fell in 1931.<ref>https://a.com/x</ref>")).claims[0].text, "It fell in 1931.");
  assert.equal((await readApart("document", "It fell in 1931 (https://a.com/x).")).claims[0].sources[0].urls[0], "https://a.com/x");
});

test("text made to take hours is stopped, and the server carries on meanwhile", async () => {
  let ticks = 0;
  const clock = setInterval(() => ticks++, 20);
  await assert.rejects(readApart("document", `Hi${",".repeat(900_000)}x[1]\n\n[1]: https://a.com/x`, 800), /too long/);
  clearInterval(clock);
  assert.ok(ticks > 10, `${ticks} ticks`);
});

test("a reader who leaves ends the thread", async () => {
  const gone = new AbortController();
  setTimeout(() => gone.abort(), 200);
  await assert.rejects(readApart("document", `Hi${",".repeat(900_000)}x[1]\n\n[1]: https://a.com/x`, 20_000, gone.signal), /waiting/);
});
