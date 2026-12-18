import "server-only";
import { and, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import { slugify } from "@/lib/slug";
import { HttpError, notFound, optionalText, requiredText } from "@/server/http";

// Thoughts: posts I write at /thoughts. Drafts (publishedAt null) are mine
// alone; published ones are public.

export function listThoughts(includeDrafts: boolean) {
  return getDb()
    .select()
    .from(t.posts)
    .where(includeDrafts ? undefined : isNotNull(t.posts.publishedAt))
    // drafts first (newest edited), then newest published
    .orderBy(sql`${t.posts.publishedAt} is not null`, desc(t.posts.publishedAt), desc(t.posts.updatedAt))
    .all();
}

export function getThought(slug: string) {
  return getDb().select().from(t.posts).where(eq(t.posts.slug, slug)).get() ?? null;
}

function fields(data: Record<string, unknown>) {
  const title = requiredText(data.title, 200, "a title");
  const body = optionalText(data.body, 200_000) ?? "";
  const slug = slugify(optionalText(data.slug, 120) ?? "") || slugify(title);
  if (!slug) throw new HttpError(400, "the link needs at least one letter or number");
  // /thoughts/new is the writing page
  if (slug === "new") throw new HttpError(400, "the link can’t be just “new”");
  if (typeof data.published !== "boolean") throw new HttpError(400, "expected published to be true or false");
  return { title, body, slug, published: data.published };
}

function slugTaken(slug: string, exceptId?: number) {
  return !!getDb()
    .select({ id: t.posts.id })
    .from(t.posts)
    .where(and(eq(t.posts.slug, slug), exceptId ? ne(t.posts.id, exceptId) : undefined))
    .get();
}

export function createThought(data: Record<string, unknown>) {
  const { title, body, slug, published } = fields(data);
  if (slugTaken(slug)) throw new HttpError(409, `another thought already uses /thoughts/${slug}`);
  return getDb()
    .insert(t.posts)
    .values({ title, body, slug, publishedAt: published ? sql`datetime('now')` : null })
    .returning({ slug: t.posts.slug })
    .get();
}

export function updateThought(id: number, data: Record<string, unknown>) {
  const { title, body, slug, published } = fields(data);
  if (slugTaken(slug, id)) throw new HttpError(409, `another thought already uses /thoughts/${slug}`);
  const row = getDb()
    .update(t.posts)
    .set({
      title,
      body,
      slug,
      // keep the original publish date across edits; unpublishing clears it
      publishedAt: published ? sql`coalesce(${t.posts.publishedAt}, datetime('now'))` : null,
      updatedAt: sql`datetime('now')`,
    })
    .where(eq(t.posts.id, id))
    .returning({ slug: t.posts.slug })
    .get();
  if (!row) throw notFound();
  return row;
}

export function deleteThought(id: number) {
  if (!getDb().delete(t.posts).where(eq(t.posts.id, id)).run().changes) throw notFound();
}
