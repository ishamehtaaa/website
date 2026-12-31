import { lookup as systemLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { type Duplex, pipeline, type Readable } from "node:stream";
import { connect as secure } from "node:tls";
import zlib from "node:zlib";
import type { Opened } from "./types.ts";

// Fetches a web address somebody else chose. Anyone can edit an article, and
// this runs beside private services, so it only ever talks to public addresses:
// each name is looked up here, checked, and connected to at the address that
// passed, on every redirect too. It sends no cookies and no logins.

export type Why = Extract<Opened, { ok: false }>["why"];

export class NetError extends Error {
  why: Why;
  constructor(why: Why, message: string) {
    super(message);
    this.why = why;
  }
}

// `url` is where the redirects ended. The body is empty for an error status.
export type Got = { status: number; url: string; type: string; body: Uint8Array; hops: number };
export type Fetch = (url: string, hops?: number) => Promise<Got>;

export type NetOptions = {
  allow?: string; // one exact host:port let past the address check, for a test's own server. Only code can pass it, never the environment or a request
  resolve?: (host: string) => Promise<LookupAddress[]>;
  maxBytes?: number;
  timeout?: number; // ms for one request, from the name lookup to the last byte
  pause?: number; // ms between two requests to one host
  signal?: AbortSignal; // nobody is waiting for the page any more
  patience?: number; // the longest Retry-After worth waiting for
};

const AGENT = "wikicheck/0.1 (citation checker)";
const HOPS = 4;
// these ask for more room between requests than most
const PAUSES: Record<string, number> = { "arxiv.org": 3000, "export.arxiv.org": 3000, "web.archive.org": 2000 };

const refused = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
  ["168.63.129.16", 32], // Azure's metadata address, which looks public
] as const) refused.addSubnet(net, bits, "ipv4");
// Teredo, documentation and 6to4: the public-looking IPv6 that isn't, or that carries an IPv4 address inside
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) refused.addSubnet(net, bits, "ipv6");

export function isPublic(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !refused.check(address, "ipv4");
  // global unicast is all in 2000::/3, so this also refuses ::1, fc00::, fe80::, ::ffff:10.0.0.1 and 64:ff9b::
  return family === 6 && /^[23][0-9a-f]{3}:/i.test(address) && !refused.check(address, "ipv6");
}

const bare = (host: string) => host.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();

