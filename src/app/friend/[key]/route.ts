import { FRIEND_COOKIE, friendLinkMatches, newFriendToken } from "@/server/auth";
import { clientIp, notFound, route, seeOther, sitePath, yearCookie } from "@/server/http";
import { hostOf, SITE } from "@/server/hosts";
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

  const host = hostOf(req.headers);
  const res = seeOther(sitePath(req.nextUrl.searchParams.get("next")));
  res.cookies.set(FRIEND_COOKIE, newFriendToken(), {
    ...yearCookie(req),
    ...(host === SITE || host.endsWith(`.${SITE}`) ? { domain: SITE } : {}),
  });
  return res;
});
