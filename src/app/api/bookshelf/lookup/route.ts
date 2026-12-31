import { ownerRoute } from "@/server/auth";
import { isHttpUrl } from "@/lib/url";
import { HttpError } from "@/server/http";
import { previewLink } from "@/features/bookshelf/server/link-preview";

// Title, author and reading time for a pasted link: GET ?url=
export const GET = ownerRoute(async req => {
  const url = req.nextUrl.searchParams.get("url")?.trim() || "";
  if (!isHttpUrl(url) || url.length > 2000) throw new HttpError(400, "that doesn't look like a link");
  return Response.json(await previewLink(url));
});