// The address to ask for, or an error if it's nowhere a source could be.
export function checkUrl(address: string, allow?: string): URL {
  const url = URL.parse(address);
  if (!url || !/^https?:$/.test(url.protocol)) throw new NetError("no link", "not a web address");
  url.username = url.password = url.hash = "";
  if (allow && url.host === allow) return url;
  const host = bare(url.hostname);
  // the parser already dropped the scheme's own port, and already turned 0x7f.1 into 127.0.0.1
  if (url.port && url.port !== "80" && url.port !== "443") throw new NetError("blocked", `port ${url.port} isn't a website's`);
  if (isIP(host) ? !isPublic(host) : !host.includes(".") || /\.(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(host)) throw new NetError("blocked", `${host} is a private address`);
  return url;
}

const resolveAll = (host: string) =>
  new Promise<LookupAddress[]>((ok, no) => systemLookup(host, { all: true }, (err, found) => (err ? no(err) : ok(found))));

type Lookup = NonNullable<http.RequestOptions["lookup"]>;

// Node connects to exactly what this returns, so a name can't answer with a
// public address for the check and a private one for the connection. One private
// address among several refuses the lot.
function guarded(resolve: NonNullable<NetOptions["resolve"]>): Lookup {
  return (host, options, done) => {
    resolve(host).then(
      found => {
        const bad = found.find(a => !isPublic(a.address));
        if (bad || !found.length) return done(new NetError("blocked", `${host} is at a private address`), "", 0);
        if (options.all) done(null, found);
        else done(null, found[0].address, found[0].family);
      },
      err => done(err, "", 0),
    );
  };
}

// A dev container may only reach the web through a proxy. The proxy looks names
// up itself, so then only the name and any bare IP address can be checked here.
const proxy = () => process.env.HTTPS_PROXY || process.env.https_proxy;

// Node can use a proxy by itself, but when the proxy says no and hangs up, it
// leaves a socket nobody listens to, and that error ends the whole process.
function tunnel(via: string, url: URL, timeout: number): Promise<Duplex> {
  const at = new URL(via);
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  const login = at.username && `Basic ${Buffer.from(`${decodeURIComponent(at.username)}:${decodeURIComponent(at.password)}`).toString("base64")}`;
  return new Promise((resolve, reject) => {
    const req = http.request({ host: bare(at.hostname), port: at.port || 80, method: "CONNECT", path: `${url.hostname}:${port}`, agent: false, timeout, headers: { Host: `${url.hostname}:${port}`, ...(login && { "Proxy-Authorization": login }) } });
    req.on("socket", socket => socket.on("error", () => {}));
    req.on("timeout", () => req.destroy(new Error("the proxy is too slow")));
    req.on("error", reject);
    req.on("connect", (res, socket) => {
      if (res.statusCode === 200) return resolve(url.protocol === "https:" ? secure({ socket, servername: url.hostname }) : socket);
      socket.destroy();
      reject(new Error(`the proxy said ${res.statusCode}`));
    });
    req.end();
  });
}

type Answer = { status: number; type: string; location?: string; retryAfter?: string; body: Uint8Array };

function request(url: URL, o: NetOptions): Promise<Answer> {
  const max = o.maxBytes ?? 25_000_000;
  const lib = url.protocol === "https:" ? https : http;
  const via = url.host === o.allow ? undefined : proxy();
  return new Promise((resolve, reject) => {
    const quit = () => fail(left());
    const settled = () => {
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", quit);
    };
    const fail = (err: Error) => {
      settled();
      reject(err);
      req.destroy();
    };
    const agent = new lib.Agent({ keepAlive: false });
    if (via)
      agent.createConnection = (_, done) => {
        tunnel(via, url, o.timeout ?? 20_000).then(s => done?.(null, s), err => done?.(err, null!));
        return undefined;
      };
    const options: https.RequestOptions = {
      agent,
      ...(!via && { lookup: guarded(o.resolve ?? resolveAll) }),
      maxHeaderSize: 65_536,
      headers: {
        "User-Agent": AGENT,
        Accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8",
        "Accept-Language": "en,*;q=0.5",
        "Accept-Encoding": "gzip, br",
      },
    };
    const req = lib.request(url, options, res => {
      const { headers } = res;
      const answer: Answer = { status: res.statusCode ?? 0, type: headers["content-type"] ?? "", location: headers.location, retryAfter: headers["retry-after"], body: new Uint8Array() };
      const finish = () => {
        settled();
        resolve(answer);
      };
      // nothing in a redirect or an error page is worth reading
      if (answer.status >= 300) {
        finish();
        return req.destroy();
      }
      const tooBig = () => fail(new NetError("too big", `over ${max} bytes`));
      if (Number(headers["content-length"]) > max) return tooBig();
      const coding = (headers["content-encoding"] ?? "").trim().toLowerCase();
      const unzip = /^(x-)?gzip$/.test(coding) ? zlib.createGunzip() : coding === "br" ? zlib.createBrotliDecompress() : coding === "deflate" ? zlib.createInflate() : null;
      if (!unzip && coding && coding !== "identity") return fail(new NetError("unreadable", `packed as ${coding}`));
      // counted before and after unpacking: a small file can unpack to gigabytes, and a big one to nothing
      let packed = 0;
      let size = 0;
      const chunks: Buffer[] = [];
      const out: Readable = unzip ? pipeline(res, unzip, () => {}) : res;
      if (unzip) res.on("data", (c: Buffer) => (packed += c.length) > max && tooBig());
      out.on("data", (c: Buffer) => {
        if ((size += c.length) > max) return tooBig();
        chunks.push(c);
      });
      out.on("error", err => fail(err));
      res.on("error", err => fail(err));
      out.on("end", () => {
        answer.body = Buffer.concat(chunks);
        finish();
      });
    });
    const timer = setTimeout(() => fail(new NetError("blocked", "too slow")), o.timeout ?? 20_000);
    o.signal?.addEventListener("abort", quit);
    req.on("error", fail);
    // Node stops listening to a socket once its answer is in. A reset after that
    // would be an unhandled error, which ends the whole server
    req.on("socket", socket => socket.on("error", () => {}));
    req.end();
  });
}

// One request at a time to a host, with a pause between, however many claims
// are being checked at once.
type Host = { tail: Promise<void>; next: number; waiting: number };
const hosts = new Map<string, Host>();
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>(done => {
    const over = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", over);
      done();
    };
    const timer = setTimeout(over, ms);
    signal?.addEventListener("abort", over);
    if (signal?.aborted) over();
  });
