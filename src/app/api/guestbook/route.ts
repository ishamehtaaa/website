import { isOwner } from "@/server/auth";
import { clientKey, readJson, route } from "@/server/http";
import { signGuestbook } from "@/features/front-page/server/front-page";
import { rateLimit } from "@/server/rate-limit";

export const POST = route(async req => {
  if (!(await isOwner())) rateLimit(`guestbook:${clientKey(req)}`, 5, 10 * 60_000);
  const note = signGuestbook(await readJson(req, 10_000));
  return Response.json(note, { status: 201 });
});
