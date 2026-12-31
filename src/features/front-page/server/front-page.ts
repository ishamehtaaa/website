import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { GuestbookNote } from "@/lib/types";
import { requiredText } from "@/server/http";

export function visitCount(): number {
  return getDb().select().from(t.counter).where(eq(t.counter.id, 1)).get()?.visits ?? 0;
}

export function countVisit(): number {
  return (
    getDb()
      .update(t.counter)
      .set({ visits: sql`${t.counter.visits} + 1` })
      .where(eq(t.counter.id, 1))
      .returning()
      .get()?.visits ?? 0
  );
}

export function listGuestbook(): GuestbookNote[] {
  return getDb().select().from(t.guestbook).orderBy(desc(t.guestbook.id)).limit(100).all();
}

export function signGuestbook(body: Record<string, unknown>): GuestbookNote {
  return getDb()
    .insert(t.guestbook)
    .values({ name: requiredText(body.name, 50, "name"), message: requiredText(body.message, 500, "a note") })
    .returning()
    .get();
}

export function deleteGuestbookNote(id: number) {
  getDb().delete(t.guestbook).where(eq(t.guestbook.id, id)).run();
}
