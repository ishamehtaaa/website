import { ownerRoute } from "@/server/auth";
import { idParam } from "@/server/http";
import { unlinkPayment } from "@/features/money/server/money";

// this transfer didn't pay anything back after all: what it settled is open
// again; answers with every split
export const DELETE = ownerRoute<{ id: string }>(async (_req, { id }) => Response.json(unlinkPayment(idParam(id))));
