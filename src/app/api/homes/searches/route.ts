import { ownerRoute } from "@/server/auth";
import { keepSearch } from "@/features/homes/server/homes";
import { readJson } from "@/server/http";

// Keeps a search: { name, query }, the query as in the page's address.
export const POST = ownerRoute(async req => Response.json(keepSearch(await readJson(req, 10_000)), { status: 201 }));