const left = () => new NetError("blocked", "nobody is waiting for it");

async function inTurn<T>(name: string, pause: number, patience: number, signal: AbortSignal | undefined, run: (host: Host) => Promise<T>): Promise<T> {
  if (hosts.size > 1000) for (const [k, h] of hosts) if (!h.waiting && h.next < Date.now()) hosts.delete(k);
  const host = hosts.get(name) ?? { tail: Promise.resolve(), next: 0, waiting: 0 };
  hosts.set(name, host);
  host.waiting++;
  const before = host.tail;
  let done = () => {};
  host.tail = new Promise(r => (done = r));
  await before;
  let asked = false;
  try {
    if (signal?.aborted) throw left();
    const wait = host.next - Date.now();
    if (wait > Math.max(patience, pause)) throw new NetError("blocked", `${name} asked for a longer wait`);
    if (wait > 0) await sleep(wait, signal);
    if (signal?.aborted) throw left();
    asked = true;
    return await run(host);
  } finally {
    if (asked) host.next = Math.max(host.next, Date.now() + pause);
    host.waiting--;
    done();
  }
}

// How long a "too many requests" asks us to wait, in ms. At most an hour.
function waitAsked(header: string | undefined): number {
  const ms = !header ? 10_000 : /^\s*\d+\s*$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Math.min(Math.max(ms || 0, 1000), 3_600_000);
}

// `hops` is how many redirects led here already, so a page's own refresh counts.
export async function fetchUrl(address: string, hops = 0, o: NetOptions = {}): Promise<Got> {
  if (hops > HOPS) throw new NetError("blocked", "too many redirects");
  for (let url = checkUrl(address, o.allow), again = true; ; ) {
    const pause = o.pause ?? PAUSES[url.hostname] ?? 500;
    let answer: Answer;
    try {
      answer = await inTurn(url.host, pause, o.patience ?? 30_000, o.signal, async host => {
        const got = await request(url, o);
        if (got.status === 429 || (got.status === 503 && got.retryAfter)) host.next = Date.now() + waitAsked(got.retryAfter);
        return got;
      });
    } catch (err) {
      if (err instanceof NetError) throw err;
      const code = (err as NodeJS.ErrnoException).code ?? "";
      throw new NetError(code === "ENOTFOUND" ? "gone" : "blocked", `${url.host}: ${code || (err as Error).message}`);
    }
    if (again && (answer.status === 429 || (answer.status === 503 && answer.retryAfter))) {
      again = false; // one more try, after the wait it asked for
      continue;
    }
    if (answer.location && [301, 302, 303, 307, 308].includes(answer.status)) {
      if (++hops > HOPS) throw new NetError("blocked", "too many redirects");
      const next = URL.parse(answer.location, url);
      if (!next) throw new NetError("gone", "it redirects nowhere");
      url = checkUrl(next.href, o.allow);
      again = true;
      continue;
    }
    return { status: answer.status, url: url.href, type: answer.type, body: answer.body, hops };
  }
}
