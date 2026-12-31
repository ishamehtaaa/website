import { ownerRoute } from "@/server/auth";
import { readJson } from "@/server/http";
import { addFriend } from "@/features/money/server/money";

export const POST = ownerRoute(async req => Response.json(addFriend(await readJson(req, 10_000)), { status: 201 }));
