import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { loadPto, savePto } from "@/features/flights/server/pto";

export const GET = ownerRoute(async () => Response.json(loadPto()));

export const PUT = ownerRoute(async req => Response.json(savePto((await readJson(req, 100_000)).years)));
