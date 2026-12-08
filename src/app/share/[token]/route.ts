import { NextResponse } from "next/server";
import { boardByShareToken, shareCookie } from "@/server/boards";
import { isHttps, notFound, route } from "@/server/http";

// A private board's share link. Remembers the token in a cookie for that board,
// then sends the visitor to the board itself (so the token leaves the URL).
export const GET = route<{ token: string }>(async (req, { token }) => {
  const board = boardByShareToken(token);
  if (!board) throw notFound();
  const res = new NextResponse(null, { status: 303, headers: { Location: `/scrapbook/${board.slug}` } });
  res.cookies.set(shareCookie(board.id), token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps(req),
    path: "/",
    maxAge: 365 * 24 * 60 * 60,
  });
  return res;
});
