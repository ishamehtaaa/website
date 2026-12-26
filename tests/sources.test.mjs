// The citation checker's routes on the built site, with a stand-in for Claude.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, before, test } from "node:test";
import { root, startSite } from "./server.mjs";

const BRIEF = fs.readFileSync(path.join(root, "src/wikicheck/fixtures/brief.docx"));
let site, claude, cookie, asked = 0;

before(async () => {
  claude = http.createServer((req, res) => {
    asked++;
    res.writeHead(500).end("{}");
  });
  await new Promise(resolve => claude.listen(0, "127.0.0.1", resolve));
  site = await startSite({ ANTHROPIC_API_KEY: "test", ANTHROPIC_BASE_URL: `http://127.0.0.1:${claude.address().port}` });
  const res = await site.from("198.51.100.2")("POST", "/api/session", { password: "test-password" });
  cookie = res.headers.getSetCookie()[0].split(";")[0];
});
after(async () => {
  await site?.stop();
  claude?.close();
});

const send = (to, body, headers = {}) => fetch(site.url + to, { method: "POST", body, headers: { "X-Forwarded-For": "198.51.100.2", ...headers } });
const json = { "Content-Type": "application/json" };

test("only the owner can check sources or read a file", async () => {
  assert.equal((await send("/api/wiki/sources", JSON.stringify({ text: "a", kind: "article" }), json)).status, 401);
  assert.equal((await send("/api/wiki/sources/file", BRIEF)).status, 401);
  assert.equal(asked, 0);
});

test("a Word file comes back as text, and other files are refused", async () => {
  const res = await send("/api/wiki/sources/file", BRIEF, { cookie });
  assert.equal(res.status, 200);
  assert.match((await res.json()).text, /\[\^?1\]/);
  assert.ok((await send("/api/wiki/sources/file", "just words", { cookie })).status >= 400);
});

test("a source that can't be opened is said so, without asking Claude", async () => {
  const text = "The tower fell in 1931.<ref>{{cite book |title=Towers |date=1950}}</ref> The rest is gone.";
  const res = await send("/api/wiki/sources", JSON.stringify({ text, kind: "article" }), { ...json, cookie });
  assert.equal(res.status, 200);
  const events = (await res.text()).trim().split("\n").map(l => JSON.parse(l));
  assert.deepEqual(events.map(e => e.type), ["reading", "finding", "done"]);
  assert.equal(events[1].finding.verdict, "can't open");
  assert.equal(asked, 0);
});
