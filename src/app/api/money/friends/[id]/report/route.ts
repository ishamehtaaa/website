import { requireOwner } from "@/server/auth";
import { idParam, route } from "@/server/http";
import { setReportLink } from "@/server/money";

// Make a fresh report link for this friend (any older one stops working).
export const POST = route<{ id: string }>(async (_req, { id }) => {
  await requireOwner();
  return Response.json({ shareToken: setReportLink(idParam(id), true) });
});

// Stop sharing: the link stops working.
export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await requireOwner();
  return Response.json({ shareToken: setReportLink(idParam(id), false) });
});
