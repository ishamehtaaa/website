import "server-only";
import dns from "node:dns/promises";
import net from "node:net";

// Paste a URL into the bookshelf and get its title, author and a reading-time
// estimate. Fetched server-side because most sites block cross-origin reads.
// Guarded against reaching private addresses (redirects included) and capped
// in time and size.

function privateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 10 || a === 127 || a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return privateAddress(v.slice(7));
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
}

async function publicUrl(raw: string): Promise<URL | null> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const addrs = await dns.lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length || addrs.some(a => privateAddress(a.address))) return null;
  return u;
}

async function fetchHtml(raw: string): Promise<string | null> {
  let url = raw;
  for (let hop = 0; hop < 4; hop++) {
    const u = await publicUrl(url);
    if (!u) return null;
    const res = await fetch(u, {
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
      headers: { "User-Agent": "Mozilla/5.0 (bookshelf link preview)", Accept: "text/html" },
    });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, u).href;
      continue;
    }
    if (!res.ok || !res.body || !/html/i.test(res.headers.get("content-type") || "")) return null;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < 1_500_000) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    reader.cancel().catch(() => {});
    return Buffer.concat(chunks).toString("utf8");
  }
  return null;
}

const decodeEntities = (s: string | undefined) =>
  String(s || "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

// <meta property|name="key" content="..."> in either attribute order
function meta(html: string, key: string): string {
  const k = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const a = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']*)["']`, "i"));
  const b = html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${k}["']`, "i"));
  return decodeEntities((a || b || [])[1]);
}

export type LinkPreview = { title?: string; author?: string; medium?: string; readingTime?: number };

export async function previewLink(url: string): Promise<LinkPreview> {
  const html = await fetchHtml(url).catch(() => null);
  if (!html) return {};
  const title =
    meta(html, "og:title") ||
    meta(html, "twitter:title") ||
    decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
  const author = meta(html, "author") || meta(html, "article:author") || meta(html, "og:site_name");
  // rough reading time: words in <article> (or <body>) at ~230 wpm
  const body = (html.match(/<article[\s\S]*?<\/article>/i) || html.match(/<body[\s\S]*<\/body>/i) || [""])[0]
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  const words = (body.match(/[A-Za-z0-9'’-]+/g) || []).length;
  return {
    title: title.slice(0, 200) || undefined,
    author: /^https?:/i.test(author) ? undefined : author.slice(0, 120) || undefined,
    medium: /article/i.test(meta(html, "og:type")) ? "article" : undefined,
    readingTime: words > 300 ? Math.max(1, Math.round(words / 230)) : undefined,
  };
}

export type BookMatch = { title: string; author: string };

// Book title search via Open Library, for "tap to fill title + author".
export async function searchBooks(q: string): Promise<BookMatch[]> {
  try {
    const r = await fetch(
      `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&fields=title,author_name&limit=5`,
      { signal: AbortSignal.timeout(5000), headers: { "User-Agent": "personal-bookshelf/1.0" } },
    );
    if (!r.ok) return [];
    const data = (await r.json()) as { docs?: { title?: string; author_name?: string[] }[] };
    return (data.docs || [])
      .filter(d => d.title)
      .map(d => ({ title: String(d.title).slice(0, 200), author: String(d.author_name?.[0] || "").slice(0, 120) }));
  } catch {
    return [];
  }
}
