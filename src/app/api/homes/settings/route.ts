import { ownerRoute } from "@/server/auth";
import { saveHomeSettings } from "@/features/homes/server/homes";
import { readJson } from "@/server/http";

export const PUT = ownerRoute(async req => Response.json(saveHomeSettings(await readJson(req, 50_000))));
