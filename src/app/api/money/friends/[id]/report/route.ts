import { ownerRoute } from "@/server/auth";
import { idParam } from "@/server/http";
import { setReportLink } from "@/features/money/server/money";

// Make a fresh report link for this friend (any older one stops working).
export const POST = ownerRoute<{ id: string }>(async (_req, { id }) =>
  Response.json({ shareToken: setReportLink(idParam(id), true) }),
);

// Stop sharing: the link stops working.
export const DELETE = ownerRoute<{ id: string }>(async (_req, { id }) =>
  Response.json({ shareToken: setReportLink(idParam(id), false) }),
);
