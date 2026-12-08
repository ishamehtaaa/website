import { requireOwner } from "@/server/auth";
import { route } from "@/server/http";
import { searchBooks } from "@/server/link-preview";

// Book matches for a typed title: GET ?q=
export const GET = route(async req => {
  await requireOwner();
  const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 200) || "";
  return Response.json(q.length < 3 ? [] : await searchBooks(q));
});
