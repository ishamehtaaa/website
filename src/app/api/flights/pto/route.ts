import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { savePto } from "@/server/pto";

export const PUT = ownerRoute(async req => Response.json(savePto((await readJson(req, 10_000)).years)));
