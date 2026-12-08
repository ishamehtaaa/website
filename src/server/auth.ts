import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { HttpError } from "./http";

// One owner, one password (SITE_PASSWORD). Logging in sets a signed session
// cookie; there's no sessions table. The signing key is derived from the
// password, so changing SITE_PASSWORD logs out every device.

export const SESSION_COOKIE = "session";
export const SESSION_MAX_AGE = 365 * 24 * 60 * 60; // seconds: log in once a year per device

const password = () => process.env.SITE_PASSWORD || "";
const signingKey = () => crypto.createHmac("sha256", password()).update("session").digest();
const b64url = (buf: Buffer | string) => Buffer.from(buf).toString("base64url");

// Compare secrets without leaking their length or contents through timing.
export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// No password configured = nobody can log in (the public site still works).
export const loginEnabled = () => password() !== "";

export function passwordMatches(input: unknown): boolean {
  return loginEnabled() && typeof input === "string" && safeEqual(input, password());
}

const sign = (payload: string) => b64url(crypto.createHmac("sha256", signingKey()).update(payload).digest());

export function newSessionToken(): string {
  const payload = b64url(JSON.stringify({ exp: Date.now() + SESSION_MAX_AGE * 1000 }));
  return `${payload}.${sign(payload)}`;
}

export function sessionValid(token: string | undefined): boolean {
  if (!loginEnabled() || !token) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig || !safeEqual(sig, sign(payload))) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return typeof exp === "number" && exp > Date.now();
  } catch {
    return false;
  }
}

// Is the current request from the site owner? Usable in pages and routes.
export async function isOwner(): Promise<boolean> {
  return sessionValid((await cookies()).get(SESSION_COOKIE)?.value);
}

// A random URL-safe secret, used for board share links.
export const randomToken = () => crypto.randomBytes(18).toString("base64url");

// For owner-only routes: answers 401 unless the request is from the owner.
export async function requireOwner() {
  if (!(await isOwner())) throw new HttpError(401, "log in first");
}
