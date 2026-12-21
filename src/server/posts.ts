import "server-only";
import { and, desc, eq, getTableColumns, isNotNull, ne, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { Post } from "@/db/schema";
import { slugify } from "@/lib/slug";
import { POST_KINDS, POST_PLACES, PROJECT_STATUSES, type PostKind, type ProjectStatus } from "@/lib/types";
import { isHttpUrl } from "@/lib/url";
import { HttpError, notFound, optionalText, requiredText } from "@/server/http";
import { imageBytes, imageDataUrl } from "@/server/images";

// Posts I write: thoughts at /thoughts, projects at /projects. Drafts
// (publishedAt null) are mine alone; published ones are public. Links are
// unique across both kinds, so a post can move between them.

// Everything but the picture's bytes, which only the image route reads.
const { image: _image, ...columns } = getTableColumns(t.posts);
const listed = { ...columns, hasImage: sql<boolean>`${t.posts.image} is not null`.mapWith(Boolean) };
export type PostView = Omit<Post, "image"> & { hasImage: boolean };

export function listPosts(kind: PostKind, includeDrafts: boolean): PostView[] {
  return getDb()
    .select(listed)
    .from(t.posts)
    .where(and(eq(t.posts.kind, kind), includeDrafts ? undefined : isNotNull(t.posts.publishedAt)))
    // drafts first (newest edited), then newest published
    .orderBy(sql`${t.posts.publishedAt} is not null`, desc(t.posts.publishedAt), desc(t.posts.updatedAt))
    .all();
}

export function getPost(kind: PostKind, slug: string): PostView | null {
  return getDb().select(listed).from(t.posts).where(and(eq(t.posts.kind, kind), eq(t.posts.slug, slug))).get() ?? null;
}

// The picture's bytes, type, and whether the post is published.
export function postImage(id: number): { mime: string; bytes: Buffer; published: boolean } | null {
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
  if (!POST_KINDS.includes(data.kind as PostKind)) throw new HttpError(400, "expected kind to be thought or project");
  const kind = data.kind as PostKind;
  const title = requiredText(data.title, 200, "a title");
  const body = optionalText(data.body, 200_000) ?? "";
  const slug = slugify(optionalText(data.slug, 120) ?? "") || slugify(title);
  if (!slug) throw new HttpError(400, "the link needs at least one letter or number");
  // /thoughts/new and /projects/new are the writing pages
  if (slug === "new") throw new HttpError(400, "the link can’t be just “new”");
  if (typeof data.published !== "boolean") throw new HttpError(400, "expected published to be true or false");

  // a thought keeps no status or link, so switching kinds doesn't leave them behind
  let status: ProjectStatus | null = null;
  let link: string | null = null;
  if (kind === "project") {
    if (!PROJECT_STATUSES.includes(data.status as ProjectStatus)) {
      throw new HttpError(400, `the status should be ${PROJECT_STATUSES.join(", ")}`);
    }
    status = data.status as ProjectStatus;
    link = optionalText(data.link, 2000);
    if (link && !isHttpUrl(link)) throw new HttpError(400, "the project link should start with http:// or https://");
  }
  return { kind, title, body, slug, status, link, published: data.published, image: imageField(data.image) };
}

function slugTaken(slug: string, exceptId?: number) {
  return getDb()
    .select({ kind: t.posts.kind })
    .from(t.posts)
    .where(and(eq(t.posts.slug, slug), exceptId ? ne(t.posts.id, exceptId) : undefined))
    .get();
}

function checkSlug(slug: string, exceptId?: number) {
  const other = slugTaken(slug, exceptId);
  if (other) throw new HttpError(409, `another post already uses ${POST_PLACES[other.kind].path}/${slug}`);
}

export function createPost(data: Record<string, unknown>) {
  const { published, ...post } = fields(data);
  checkSlug(post.slug);
  return getDb()
    .insert(t.posts)
    .values({ ...post, publishedAt: published ? sql`datetime('now')` : null })
    .returning({ kind: t.posts.kind, slug: t.posts.slug })
    .get();
}

export function updatePost(id: number, data: Record<string, unknown>) {
  const { published, ...post } = fields(data);
  checkSlug(post.slug, id);
  const row = getDb()
    .update(t.posts)
    .set({
      ...post,
      // keep the original publish date across edits; unpublishing clears it
      publishedAt: published ? sql`coalesce(${t.posts.publishedAt}, datetime('now'))` : null,
      updatedAt: sql`datetime('now')`,
    })
    .where(eq(t.posts.id, id))
    .returning({ kind: t.posts.kind, slug: t.posts.slug })
    .get();
  if (!row) throw notFound();
  return row;
}

export function deletePost(id: number) {
  if (!getDb().delete(t.posts).where(eq(t.posts.id, id)).run().changes) throw notFound();
}
