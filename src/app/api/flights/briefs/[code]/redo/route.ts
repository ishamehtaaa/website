import { ownerRoute } from "@/server/auth";
import { redo, topUpNow } from "@/features/flights/server/briefs";

// Start a place's brief over: a fresh guide, events and plans.
export const POST = ownerRoute<{ code: string }>(async (_req, { code }) => {
  redo(code.toUpperCase());
  await topUpNow();
  return Response.json({ ok: true });
});
