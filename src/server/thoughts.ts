import "server-only";
import { and, desc, eq, getTableColumns, isNotNull, ne, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { Post } from "@/db/schema";
import { slugify } from "@/lib/slug";
import { HttpError, notFound, optionalText, requiredText } from "@/server/http";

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
  const m = row?.image && /^data:(image\/(?:png|jpeg|gif|webp|avif));base64,([\s\S]*)$/.exec(row.image);
  if (!row || !m) return null;
  return { mime: m[1], bytes: Buffer.from(m[2], "base64"), published: row.publishedAt !== null };
}

// Only plain raster images: an SVG or HTML "picture" served from this origin
// could run script with my session.
const IMAGE_DATA_URL = /^data:image\/(png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_CHARS = 6_000_000;

// undefined leaves the picture as it is, null takes it away, a data URL replaces it.
function imageField(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return value;
  const image = String(value).replace(/\s+/g, "");
  if (image.length > MAX_IMAGE_CHARS || !IMAGE_DATA_URL.test(image)) {
    throw new HttpError(400, "pictures must be png, jpeg, gif, webp or avif, and not too big");
  }
  return image;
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
