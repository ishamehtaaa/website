// What strangers can and can't do to the site. `npm test` after a build.
import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, test } from "node:test";
import { PASSWORD, startSite } from "./server.mjs";

const ITEMS = "/api/boards/main/items";
const TRASH = "/api/boards/main/trash";

// a real 1x1 png, and a "photo" of about `size` bytes
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const photo = size => `data:image/png;base64,${"A".repeat(size)}`;

const count = (list, status) => list.filter(r => r.status === status).length;
async function repeat(n, fn) {
  const all = [];
  for (let i = 0; i < n; i++) all.push(await fn(i));
  return all;
}

describe("scrapbook", () => {
  let site, me;
  before(async () => {
    site = await startSite();
    me = await site.owner();
  });
  after(() => site?.stop());

  const add = async (who, body) => {
    const res = await who("POST", ITEMS, body);
    assert.equal(res.status, 201);
    return res.json;
  };
  const board = async () => (await site.from("192.0.2.250")("GET", "/scrapbook")).bytes.toString();

  test("a visitor can add, move, resize and remove", async () => {
    const visitor = site.from("192.0.2.1");
    const note = await add(visitor, { type: "note", content: "hello-note", x: 10, y: 20 });
    await add(visitor, { type: "link", content: "https://example.com/hello-link", caption: "a link" });
    const pic = await add(visitor, { type: "image", content: PIXEL, caption: "a photo" });
    assert.equal((await visitor("GET", pic.content)).headers.get("content-type"), "image/png");

    assert.equal((await visitor("PATCH", `/api/items/${note.id}`, { x: 300, y: 400, scale: 2, z: 9 })).status, 200);
    assert.equal((await visitor("PATCH", `/api/items/${note.id}`, { mx: 5, my: 6, mscale: 1.5 })).status, 200);
    const [row] = site.rows("select x, y, scale, z, mx, my, mscale from scrapbook where id = ?", note.id);
    assert.deepEqual(row, { x: 300, y: 400, scale: 2, z: 9, mx: 5, my: 6, mscale: 1.5 });
    assert.match(await board(), /hello-note/);

    assert.equal((await visitor("DELETE", `/api/items/${note.id}`)).status, 200);
    assert.doesNotMatch(await board(), /hello-note/);
    assert.match(await board(), /hello-link/);
    // gone as far as anyone can tell
    assert.equal((await visitor("DELETE", `/api/items/${note.id}`)).status, 404);
    assert.equal((await visitor("PATCH", `/api/items/${note.id}`, { x: 1 })).status, 404);
  });

  test("a busy afternoon of moving things isn't cut off", async () => {
    const visitor = site.from("192.0.2.2");
    const note = await add(visitor, { type: "note", content: "wanderer" });
    const moves = await repeat(150, i => visitor("PATCH", `/api/items/${note.id}`, { x: i }));
    assert.equal(count(moves, 200), 150);
  });

  test("a visitor can't move things without end", async () => {
    const visitor = site.from("192.0.2.3");
    const note = await add(me, { type: "note", content: "shaken" });
    const moves = await repeat(400, i => visitor("PATCH", `/api/items/${note.id}`, { x: i }));
    assert.ok(count(moves, 429) > 0, "400 moves in a row all went through");
  });

  test("a visitor can't clear the board, and I can put back what they took", async () => {
    const notes = await repeat(30, i => add(me, { type: "note", content: `keepsake-${i}-` }));
    const vandal = site.from("192.0.2.4");
    const tries = await Promise.all(notes.map(n => vandal("DELETE", `/api/items/${n.id}`)));
    const taken = count(tries, 200);
    assert.ok(taken < 30, `a visitor deleted ${taken} of 30 items at once`);
    assert.equal(count(tries, 429), 30 - taken);

    const trash = await me("GET", TRASH);
    assert.equal(trash.status, 200);
    assert.equal(trash.json.filter(it => it.content.startsWith("keepsake-")).length, taken);

    // one, then the rest
    const one = trash.json.find(it => it.content.startsWith("keepsake-"));
    assert.equal((await me("POST", TRASH, { id: one.id })).json.length, 1);
    assert.equal((await me("POST", TRASH, {})).status, 200);
    const page = await board();
    for (const n of notes) assert.ok(page.includes(n.content), `${n.content} is back`);
    assert.deepEqual((await me("GET", TRASH)).json, []);
  });

  test("I'm not limited", async () => {
    const notes = await repeat(60, i => add(me, { type: "note", content: `mine-${i}` }));
    const gone = await repeat(60, i => me("DELETE", `/api/items/${notes[i].id}`));
    assert.equal(count(gone, 200), 60);
  });

  test("a photo comes back whole, and only I can see it in the trash", async () => {
    const visitor = site.from("192.0.2.5");
    const pic = await add(me, { type: "image", content: PIXEL, caption: "precious", x: 77, y: 88 });
    const original = (await visitor("GET", pic.content)).bytes;
    assert.equal((await visitor("DELETE", `/api/items/${pic.id}`)).status, 200);
    assert.equal((await visitor("GET", pic.content)).status, 404);
    const mine = await me("GET", pic.content);
    assert.equal(mine.status, 200);
    assert.match(mine.headers.get("cache-control"), /private/);

    assert.equal((await visitor("GET", TRASH)).status, 401);
    assert.equal((await visitor("POST", TRASH, {})).status, 401);
    assert.equal((await visitor("DELETE", TRASH)).status, 401);

    const { json } = await me("POST", TRASH, { id: pic.id });
    assert.deepEqual(json, [pic]);
    assert.deepEqual((await visitor("GET", pic.content)).bytes, original);
  });

  test("emptying the trash is for good, and leaves the board alone", async () => {
    const [kept, tossed] = [await add(me, { type: "note", content: "stays" }), await add(me, { type: "note", content: "goes" })];
    await me("DELETE", `/api/items/${tossed.id}`);
    assert.equal((await me("DELETE", TRASH)).status, 200);
    assert.equal(site.rows("select id from scrapbook where id = ?", tossed.id).length, 0);
    assert.equal(site.rows("select id from scrapbook where id = ?", kept.id).length, 1);
    assert.deepEqual((await me("GET", TRASH)).json, []);
  });
});

