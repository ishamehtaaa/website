import { requireOwner } from "@/server/auth";
import { isHttpUrl } from "@/lib/url";
import { HttpError, route } from "@/server/http";
import { previewLink } from "@/server/link-preview";

// Title, author and reading time for a pasted link: GET ?url=
export const GET = route(async req => {
  await requireOwner();
  const url = req.nextUrl.searchParams.get("url")?.trim() || "";
  if (!isHttpUrl(url) || url.length > 2000) throw new HttpError(400, "that doesn't look like a link");
  return Response.json(await previewLink(url));
});
