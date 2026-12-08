import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { route } from "@/server/http";

// The deploy workflow polls this after starting the new container.
export const GET = route(() => {
  getDb().get(sql`select 1`);
  return Response.json({ ok: true });
});
