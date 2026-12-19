import "server-only";
import { and, desc, eq, getTableColumns, isNotNull, ne, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { Post } from "@/db/schema";
import { slugify } from "@/lib/slug";
import { HttpError, notFound, optionalText, requiredText } from "@/server/http";
import { imageBytes, imageDataUrl } from "@/server/images";

// Thoughts: posts I write at /thoughts. Drafts (publishedAt null) are mine
// alone; published ones are public.

// Everything but the picture's bytes, which only the image route reads.
const { image: _image, ...columns } = getTableColumns(t.posts);
const listed = { ...columns, hasImage: sql<boolean>`${t.posts.image} is not null`.mapWith(Boolean) };
export type Thought = Omit<Post, "image"> & { hasImage: boolean };

export function listThoughts(includeDrafts: boolean): Thought[] {
  return getDb()
    .select(listed)
    .from(t.posts)
    .where(includeDrafts ? undefined : isNotNull(t.posts.publishedAt))
    // drafts first (newest edited), then newest published
    .orderBy(sql`${t.posts.publishedAt} is not null`, desc(t.posts.publishedAt), desc(t.posts.updatedAt))
    .all();
}

export function getThought(slug: string): Thought | null {
  return getDb().select(listed).from(t.posts).where(eq(t.posts.slug, slug)).get() ?? null;
}

// The picture's bytes, type, and whether the thought is published.
export function thoughtImage(id: number): { mime: string; bytes: Buffer; published: boolean } | null {
  const row = getDb()
    .select({ image: t.posts.image, publishedAt: t.posts.publishedAt })
    .from(t.posts)
    .where(eq(t.posts.id, id))
    .get();
  const image = row && imageBytes(row.image);
  return image ? { ...image, published: row.publishedAt !== null } : null;
}

// undefined leaves the picture as it is, null takes it away, a data URL replaces it.
function imageField(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return value;
  return imageDataUrl(value, "pictures must be png, jpeg, gif, webp or avif, and not too big");
}

function fields(data: Record<string, unknown>) {
  const title = requiredText(data.title, 200, "a title");
  const body = optionalText(data.body, 200_000) ?? "";
  const slug = slugify(optionalText(data.slug, 120) ?? "") || slugify(title);
  if (!slug) throw new HttpError(400, "the link needs at least one letter or number");
  // /thoughts/new is the writing page
  if (slug === "new") throw new HttpError(400, "the link can’t be just “new”");
  if (typeof data.published !== "boolean") throw new HttpError(400, "expected published to be true or false");
  return { title, body, slug, published: data.published, image: imageField(data.image) };
}

function slugTaken(slug: string, exceptId?: number) {
  return !!getDb()
    .select({ id: t.posts.id })
    .from(t.posts)
    .where(and(eq(t.posts.slug, slug), exceptId ? ne(t.posts.id, exceptId) : undefined))
    .get();
}

export function createThought(data: Record<string, unknown>) {
  const { title, body, slug, published, image } = fields(data);
  if (slugTaken(slug)) throw new HttpError(409, `another thought already uses /thoughts/${slug}`);
  return getDb()
    .insert(t.posts)
    .values({ title, body, slug, image, publishedAt: published ? sql`datetime('now')` : null })
    .returning({ slug: t.posts.slug })
    .get();
}

export function updateThought(id: number, data: Record<string, unknown>) {
  const { title, body, slug, published, image } = fields(data);
  if (slugTaken(slug, id)) throw new HttpError(409, `another thought already uses /thoughts/${slug}`);
  const row = getDb()
    .update(t.posts)
    .set({
      title,
      body,
      slug,
      image,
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
