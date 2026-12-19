import { NextResponse } from "next/server";
import { loginEnabled, newSessionToken, passwordMatches, SESSION_COOKIE } from "@/server/auth";
import { clientIp, HttpError, readJson, route, siteWideCookie } from "@/server/http";
import { rateLimit, resetRateLimit } from "@/server/rate-limit";

// Log in: POST { password }. Log out: DELETE. The log-in covers every
// ishamehta.ca address (see siteWideCookie).
export const POST = route(async req => {
  const key = `login:${clientIp(req)}`;
  rateLimit(key, 10, 5 * 60_000);
  const body = await readJson(req, 10_000);
  if (!loginEnabled()) throw new HttpError(503, "login isn't set up (SITE_PASSWORD is empty)");
  if (!passwordMatches(body.password)) throw new HttpError(401, "wrong password");
  resetRateLimit(key);

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, newSessionToken(), siteWideCookie(req));
  return res;
});

export const DELETE = route(req => {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { ...siteWideCookie(req), maxAge: 0 });
  // and a log-in from before it covered every address, kept by this host only
  res.headers.append("Set-Cookie", `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
  return res;
});