describe("how much visitors can store", () => {
  let site, me;
  before(async () => {
    site = await startSite({ SCRAPBOOK_MAX_MB: "3" });
    me = await site.owner();
  });
  after(() => site?.stop());

  test("the scrapbook fills up for visitors, not for me", async () => {
    const adds = await repeat(6, i => site.from(`192.0.2.${10 + i}`)("POST", ITEMS, { type: "image", content: photo(1_000_000) }));
    assert.deepEqual(adds.map(r => r.status), [201, 201, 507, 507, 507, 507]);
    assert.match(adds[2].json.error, /full/);
    // something small still fits
    assert.equal((await site.from("192.0.2.30")("POST", ITEMS, { type: "note", content: "tiny" })).status, 201);
    assert.equal((await me("POST", ITEMS, { type: "image", content: photo(1_000_000) })).status, 201);

    // the trash takes up room too, or adding and removing would never end
    const visitor = site.from("192.0.2.31");
    for (const r of adds.slice(0, 2)) assert.equal((await visitor("DELETE", `/api/items/${r.json.id}`)).status, 200);
    assert.equal((await visitor("POST", ITEMS, { type: "image", content: photo(1_000_000) })).status, 507);
    await me("DELETE", TRASH);
    assert.equal((await visitor("POST", ITEMS, { type: "image", content: photo(1_000_000) })).status, 201);
  });
});

describe("big requests", () => {
  let site;
  before(async () => void (site = await startSite()));
  after(() => site?.stop());

  // Sends chunks with no Content-Length and never finishes the request.
  // Resolves to the status if the server answers anyway.
  const chunked = (to, megabytes) =>
    new Promise((resolve, reject) => {
      const req = http.request(site.url + to, { method: "POST", headers: { "X-Forwarded-For": "192.0.2.50", "Content-Type": "application/json" } });
      const timer = setTimeout(() => {
        req.destroy();
        resolve("still reading");
      }, 5000);
      req.on("response", res => {
        clearTimeout(timer);
        res.resume();
        req.destroy();
        resolve(res.statusCode);
      });
      req.on("error", err => (err.code === "ECONNRESET" || err.code === "EPIPE" ? undefined : reject(err)));
      const chunk = Buffer.alloc(1_000_000, "a");
      for (let i = 0; i < megabytes; i++) req.write(chunk);
    });

  test("one that's too big is refused as soon as it is, not once it's all here", async () => {
    assert.equal(await chunked(ITEMS, 12), 413);
    assert.equal(await chunked("/api/session", 1), 413);
  });

  test("one of a normal size still arrives whole, characters split across chunks included", async () => {
    const content = "🌊é漢".repeat(200);
    const body = Buffer.from(JSON.stringify({ type: "note", content }));
    const status = await new Promise((resolve, reject) => {
      const req = http.request(site.url + ITEMS, { method: "POST", headers: { "X-Forwarded-For": "192.0.2.51" } }, res => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on("error", reject);
      for (let i = 0; i < body.length; i += 7) req.write(body.subarray(i, i + 7));
      req.end();
    });
    assert.equal(status, 201);
    assert.equal(site.rows("select content from scrapbook order by id desc limit 1")[0].content, content);
  });
});

describe("log-in", () => {
  let site;
  before(async () => void (site = await startSite()));
  after(() => site?.stop());

  const guess = ip => site.from(ip)("POST", "/api/session", { password: "wrong" });

  test("one IPv6 network gets 10 tries, whatever the end of its address", async () => {
    const tries = await repeat(12, i => guess(`2001:db8:1:2::${(i + 1).toString(16)}`));
    assert.deepEqual([count(tries, 401), count(tries, 429)], [10, 2]);
    assert.equal((await guess("2001:0db8:0001:0002:ffff:ffff:ffff:ffff")).status, 429);
    // next door isn't blocked, and neither is an IPv4 address
    assert.equal((await guess("2001:db8:1:3::1")).status, 401);
    assert.equal((await guess("203.0.113.1")).status, 401);
  });

  test("IPv4 addresses count one by one, written as IPv6 or not", async () => {
    await repeat(5, () => guess("203.0.113.7"));
    await repeat(5, () => guess("::ffff:203.0.113.7"));
    assert.equal((await guess("203.0.113.7")).status, 429);
    assert.equal((await guess("::ffff:203.0.113.8")).status, 401);
  });

  // last: it uses up everyone's tries
  test("guessing from everywhere at once runs out too", async () => {
    const me = site.from("203.0.113.99");
    assert.equal((await me("POST", "/api/session", { password: PASSWORD })).status, 200);
    const tries = await repeat(100, i => guess(`2001:db8:${(i + 16).toString(16)}::1`));
    assert.ok(count(tries, 429) > 0, "100 networks guessed once each and none was stopped");
  });
});
