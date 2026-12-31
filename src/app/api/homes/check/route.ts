import { ownerRoute } from "@/server/auth";
import { checkNow } from "@/features/homes/server/homes";

// Starts a check. The page shows what it finds as it goes.
export const POST = ownerRoute(async () => {
  checkNow();
  return Response.json({ ok: true });
});
