import { boardByShareToken, shareCookie } from "@/features/scrapbook/server/boards";
import { notFound, route, seeOther, yearCookie } from "@/server/http";

// A non-public board's share link. Remembers the token in a cookie for that
// board, then sends the visitor to the board itself (so the token leaves the URL).
export const GET = route<{ token: string }>(async (req, { token }) => {
  const board = boardByShareToken(token);
  if (!board) throw notFound();
  const res = seeOther(`/scrapbook/${board.slug}`);
  res.cookies.set(shareCookie(board.id), token, yearCookie(req));
  return res;
});
