import { FRIEND_COOKIE, friendLinkMatches, newFriendToken } from "@/server/auth";
import { clientKey, notFound, route, seeOther, sitePath, siteWideCookie } from "@/server/http";
import { rateLimit, resetRateLimit } from "@/server/rate-limit";

// The friend link: /friend/<FRIEND_KEY>, optionally ?next=/some/path. Signs the
// visitor in as a friend for a year, then sends them on (so the key leaves the
// URL). Like the log-in, it covers every ishamehta.ca address at once.
export const GET = route<{ key: string }>(async (req, { key }) => {
  const limit = `friend:${clientKey(req)}`;
  rateLimit(limit, 10, 5 * 60_000);
  if (!friendLinkMatches(key)) throw notFound();
  resetRateLimit(limit);

  const res = seeOther(sitePath(req.nextUrl.searchParams.get("next")));
  res.cookies.set(FRIEND_COOKIE, newFriendToken(), siteWideCookie(req));
  return res;
});
