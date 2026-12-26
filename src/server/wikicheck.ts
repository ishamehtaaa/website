import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { isHttpUrl } from "@/lib/url";
import { claudeAsk } from "@/wikicheck/ask";
import { checkAll } from "@/wikicheck/check";
import { openSource } from "@/wikicheck/open";
import { readPdf } from "@/wikicheck/pdf";
import { readApart } from "@/wikicheck/read";
import type { Finding, Reading } from "@/wikicheck/types";
import { HttpError } from "./http";

// The citation checker's server half. Only an owner route calls it. The browser
// sends an article, a document or a Wikipedia title, and shows what comes back:
// finding the claims, opening the sources and asking Claude all happen here.

const MAX_TEXT = 1_000_000; // characters: past the longest article, and a long book
const MAX_FILE = 25_000_000; // bytes
const RUN = 60; // claims per run, so one press can't spend much

// `link` is the exact revision that was read, so carrying on reads the same one.
export type Asked = Reading & { link?: string };

// What the stream sends, one JSON object per line.
export type CheckEvent =
  | { type: "reading"; title?: string; link?: string; claims: number; uncited: number; most: number } // most: claims a run reads
  | { type: "finding"; finding: Finding }
  | { type: "done" }
  | { type: "error"; message: string };

// What to check, from a request body: { text, kind } or { title }.
export async function askedFor(body: Record<string, unknown>, signal: AbortSignal): Promise<Asked> {
  if (body.title !== undefined) return readWikipedia(body.title, signal);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) throw new HttpError(400, "paste some text first");
  if (text.length > MAX_TEXT) throw new HttpError(413, `that's ${text.length.toLocaleString()} characters. the limit is ${MAX_TEXT.toLocaleString()}`);
  if (body.kind === "article" || body.kind === "document") return claimsIn(body.kind, text, signal);
  throw new HttpError(400, "is it an article or a document?");
}

async function claimsIn(kind: "article" | "document", text: string, signal: AbortSignal): Promise<Reading> {
  try {
    return await readApart(kind, text, undefined, signal);
  } catch (err) {
    if (!signal.aborted) console.error(`wiki sources: couldn't read the ${kind}:`, err);
    throw new HttpError(422, "couldn't find the citations in that. try a part of it");
  }
}

// Which page a title or a link means, as the API's own parameters. The request
// only ever goes to en.wikipedia.org, whatever was typed.
function pageAsked(value: unknown): Record<string, string> {
  const asked = typeof value === "string" ? value.trim().slice(0, 2000) : "";
  if (!asked) throw new HttpError(400, "type a title or paste a link first");
  const link = /^en\.(m\.)?wikipedia\.org\//i.test(asked) ? `https://${asked}` : asked;
  let title = asked;
  if (isHttpUrl(link)) {
    const url = URL.parse(link);
    if (!url || !/^en\.(m\.)?wikipedia\.org$/.test(url.hostname)) throw new HttpError(400, "only links to English Wikipedia work here");
    const revision = url.searchParams.get("oldid");
    if (revision && /^\d+$/.test(revision)) return { revids: revision };
    title = url.searchParams.get("title") ?? url.pathname.replace(/^\/wiki\//, "");
    try {
      if (!url.searchParams.has("title")) title = decodeURIComponent(title);
    } catch {
      // a stray % in the link: Wikipedia can say it isn't there
    }
  }
  // the API reads | as a list of pages
  if (title.includes("|")) throw new HttpError(400, "one article at a time");
  return { titles: title, redirects: "1" };
}

type Page = { title: string; missing?: boolean; invalid?: boolean; revisions?: { revid: number; slots: { main: { content?: string } } }[] };

async function readWikipedia(value: unknown, signal: AbortSignal): Promise<Asked> {
  const query = new URLSearchParams({ action: "query", prop: "revisions", rvprop: "ids|content", rvslots: "main", format: "json", formatversion: "2", ...pageAsked(value) });
  let page: Page | undefined;
  try {
    const res = await fetch(`https://en.wikipedia.org/w/api.php?${query}`, {
      headers: { "User-Agent": "wikicheck/0.1 (citation checker)" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    });
    if (!res.ok) throw new Error(`Wikipedia answered ${res.status}`);
    page = (await res.json()).query?.pages?.[0];
  } catch (err) {
    if (!signal.aborted) console.error("wiki sources: couldn't fetch the article:", err);
    throw new HttpError(502, "couldn't reach Wikipedia. paste the markup instead");
  }
  const revision = page?.revisions?.[0];
  const text = revision?.slots.main.content;
  if (!page || !revision || !text) throw new HttpError(404, "Wikipedia has no article by that name");
  return { ...(await claimsIn("article", text, signal)), title: page.title, link: `https://en.wikipedia.org/w/index.php?oldid=${revision.revid}` };
}

// The words in a PDF or a Word file, told apart by how they start.
export async function fileText(req: Request): Promise<string> {
  const tooBig = new HttpError(413, "that file is too big. the limit is 25 MB");
  if (Number(req.headers.get("content-length") || 0) > MAX_FILE) throw tooBig;
  const file = new Uint8Array(await req.arrayBuffer());
  if (file.length > MAX_FILE) throw tooBig;
  const starts = (...bytes: number[]) => bytes.every((b, i) => file[i] === b);
  // Word wraps a .docx with a password in the old format too
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new HttpError(415, "that's an old word file, or it has a password. save it as .docx with no password and try again");
  const word = starts(0x50, 0x4b);
  let text: string;
  try {
    text = (word ? await readApart("docx", file, undefined, req.signal) : (await readPdf(file, { signal: req.signal })).pages.join("\n\n")).trim();
  } catch (err) {
    console.error(`wiki sources: couldn't read a ${word ? "word file" : "pdf"}:`, err);
    throw new HttpError(422, "couldn't read that file. copy its text and paste it instead");
  }
  if (!text) throw new HttpError(422, `there's no text in that ${word ? "word file" : "pdf, only pictures of it"}`);
  return text;
}

let client: Anthropic | undefined;
function anthropic() {
  if (!process.env.ANTHROPIC_API_KEY) throw new HttpError(503, "the checker isn't set up (ANTHROPIC_API_KEY is empty)");
  return (client ??= new Anthropic());
}

// Checks the next claims not in `skip` (the ids already paid for), streaming
// each finding as newline-delimited JSON. Stops, and stops paying, as soon as
// `signal` fires or anything fails.
export function sourcesStream({ link, ...reading }: Asked, skip: Set<string>, signal: AbortSignal): ReadableStream<Uint8Array> {
  const over = new AbortController();
  const stop = AbortSignal.any([signal, over.signal]);
  const ask = claudeAsk(anthropic(), stop);
  const claims = reading.claims.filter(c => !skip.has(c.id)).slice(0, RUN);
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      const send = (event: CheckEvent) => {
        stop.throwIfAborted();
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        send({ type: "reading", title: reading.title, link, claims: reading.claims.length, uncited: reading.uncited, most: RUN });
        for await (const finding of checkAll({ ...reading, claims }, { open: source => openSource(source, { signal: stop }), ask, signal: stop })) send({ type: "finding", finding });
        send({ type: "done" });
      } catch (err) {
        if (!stop.aborted) {
          console.error("wiki sources failed:", err);
          const message = err instanceof Anthropic.APIError ? `Claude said no (${err.status})` : err instanceof Error ? err.message : "the check failed";
          send({ type: "error", message });
        }
      } finally {
        // the claims read alongside the one that failed
        over.abort();
        try {
          controller.close();
        } catch {
          // the visitor already went
        }
      }
    },
    cancel: () => over.abort(),
  });
}
