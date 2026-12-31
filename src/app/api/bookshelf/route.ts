import { ownerRoute } from "@/server/auth";
import { createBook } from "@/features/bookshelf/server/bookshelf";
import { readJson } from "@/server/http";

export const POST = ownerRoute(async req => Response.json(createBook(await readJson(req, 100_000)), { status: 201 }));
