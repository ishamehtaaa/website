import { ownerRoute } from "@/server/auth";
import { searchBooks } from "@/features/bookshelf/server/link-preview";

// Book matches for a typed title: GET ?q=
export const GET = ownerRoute(async req => {
  const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 200) || "";
  return Response.json(q.length < 3 ? [] : await searchBooks(q));
});
