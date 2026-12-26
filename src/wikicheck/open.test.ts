import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import http from "node:http";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { decode, readHtml, textOf } from "./html.ts";
import { checkUrl, type Fetch, fetchUrl, type Got, isPublic, type NetOptions } from "./net.ts";
import { cached, openSource, paperIds } from "./open.ts";
import type { Opened, Source } from "./types.ts";

// Every kind of page a citation can lead to, on a server of our own.

const P = [
  "The harbour bridge opened on 14 March 1932 after eight years of construction, and the mayor cut the ribbon in front of a crowd of 40,000 people.",
  "It carried 11,000 vehicles on its first day, according to the council's own count, which was twice what the engineers had planned for when they drew it.",
  "The steel came from two mills in the north and was shipped down the coast in barges, a journey of nine days that cost the lives of three sailors.",
  "Tolls were collected until 1971, when the last of the debt was paid and the booths were taken down and sold to a collector for £250 each.",
];
const ARTICLE = [...P, ...P.map(p => p.replace("The ", "Later, the ")), ...P.map(p => `Historians agree. ${p}`)].map(p => `<p>${p}</p>`).join("\n");
const NAV = `<nav><ul><li><a href="/">Home</a></li><li><a href="/news">News</a></li><li><a href="/sport">Sport</a></li></ul></nav>`;
const html = (title: string, body: string, head = "") => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${head}</head><body>${NAV}${body}<footer><a href="/about">About us</a> © Example</footer></body></html>`;

// one-page PDFs, small enough to build here
function pdf(lines: string[]): Buffer {
  const stream = lines.length ? `BT /F1 9 Tf 14 TL 30 260 Td ${lines.map(l => `(${l}) Tj T*`).join(" ")} ET` : "20 20 300 200 re f";
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>", `<</Length ${stream.length}>>stream\n${stream}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => {
    const from = out.length;
    out += `${i + 1} 0 obj${o}endobj\n`;
    return from;
  });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${at.map(n => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}

type Reply = { status?: number; headers?: Record<string, string>; body?: string | Buffer };
const go = (to: string, status = 302): Reply => ({ status, headers: { location: to } });
const PAGES: Record<string, Reply> = {
  "/2019/bridge": { body: html("Harbour bridge opens", `<h1>Harbour bridge opens</h1>${ARTICLE}<noscript>Please enable JavaScript to use comments</noscript><script>var a = "<p>not text</p>"</script>`) },
  "/": { body: html("Example News", `<h1>Example News</h1>${ARTICLE}`) },
  "/paywall": { body: html("Harbour bridge opens", `<h1>Harbour bridge opens</h1><p>${P[0]}</p><div>Subscribe to continue reading</div><p>Already a subscriber? <a href="/login">Log in</a></p>`) },
  "/preview": { body: html("Harbour bridge opens", `<h1>Harbour bridge opens</h1>${ARTICLE}<div>This article is for subscribers only.</div>`) },
  "/ldpaywall": { body: html("Harbour bridge opens", ARTICLE, `<script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree":"False","headline":"x"}</script>`) },
  "/ldbody": { body: html("Harbour bridge opens", `<div id="root"></div>`, `<script type="application/ld+json">{"@graph":[{"@type":"NewsArticle","articleBody":${JSON.stringify(P.join(" ") + P.join(" "))}}]}</script>`) },
  "/soft404": { body: html("Page not found | Example News", `<h1>Sorry</h1><p>The page you were looking for has moved or been deleted. Try the search box or one of today's most read stories below.</p>${P.map(p => `<p>${p}</p>`).join("")}`) },
  "/soft404b": { body: html("Example News", `<h1>Example</h1><p>Sorry, we could not find the page you asked for. Please check the address.</p>`) },
  "/soft404es": { body: html("Página no encontrada", `<p>Lo sentimos.</p>`) },
  "/about404": { body: html("HTTP 404", `<h1>HTTP 404</h1>${ARTICLE}${ARTICLE}${ARTICLE}`) },
  "/peugeot": { body: html("Peugeot 404 review", `<h1>Peugeot 404 review</h1>${ARTICLE}`) },
  "/spa": { body: `<!doctype html><title>News app</title><body><div id="root"></div><script src="/app.js"></script>` },
  "/js": { body: html("News", `<p>You need to enable JavaScript to run this app.</p>`) },
  "/robot": { body: html("Just a moment...", `<p>Checking your browser before accessing example.com.</p>`) },
  "/cookies": { body: html("Example News", `<h1>We value your privacy</h1><p>We and our partners store and access information on a device, such as cookies, and process personal data for ads and content.</p><p>With your consent we and our 842 partners may use precise location data. You can change your choices at any time.</p><button>Accept all</button>`) },
  "/banner": { body: html("Harbour bridge opens", `<div id="onetrust-banner"><p>We use cookies to make the site work and, with your consent, to measure how it is used and to show you ads that match what you read.</p></div><h1>Harbour bridge opens</h1>${ARTICLE}`) },
  "/loginpage": { body: html("Sign in", `<form><input type="password"></form><p>Use your library card to sign in.</p>`) },
  "/parked": { body: html("example.com", `<p>This domain is for sale. Make an offer today.</p>`) },
  "/tohome": go("/"),
  "/tologin": go("/login?next=/tologin"),
  "/login?next=/tologin": { body: html("Welcome", ARTICLE) },
  "/news/bridge-opens": go("/news/"),
  "/news/": { body: html("News", `<h1>News</h1>${ARTICLE}`) },
  "/moved": go("/2019/bridge", 301),
  "/toprivate": go("http://10.0.0.1/admin"),
  "/tometadata": go("http://169.254.169.254/latest/meta-data/"),
  "/tolocal": go("http://localhost/"),
  "/toport": go("http://93.184.216.34:6379/"),
  "/tofile": go("file:///etc/passwd"),
  "/loop": go("/loop"),
  "/refresh": { body: `<html><head><meta http-equiv="refresh" content="0; url='/2019/bridge'"></head><body>Moved</body></html>` },
  "/refreshloop": { body: `<meta http-equiv="refresh" content="0;url=/refreshloop?a"><p>one` },
  "/refreshloop?a": { body: `<meta http-equiv="refresh" content="0;url=/refreshloop"><p>two` },
  "/refreshprivate": { body: `<meta http-equiv="refresh" content="0;url=http://192.168.1.1/">` },
  "/bomb": { headers: { "content-encoding": "gzip", "content-type": "text/html" }, body: gzipSync(Buffer.alloc(60_000_000, 97)) },
  "/br": { headers: { "content-encoding": "br", "content-type": "text/html" }, body: brotliCompressSync(html("Harbour bridge opens", ARTICLE)) },
  "/cut": { headers: { "content-encoding": "gzip", "content-type": "text/html" }, body: gzipSync(html("Harbour bridge opens", ARTICLE)).subarray(0, 200) },
  "/declared": { headers: { "content-length": "99000000", "content-type": "text/html" } },
  "/1252": { headers: { "content-type": "text/html" }, body: Buffer.from(html("Caf\xe9", ARTICLE + "<p>The caf\xe9 \x93Le Pont\x94 cost \xa3250</p>").replace(`<meta charset="utf-8">`, ""), "latin1") },
  "/wrongcharset": { headers: { "content-type": "text/html; charset=iso-8859-1" }, body: html("Café", ARTICLE + "<p>Zoë’s café</p>") },
  "/pdf": { headers: { "content-type": "application/octet-stream" }, body: pdf(["The harbour bridge opened on 14 March 1932 after eight years of construc-", "tion work by the city engineers and their many contractors in the bay.", "It carried 11,000 vehicles on its first day, the council reported."]) },
  "/scan": { headers: { "content-type": "application/pdf" }, body: pdf([]) },
  "/broken.pdf": { headers: { "content-type": "application/pdf" }, body: "%PDF-1.4\nnothing here" },
  "/report.pdf": { body: html("Reports", ARTICLE) },
  "/tables": { body: html("Bridge traffic", `<h1>Bridge traffic</h1><table><caption>Vehicles by year</caption><tr><th>Year</th><th>Cars</th><th>Lorries</th></tr>${Array.from({ length: 80 }, (_, i) => `<tr><td>${1932 + i}</td><td>${(11000 + i * 137).toLocaleString("en")}</td><td><p>${900 + i}</p></td></tr>`).join("")}</table>`) },
  "/image": { headers: { "content-type": "image/png" }, body: Buffer.from([137, 80, 78, 71, 0, 0, 0, 0]) },
  "/empty": { body: "" },
  "/text": { headers: { "content-type": "text/plain" }, body: P.join("\n") + P.join("\n") },
  "/403": { status: 403 },
  "/404": { status: 404, body: html("x", ARTICLE) },
  "/busylong": { status: 429, headers: { "retry-after": "3600" } },
};

let server: http.Server;
let base = "";
let allow = "";
const seen: { url: string; headers: http.IncomingHttpHeaders }[] = [];
let open = 0;
let most = 0;
let busy = 0;

before(async () => {
  server = http.createServer((req, res) => {
    seen.push({ url: req.url!, headers: req.headers });
    most = Math.max(most, ++open);
    res.on("close", () => open--);
    if (req.url === "/drip") {
      res.writeHead(200, { "content-type": "text/html" });
      const timer = setInterval(() => res.write("<p>drip"), 20);
      return void res.on("close", () => clearInterval(timer));
    }
    if (req.url === "/busy" && !busy++) return void res.writeHead(429, { "retry-after": "1" }).end();
    const page = PAGES[req.url === "/busy" ? "/2019/bridge" : req.url!] ?? { status: 404 };
    setTimeout(() => {
      res.writeHead(page.status ?? 200, { "content-type": "text/html; charset=utf-8", ...page.headers });
      if (req.url === "/declared") res.flushHeaders();
      else res.end(page.body);
    }, 2);
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  allow = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  base = `http://${allow}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const got = (url: string, body: string | Buffer, type = "text/html", status = 200): Got => ({ url, body: Buffer.from(body), type, status, hops: 0 });
const nothing = (url: string) => got(url, "", "", 404);
// the test server for its own addresses, and no internet for the rest
const local = (o: NetOptions = {}): Fetch => async (url, hops) => (url.startsWith(base) ? fetchUrl(url, hops, { allow, pause: 0, ...o }) : /^https:\/\/web\.archive\.org/.test(url) ? nothing(url) : fetchUrl(url, hops, { allow, pause: 0, ...o }));
const source = (over: Partial<Source>): Source => ({ id: "s1", label: "1", urls: [], raw: "", ...over });
const at = (path: string, o?: NetOptions, over: Partial<Source> = {}) => openSource(source({ urls: [base + path], ...over }), { fetch: local(o) });
const no = (why: string) => ({ ok: false, why });
function ok(opened: Opened) {
  assert.ok(opened.ok, JSON.stringify(opened));
  return opened;
}

test("an article comes back whole, without the menus", async () => {
  const page = ok(await at("/2019/bridge"));
  assert.equal(page.partial, undefined);
  assert.equal(page.title, "Harbour bridge opens");
  for (const p of P) assert.ok(page.text.includes(p));
  assert.doesNotMatch(page.text, /Sport|not text|enable JavaScript/);
  assert.equal(ok(await at("/moved")).url, `${base}/2019/bridge`);
  assert.equal(ok(await at("/refresh")).url, `${base}/2019/bridge`);
  assert.equal(ok(await at("/br")).partial, undefined);
  assert.equal(ok(await at("/text")).partial, undefined);
});

test("a page that didn't really open is never the source", async () => {
  for (const [path, why] of [
    ["/paywall", "paywall"], ["/soft404", "gone"], ["/soft404b", "gone"], ["/soft404es", "gone"], ["/spa", "blocked"], ["/js", "blocked"], ["/robot", "blocked"],
    ["/cookies", "blocked"], ["/loginpage", "paywall"], ["/parked", "gone"], ["/tohome", "gone"], ["/tologin", "paywall"], ["/image", "unreadable"], ["/empty", "unreadable"],
    ["/403", "blocked"], ["/404", "gone"],
  ]) assert.deepEqual(await at(path), no(why), path);
});

test("a page cut short, or that may be another page, is partial", async () => {
  for (const path of ["/preview", "/ldpaywall", "/news/bridge-opens", "/report.pdf"]) assert.equal(ok(await at(path)).partial, true, path);
  assert.equal(ok(await at("/2019/bridge", {}, { title: "Parliament votes against fisheries quota reform" })).partial, true);
  assert.equal(ok(await at("/2019/bridge", {}, { title: "Harbour Bridge opens to crowds" })).partial, undefined);
});

test("a warning on a page that did open is ignored", async () => {
  for (const path of ["/about404", "/peugeot", "/banner"]) assert.equal(ok(await at(path)).partial, undefined, path);
  assert.doesNotMatch(ok(await at("/banner")).text, /cookies/);
});

test("the article a script would have drawn is read from the page's own data", async () => {
  const page = ok(await at("/ldbody"));
  assert.ok(page.text.includes(P[1]));
});

test("private addresses are refused, first and after every redirect", async () => {
  for (const path of ["/toprivate", "/tometadata", "/tolocal", "/toport", "/refreshprivate"]) assert.deepEqual(await at(path), no("blocked"), path);
  assert.equal((await at("/tofile")).ok, false);
  for (const url of [
    "http://127.0.0.1/", "http://localhost/", "http://2130706433/", "http://0x7f.1/", "http://0/", "http://10.1.2.3/", "http://172.20.0.1/", "http://192.168.0.1/", "http://100.64.0.1/", "http://169.254.169.254/",
    "http://224.0.0.1/", "http://255.255.255.255/", "http://[::1]/", "http://[::]/", "http://[::ffff:127.0.0.1]/", "http://[::ffff:8.8.8.8]/", "http://[fe80::1]/", "http://[fd00::1]/", "http://[ff02::1]/", "http://[64:ff9b::a00:1]/",
    "http://[2002:a00:1::]/", "http://metadata.google.internal/", "http://db/", "http://printer.local/", "http://127.0.0.1./", "https://example.com:8443/", "http://example.com:22/", "ftp://example.com/", "javascript:alert(1)", "nonsense",
  ]) assert.throws(() => checkUrl(url), Error, url);
  assert.equal(checkUrl("https://user:secret@example.com/a#b").href, "https://example.com/a");
  assert.ok(isPublic("93.184.216.34") && isPublic("2606:4700::1111"));
  // the exception is one exact host and port
  assert.throws(() => checkUrl("http://127.0.0.1:1/", allow));
  await assert.rejects(fetchUrl(`${base}/`), /port|private/);
});

test("a name is checked at the moment of connecting, and only connects to what was checked", async () => {
  // these need the direct route, which a proxy would replace
  const saved = [process.env.HTTPS_PROXY, process.env.https_proxy];
  delete process.env.HTTPS_PROXY;
  delete process.env.https_proxy;
  try {
    const asked: string[] = [];
    const resolve = (addresses: string[]) => async (host: string) => (asked.push(host), addresses.map(address => ({ address, family: address.includes(":") ? 6 : 4 })));
    const before = seen.length;
    for (const list of [["127.0.0.1"], ["93.184.216.34", "10.0.0.1"], ["::ffff:127.0.0.1"], []]) await assert.rejects(fetchUrl("http://rebind.example.com/", 0, { resolve: resolve(list), pause: 0 }), /private address/);
    assert.deepEqual(asked, Array(4).fill("rebind.example.com")); // once each: nothing looks it up again
    assert.equal(seen.length, before);
  } finally {
    if (saved[0]) process.env.HTTPS_PROXY = saved[0];
    if (saved[1]) process.env.https_proxy = saved[1];
  }
});

test("nothing can keep it reading, or send it round for ever", async () => {
  const started = Date.now();
  assert.deepEqual(await at("/bomb"), no("too big"));
  assert.deepEqual(await at("/declared"), no("too big"));
  assert.deepEqual(await at("/drip", { timeout: 300 }), no("blocked"));
  assert.deepEqual(await at("/loop"), no("blocked"));
  assert.deepEqual(await at("/refreshloop"), no("blocked"));
  assert.deepEqual(await at("/cut"), no("blocked"));
  assert.ok(Date.now() - started < 5000);
  assert.equal(seen.filter(s => s.url === "/loop").length, 5); // the page and four redirects
});

test("a server or a proxy that slams the door doesn't take the site down", async () => {
  const slam = async (reply: string, ask: (host: string) => Promise<unknown>) => {
    const rude = createServer(s => {
      s.on("error", () => {});
      s.once("data", () => s.write(`HTTP/1.1 ${reply}\r\nContent-Length: 0\r\n\r\n`, () => setTimeout(() => s.resetAndDestroy(), 1)));
    });
    await new Promise<void>(r => rude.listen(0, "127.0.0.1", r));
    for (let i = 0; i < 10; i++) await ask(`127.0.0.1:${(rude.address() as AddressInfo).port}`).catch(() => {});
    await new Promise(r => setTimeout(r, 50)); // an unhandled error now would fail this test
    rude.close();
  };
  for (const reply of ["200 OK", "302 Found\r\nLocation: http://10.0.0.1/", "405 No"]) await slam(reply, allow => fetchUrl(`http://${allow}/`, 0, { allow, pause: 0 }));
  const saved = process.env.HTTPS_PROXY;
  try {
    await slam("403 Forbidden", host => ((process.env.HTTPS_PROXY = `http://${host}`), fetchUrl("https://example.com/", 0, { pause: 0 })));
  } finally {
    if (saved) process.env.HTTPS_PROXY = saved;
    else delete process.env.HTTPS_PROXY;
  }
});

test("markup made to be slow isn't", () => {
  const started = Date.now();
  for (const trap of ["<!--", "<svg>", "<a \"", "<nav>", "<nav><p>" + "word ".repeat(40), "<", "&", "<td>", "<script", "<title>", "<sup>", "<p x='"]) readHtml(trap.repeat(200_000));
  assert.ok(Date.now() - started < 15_000, `${Date.now() - started} ms`);
});

test("old and mislabelled charsets", async () => {
  assert.ok(ok(await at("/1252")).text.includes("The café “Le Pont” cost £250"));
  assert.ok(ok(await at("/wrongcharset")).text.includes("Zoë’s café"));
  assert.equal(decode(Buffer.from([0x93, 0xfa, 0x96, 0x7b]), "text/html; charset=Shift_JIS"), "日本");
});

test("PDFs", async () => {
  const page = ok(await at("/pdf"));
  assert.ok(page.text.includes("eight years of construction work by the city engineers"), page.text);
  assert.deepEqual(await at("/scan"), no("unreadable"));
  assert.deepEqual(await at("/broken.pdf"), no("unreadable"));
});

test("tables keep their rows and cells", async () => {
  const page = ok(await at("/tables"));
  assert.equal(page.partial, undefined);
  assert.match(page.text, /Vehicles by year\nYear \| Cars \| Lorries\n1932 \| 11,000 \| 900\n/);
});

test("small things a quote depends on", () => {
  const text = (s: string) => textOf(readHtml(s));
  assert.equal(text("<p>10<sup>6</sup> cells<sup><a href=#1>[1]</a></sup> on the 1<sup>st</sup> try, p < 0.05 &amp; caf&eacute;&#146;s"), "10^6 cells [1] on the 1st try, p < 0.05 & café’s");
  assert.equal(text("<ul><li>One<li>Two</ul>"), "- One\n- Two");
  assert.equal(text("<nav><p>Unclosed menu<p>Then the article"), "Unclosed menu\nThen the article");
  assert.equal(text(`<table><tr><td><p>${P[0]}</p><p>${P[1]}</p><p>${P[2]}</p></td></tr></table>`), [P[0], P[1], P[2]].join("\n"));
});

test("one request at a time, a wait when asked, and nothing that says who we are", async () => {
  most = 0;
  await Promise.all(["/2019/bridge", "/tables", "/preview", "/banner"].map(p => at(p)));
  assert.equal(most, 1);
  const started = Date.now();
  ok(await at("/busy"));
  assert.ok(Date.now() - started >= 950);
  const { headers } = seen.at(-1)!;
  assert.equal(headers["user-agent"], "wikicheck/0.1 (citation checker)");
  assert.ok(!headers.cookie && !headers.authorization && !headers.referer);
});

test("the archive, papers and books, in order", async () => {
  const asked: string[] = [];
  const web = (pages: Record<string, Got>): Fetch => async url => (asked.push(url), pages[url] ?? nothing(url));
  const live = "https://news.example.com/bridge";
  const article = html("Harbour bridge opens", ARTICLE);
  // the archive's closest copy, from the year it was published before the newest
  let page = ok(await openSource(source({ urls: [live], date: "3 May 2009" }), { fetch: web({ [`https://web.archive.org/web/2id_/${live}`]: got(`https://web.archive.org/web/20210102030405id_/${live}`, article) }) }));
  assert.deepEqual([page.url, page.archived, page.partial], [`https://web.archive.org/web/20210102030405/${live}`, true, undefined]);
  assert.deepEqual(asked.splice(0), [live, `https://web.archive.org/web/20091231id_/${live}`, `https://web.archive.org/web/2id_/${live}`]);
  // a given copy is asked for raw, and one that was sent to the front page isn't it
  const given = `https://web.archive.org/web/20150101000000/${live}`;
  const raw = `https://web.archive.org/web/20150101000000id_/${live}`;
  page = ok(await openSource(source({ urls: [live, given] }), { fetch: web({ [raw]: got(raw, article) }) }));
  assert.equal(page.url, given);
  assert.deepEqual(await openSource(source({ urls: [live, given] }), { fetch: web({ [raw]: got("https://web.archive.org/web/20150101000001id_/https://news.example.com/", article) }) }), no("gone"));
  // a password in a link, or an address inside someone's network, isn't told to the archive
  asked.length = 0;
  await openSource(source({ urls: ["https://me:secret@example.com/a", "http://intranet/a", "http://10.0.0.1/a"] }), { fetch: web({}) });
  assert.ok(!asked.some(u => u.includes("archive.org")));

  const search = (hit: object) => ({ [`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent('DOI:"10.1/abc"')}&format=json&resultType=core&pageSize=5`]: got("", JSON.stringify({ resultList: { result: [{ doi: "10.1/ABC", title: "Bridges.", ...hit }] } }), "application/json") });
  const full = "https://www.ebi.ac.uk/europepmc/webservices/rest/PMC12/fullTextXML";
  page = ok(await openSource(source({ doi: "10.1/abc" }), { fetch: web({ ...search({ pmcid: "PMC12" }), [full]: got(full, `<article><front><journal-meta><p>Journal</p></journal-meta><abstract><p>Short.</p></abstract></front><body><sec><title>Results</title>${ARTICLE}</sec></body><back><ref-list><ref>Smith 1999</ref></ref-list></back></article>`, "application/xml") }) }));
  assert.deepEqual([page.url, page.partial], ["https://pmc.ncbi.nlm.nih.gov/articles/PMC12/", undefined]);
  assert.match(page.text, /## Results\n/);
  assert.doesNotMatch(page.text, /Smith|Journal/);
  page = ok(await openSource(source({ doi: "10.1/abc" }), { fetch: web(search({ pmid: "77", abstractText: "<h4>Aim</h4>To count vehicles." })) }));
  assert.deepEqual([page.url, page.partial, page.title], ["https://pubmed.ncbi.nlm.nih.gov/77/", true, "Bridges"]);
  assert.deepEqual(await openSource(source({ doi: "10.1/abc" }), { fetch: async url => (url.includes("//doi.org/") ? got("https://journal.example.com/abc", html("Bridges", "<p>Purchase access</p>")) : web(search({}))(url)) }), no("paywall"));
  assert.deepEqual(await openSource(source({ doi: "10.1/made-up" }), { fetch: web({}) }), no("gone"));

  assert.deepEqual(await openSource(source({ isbn: "9780000000000" })), no("book"));
  assert.deepEqual(await openSource(source({ raw: "{{cite book |title=Bridges}}" })), no("book"));
  assert.deepEqual(await openSource(source({ raw: "Smith, letter to the author" })), no("no link"));
});

test("a paper's ids are read from its links and its citation", () => {
  assert.deepEqual(paperIds(source({ urls: ["https://doi.org/10.1000%2Fxyz", "https://pubmed.ncbi.nlm.nih.gov/123/", "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC456/", "https://arxiv.org/abs/2007.07022v2"] })), { doi: "10.1000/xyz", pmid: "123", pmcid: "PMC456", arxiv: "2007.07022v2" });
  assert.deepEqual(paperIds(source({ raw: "{{cite journal |pmc=789 |arxiv=hep-th/9901001}}" })), { doi: undefined, pmid: undefined, pmcid: "PMC789", arxiv: "hep-th/9901001" });
});

test("the cache asks once, and forgets a failure", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wikicheck-"));
  try {
    let calls = 0;
    const open = cached(async s => (calls++, s.urls[0].endsWith("a") ? { ok: true, url: s.urls[0], text: "words" } : no("gone") as Opened), dir);
    const a = source({ urls: ["https://example.com/a"] });
    const [x, y] = await Promise.all([open(a), open(a)]);
    assert.deepEqual([x, calls], [y, 1]);
    assert.deepEqual([await open({ ...a, id: "s9" }), calls], [x, 1]);
    await open(source({ urls: ["https://example.com/b"] }));
    await open(source({ urls: ["https://example.com/b"] }));
    assert.equal(calls, 2);
    assert.equal((await readdir(dir)).length, 2);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test("a page of bars and a menu of 200,000 lines are read quickly and whole", () => {
  const started = Date.now();
  assert.equal(readHtml(`<p>x${"| ".repeat(500_000)}y</p><p>| Boats ||</p>`).blocks.at(-1)!.text, "Boats");
  assert.equal(readHtml(`<nav>${`<p>${"word ".repeat(30)}</p>`.repeat(200_000)}</nav>`).blocks.length, 200_000);
  assert.ok(Date.now() - started < 5000);
});

test("a source too long to keep whole is only partly read", async () => {
  const get: Fetch = async url => ({ status: 200, url, type: "text/plain", body: Buffer.from("The boats left at dawn. ".repeat(200_000)), hops: 0 });
  const opened = await openSource({ id: "s1", label: "1", urls: ["https://example.com/long.txt"], raw: "" }, { fetch: get });
  assert.ok(opened.ok && opened.partial && opened.text.length === 3_000_000);
  const page: Fetch = async url => ({ status: 200, url, type: "text/html", body: Buffer.from(`<h1>Boats</h1>${ARTICLE}${"<i></i>".repeat(1_200_000)}<p>${P[0]}</p>`), hops: 0 });
  const cut = await openSource({ id: "s1", label: "1", urls: ["https://example.com/long"], raw: "" }, { fetch: page });
  assert.ok(cut.ok && cut.partial);
});

test("only a few sources are open at once, and none once the reader leaves", async () => {
  let [open, most, asked] = [0, 0, 0];
  const gone = new AbortController();
  const get: Fetch = async url => {
    asked++;
    most = Math.max(most, ++open);
    await new Promise(done => setTimeout(done, 20));
    open--;
    if (asked > 12) gone.abort();
    return { status: 200, url, type: "text/plain", body: Buffer.from("The boats left at dawn. ".repeat(50)), hops: 0 };
  };
  await Promise.all(Array.from({ length: 60 }, (_, i) => openSource({ id: `s${i}`, label: "1", urls: [`https://example.com/${i}`], raw: "" }, { fetch: get, signal: gone.signal })));
  assert.ok(most <= 6, `${most} at once`);
  assert.ok(asked < 30, `${asked} asked for`);
});

test("a request stops when the reader leaves, whether it's waiting for the page or its turn", async () => {
  const slow = http.createServer(() => {});
  await new Promise<void>(done => slow.listen(0, "127.0.0.1", done));
  const host = `127.0.0.1:${(slow.address() as AddressInfo).port}`;
  const gone = new AbortController();
  const started = Date.now();
  setTimeout(() => gone.abort(), 100);
  const all = await Promise.allSettled([1, 2, 3].map(n => fetchUrl(`http://${host}/${n}`, 0, { allow: host, signal: gone.signal, pause: 5000 })));
  slow.closeAllConnections();
  slow.close();
  assert.ok(all.every(r => r.status === "rejected"));
  assert.ok(Date.now() - started < 1500, `${Date.now() - started} ms`);
});
