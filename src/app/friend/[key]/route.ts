import { NextResponse } from "next/server";
import { FRIEND_COOKIE, friendLinkMatches, newFriendToken, SESSION_MAX_AGE } from "@/server/auth";
import { clientIp, isHttps, notFound, route } from "@/server/http";
import { SITE } from "@/server/hosts";
import { rateLimit, resetRateLimit } from "@/server/rate-limit";

// The friend link: /friend/<FRIEND_KEY>, optionally ?next=/some/path. Signs the
// visitor in as a friend for a year, then sends them on (so the key leaves the
// URL). On any ishamehta.ca host the cookie covers every subdomain, so one link
// works for the site, deals. and utils.

export const GET = route<{ key: string }>(async (req, { key }) => {
  const limit = `friend:${clientIp(req)}`;
  rateLimit(limit, 10, 5 * 60_000);
  if (!friendLinkMatches(key)) throw notFound();
  resetRateLimit(limit);

  const next = req.nextUrl.searchParams.get("next");
  // only a path on this site ("//x" and "/\x" would leave it)
  const to = next && /^\/(?![/\\])/.test(next) ? next : "/";
  const host = req.headers.get("host")?.split(":")[0] ?? "";

  const res = new NextResponse(null, { status: 303, headers: { Location: to } });
  res.cookies.set(FRIEND_COOKIE, newFriendToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps(req),
    path: "/",
    maxAge: SESSION_MAX_AGE,
    ...(host === SITE || host.endsWith(`.${SITE}`) ? { domain: SITE } : {}),
  });
  return res;
});
