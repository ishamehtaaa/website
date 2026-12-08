import "server-only";
import { desc, eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { BookEntry } from "@/db/schema";
import { BOOK_CATEGORIES, BOOK_MEDIA, type Book } from "@/lib/types";
import { HttpError, optionalText } from "./http";

export function listBooks(): Book[] {
  return getDb().select().from(t.bookshelf).orderBy(desc(t.bookshelf.createdAt), desc(t.bookshelf.id)).all();
}

export function findBook(id: number): Book | undefined {
  return getDb().select().from(t.bookshelf).where(eq(t.bookshelf.id, id)).get();
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
  list.find(x => x === v);

// The writable fields of a request body, validated. With `partial` (edits),
// fields the body doesn't mention are left out so they keep their value.
function bookFields(body: Record<string, unknown>, partial: boolean) {
  const out: Partial<Omit<BookEntry, "id" | "createdAt">> = {};
  const wants = (k: string) => !partial || k in body;

  if (wants("title")) {
    const title = optionalText(body.title, 200);
    if (!title) throw new HttpError(400, "title is required");
    out.title = title;
  }
  if (wants("author")) out.author = optionalText(body.author, 120);
  if (wants("url")) out.url = optionalText(body.url, 2000);
  if (wants("category")) out.category = oneOf(BOOK_CATEGORIES, body.category) ?? "other";
  if (wants("medium")) out.medium = oneOf(BOOK_MEDIA, body.medium) ?? null;
  if (wants("love")) out.love = Math.min(10, Math.max(0, Math.round(Number(body.love) || 0)));
  if (wants("favorite")) out.favorite = !!body.favorite;
  if (wants("tags")) out.tags = optionalText(body.tags, 300);
  if (wants("readingTime")) {
    const n = Number(body.readingTime);
    out.readingTime = Number.isFinite(n) && n > 0 ? Math.round(Math.min(n, 100_000)) : null;
  }
  if (wants("writeup")) out.writeup = optionalText(body.writeup, 20_000);
  if (wants("status")) out.status = body.status === "queue" ? "queue" : "read";
  return out;
}

export function createBook(body: Record<string, unknown>): Book {
  const fields = bookFields(body, false) as Omit<BookEntry, "id" | "createdAt">;
  return getDb().insert(t.bookshelf).values(fields).returning().get();
}

export function updateBook(id: number, body: Record<string, unknown>): Book | undefined {
  const fields = bookFields(body, true);
  if (!Object.keys(fields).length) return findBook(id);
  return getDb().update(t.bookshelf).set(fields).where(eq(t.bookshelf.id, id)).returning().get();
}

export function deleteBook(id: number) {
  getDb().delete(t.bookshelf).where(eq(t.bookshelf.id, id)).run();
}
