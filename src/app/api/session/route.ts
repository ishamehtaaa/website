import { NextResponse } from "next/server";
import { loginEnabled, newSessionToken, passwordMatches, SESSION_COOKIE, SESSION_MAX_AGE } from "@/server/auth";
import { clientIp, HttpError, isHttps, readJson, route } from "@/server/http";
import { rateLimit, resetRateLimit } from "@/server/rate-limit";

// Log in: POST { password }. Log out: DELETE.
export const POST = route(async req => {
  const key = `login:${clientIp(req)}`;
  rateLimit(key, 10, 5 * 60_000);
  const body = await readJson(req, 10_000);
  if (!loginEnabled()) throw new HttpError(503, "login isn't set up (SITE_PASSWORD is empty)");
  if (!passwordMatches(body.password)) throw new HttpError(401, "wrong password");
  resetRateLimit(key);

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, newSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps(req),
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return res;
});

export const DELETE = route(() => {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
});
