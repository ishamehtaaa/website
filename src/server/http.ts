import "server-only";
import { isIPv6 } from "node:net";
import { NextResponse, type NextRequest } from "next/server";
import { hostOf, SITE } from "./hosts";

// Throw from a route to answer with that status and a JSON { error } body.
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = () => new HttpError(404, "not found");

export type Handler<P> = (req: NextRequest, params: P) => Promise<Response> | Response;

// Wraps a route handler: awaits the route params and turns thrown HttpErrors
// (and anything unexpected) into JSON error responses.
export function route<P = Record<string, never>>(fn: Handler<P>) {
  return async (req: NextRequest, ctx: { params: Promise<P> }) => {
    try {
      return await fn(req, await ctx.params);
    } catch (err) {
      if (err instanceof HttpError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      console.error(err);
      return NextResponse.json({ error: "something went wrong" }, { status: 500 });
    }
  };
}

// Parse a JSON object body, refusing anything over maxBytes (photos arrive as
// data URLs, so the default leaves room for one).
export async function readJson(req: NextRequest, maxBytes = 8_000_000): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new HttpError(413, "that's too big");
  const text = await readText(req, maxBytes);
  let body: unknown;
  try {
    body = JSON.parse(text || "{}");
  } catch {
    throw new HttpError(400, "invalid JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "expected an object");
  return body as Record<string, unknown>;
}

// The body as text. Content-Length is only the sender's word, and a chunked
// request has none, so this counts what arrives and stops at maxBytes.
async function readText(req: NextRequest, maxBytes: number): Promise<string> {
  if (!req.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  // leaving the loop early cancels the rest of the body
  for await (const chunk of req.body) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new HttpError(413, "that's too big");
    chunks.push(chunk);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

// Who a rate limit counts: the connecting address, which Caddy puts in
// X-Forwarded-For. An IPv6 customer gets a whole /64 and can use any address
// in it, so those count by /64.
export function clientKey(req: NextRequest): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "local";
  if (!isIPv6(ip)) return ip;
  // the URL parser writes every spelling of an address the same way
  const [head, tail] = new URL(`http://[${ip.split("%")[0]}]`).hostname.slice(1, -1).split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  // an IPv4 address in IPv6 clothes (::ffff:1.2.3.4) counts as itself
  if (groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff") {
    return groups.slice(6).flatMap(g => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]).join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

const isHttps = (req: NextRequest) => req.headers.get("x-forwarded-proto") === "https";

export const YEAR = 365 * 24 * 60 * 60; // seconds

// Log-in, friend link and share link cookies: first-party, unreadable by
// scripts, kept for a year.
export const yearCookie = (req: NextRequest) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: isHttps(req),
  path: "/",
  maxAge: YEAR,
});

// The same, but for every ishamehta.ca address at once (the site, deals.,
// utils., wiki.): the log-in and the friend link, so one covers them all.
// Every one of those addresses is this app. Elsewhere (localhost) it's just
// this host's.
export const siteWideCookie = (req: NextRequest) => {
  const host = hostOf(req.headers);
  return { ...yearCookie(req), ...(host === SITE || host.endsWith(`.${SITE}`) ? { domain: SITE } : {}) };
};

// "Go here next" after a log-in or link, from the query string. Only a path on
// this site: "//x" and "/\x" would leave it.
export const sitePath = (raw: unknown) => (typeof raw === "string" && /^\/(?![/\\])/.test(raw) ? raw : "/");

export const seeOther = (location: string) => new NextResponse(null, { status: 303, headers: { Location: location } });

// ---- input validation ----

// A trimmed string cut to `max` characters, or null when empty/missing.
export function optionalText(value: unknown, max: number): string | null {
  if (value == null) return null;
  if (typeof value !== "string" && typeof value !== "number") throw new HttpError(400, "expected text");
  return String(value).trim().slice(0, max) || null;
}

export function requiredText(value: unknown, max: number, what: string): string {
  const s = optionalText(value, max);
  if (!s) throw new HttpError(400, `${what} is required`);
  return s;
}

// A finite number clamped to [min, max]; rejects junk instead of storing NaN.
export function numberIn(value: unknown, min: number, max: number, what = "number"): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n)) throw new HttpError(400, `${what} must be a number`);
  return Math.min(max, Math.max(min, n));
}

export function idParam(value: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) throw notFound();
  return n;
}
