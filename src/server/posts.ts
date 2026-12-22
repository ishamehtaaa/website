import "server-only";
import { and, desc, eq, getTableColumns, isNotNull, ne, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { Post, PostUpdate } from "@/db/schema";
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
// lastUpdateAt: when the newest project update went up, if there is one
const lastUpdateAt = sql<string | null>`(select max(${t.postUpdates.createdAt}) from ${t.postUpdates} where ${t.postUpdates.postId} = ${t.posts.id})`;
const listed = {
  ...columns,
  hasImage: sql<boolean>`${t.posts.image} is not null`.mapWith(Boolean),
  lastUpdateAt,
};
export type PostView = Omit<Post, "image"> & { hasImage: boolean; lastUpdateAt: string | null };

export function listPosts(kind: PostKind, includeDrafts: boolean): PostView[] {
  return getDb()
    .select(listed)
    .from(t.posts)
    .where(and(eq(t.posts.kind, kind), includeDrafts ? undefined : isNotNull(t.posts.publishedAt)))
    // drafts first (newest edited), then the newest published, or the most
    // recently updated: a project with fresh news comes back to the top
    .orderBy(
      sql`${t.posts.publishedAt} is not null`,
      desc(sql`max(coalesce(${t.posts.publishedAt}, ''), coalesce(${lastUpdateAt}, ''))`),
      desc(t.posts.updatedAt),
    )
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
  getDb().transaction(tx => {
    tx.delete(t.postUpdates).where(eq(t.postUpdates.postId, id)).run();
    if (!tx.delete(t.posts).where(eq(t.posts.id, id)).run().changes) throw notFound();
  });
}

// ---- updates on a project, newest first ----

export type UpdateView = Omit<PostUpdate, "image"> & { hasImage: boolean };
const { image: _updateImage, ...updateColumns } = getTableColumns(t.postUpdates);
const updateListed = { ...updateColumns, hasImage: sql<boolean>`${t.postUpdates.image} is not null`.mapWith(Boolean) };

export function listUpdates(postId: number): UpdateView[] {
  return getDb()
    .select(updateListed)
    .from(t.postUpdates)
    .where(eq(t.postUpdates.postId, postId))
    .orderBy(desc(t.postUpdates.createdAt), desc(t.postUpdates.id))
    .all();
}

// The picture's bytes, type, and whether its project is published.
export function updateImage(id: number): { mime: string; bytes: Buffer; published: boolean } | null {
  const row = getDb()
    .select({ image: t.postUpdates.image, publishedAt: t.posts.publishedAt })
    .from(t.postUpdates)
    .innerJoin(t.posts, eq(t.posts.id, t.postUpdates.postId))
    .where(eq(t.postUpdates.id, id))
    .get();
  const image = row && imageBytes(row.image);
  return image ? { ...image, published: row.publishedAt !== null } : null;
}

// An update needs words or a picture. `keptImage` is whether an edit leaves a
// picture that's already there.
function updateFields(data: Record<string, unknown>, keptImage = false) {
  const body = optionalText(data.body, 50_000) ?? "";
  const image = imageField(data.image);
  if (!body && !image && !(keptImage && image === undefined)) throw new HttpError(400, "an update needs some words or a picture");
  return { body, image };
}

export function addUpdate(postId: number, data: Record<string, unknown>) {
  const post = getDb().select({ kind: t.posts.kind }).from(t.posts).where(eq(t.posts.id, postId)).get();
  if (!post) throw notFound();
  if (post.kind !== "project") throw new HttpError(400, "only projects have updates");
  return getDb()
    .insert(t.postUpdates)
    .values({ postId, ...updateFields(data) })
    .returning({ id: t.postUpdates.id })
    .get();
}

export function editUpdate(id: number, data: Record<string, unknown>) {
  const had = getDb().select({ hasImage: updateListed.hasImage }).from(t.postUpdates).where(eq(t.postUpdates.id, id)).get();
  if (!had) throw notFound();
  getDb()
    .update(t.postUpdates)
    .set({ ...updateFields(data, had.hasImage), updatedAt: sql`datetime('now')` })
    .where(eq(t.postUpdates.id, id))
    .run();
}

export function deleteUpdate(id: number) {
  if (!getDb().delete(t.postUpdates).where(eq(t.postUpdates.id, id)).run().changes) throw notFound();
}
