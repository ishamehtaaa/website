import "server-only";
import crypto from "node:crypto";
import { cache } from "react";
import { apps, canAccess, loginPath, type App, type Role } from "@/lib/site";
import { requestHost } from "./hosts";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { HttpError, route, YEAR, type Handler } from "./http";

// One owner, one password (SITE_PASSWORD). Logging in sets a signed session
// cookie; there's no sessions table. The signing key is derived from the
// password, so changing SITE_PASSWORD logs out every device.
//
// Friends get in with a link instead: /friend/<FRIEND_KEY> sets a signed
// friend cookie (keyed off FRIEND_KEY, so changing it signs every friend out).
// Friends can look at every page but money and the ones for changing things,
// and use the utils. All they can change is "been there" on a home, and where
// people need to get to from one.

export const SESSION_COOKIE = "session";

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

const hmac = (key: Buffer, payload: string) => b64url(crypto.createHmac("sha256", key).update(payload).digest());

function signedToken(key: Buffer): string {
  // log in once a year per device
  const payload = b64url(JSON.stringify({ exp: Date.now() + YEAR * 1000 }));
  return `${payload}.${hmac(key, payload)}`;
}

function tokenValid(key: Buffer, token: string | undefined): boolean {
  if (!token) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig || !safeEqual(sig, hmac(key, payload))) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return typeof exp === "number" && exp > Date.now();
  } catch {
    return false;
  }
}

export const newSessionToken = () => signedToken(signingKey());
const sessionValid = (token: string | undefined) => loginEnabled() && tokenValid(signingKey(), token);

// ---- friends ----

export const FRIEND_COOKIE = "friend";

const friendKey = () => process.env.FRIEND_KEY || "";
const friendSigningKey = () => crypto.createHmac("sha256", friendKey()).update("friend").digest();

// No FRIEND_KEY configured = no friend link.
export const friendLinkMatches = (key: string) => friendKey() !== "" && safeEqual(key, friendKey());
// The link itself, to hand out. Only ever sent to me.
export const friendLink = () => (friendKey() ? `/friend/${encodeURIComponent(friendKey())}` : null);
export const newFriendToken = () => signedToken(friendSigningKey());
const friendValid = (token: string | undefined) => friendKey() !== "" && tokenValid(friendSigningKey(), token);

// Who's asking: the owner, a friend (came in through the friend link), or a
// stranger. Usable in pages and routes.
export type Viewer = Role | null;

// Share verification across layout, menu and page within one render.
export const viewer = cache(async (): Promise<Viewer> => {
  const jar = await cookies();
  if (sessionValid(jar.get(SESSION_COOKIE)?.value)) return "owner";
  if (friendValid(jar.get(FRIEND_COOKIE)?.value)) return "friend";
  return null;
});

export const isOwner = async () => (await viewer()) === "owner";

// For pages only I (or I and friends) can see: who's asking, or off to log in
// and back to `here` afterwards.
export async function requireViewer(need: Role, here: string): Promise<Role> {
  const who = await viewer();
  if (!who || !canAccess(who, need)) redirect(loginPath(here));
  return who;
}

export async function requireApp(key: App, here?: string) {
  const { need, path, host } = apps[key];
  return requireViewer(need, here ?? (host && (await requestHost()) === host ? "/" : path));
}

// A random URL-safe secret, used for board share links.
export const randomToken = () => crypto.randomBytes(18).toString("base64url");

// For owner-only routes: answers 401 unless the request is from the owner.
export async function requireOwner() {
  if (!(await isOwner())) throw new HttpError(401, "log in first");
}

// route(), for routes only I can use: anyone else gets the 401 first.
export const ownerRoute = <P = Record<string, never>>(fn: Handler<P>) =>
  route<P>(async (req, params) => {
    await requireOwner();
    return fn(req, params);
  });
