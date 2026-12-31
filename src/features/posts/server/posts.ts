import "server-only";
import { and, desc, eq, getTableColumns, isNotNull, isNull, ne, or, sql, type Column } from "drizzle-orm";
import { getDb, t, type DB } from "@/db";
import type { Post, PostUpdate } from "@/db/schema";
import { slugify } from "@/lib/slug";
import { MAX_PICTURES, POST_KINDS, POST_PLACES, PROJECT_STATUSES, type PostKind, type ProjectStatus } from "@/lib/types";
import { isHttpUrl } from "@/lib/url";
import { HttpError, notFound, optionalText, requiredText } from "@/server/http";
import { imageBytes, imageDataUrl } from "@/server/images";

// Posts I write: thoughts at /thoughts, projects at /projects. Drafts
// (publishedAt null) are mine alone; published ones are public. Each
// kind has its own links, and a post never changes kind.

// A column with its table's name on it. Drizzle drops the name from columns
// selected from a single table, and in a subquery a bare "id" is the wrong one.
const full = (column: Column) => sql`${column}`;
// The ids of the pictures on a post or an update, in order.
const picturesOn = (key: Column, owner: Column) =>
  sql<number[]>`(select json_group_array(${full(t.postPictures.id)} order by ${full(t.postPictures.position)}) from ${t.postPictures} where ${full(key)} = ${full(owner)})`.mapWith(
    (ids: string) => JSON.parse(ids) as number[],
  );

// (posts.image isn't used any more: see db/schema.ts)
const { image: _image, ...columns } = getTableColumns(t.posts);
// lastUpdateAt: when the newest update went up, if there is one
const lastUpdateAt = sql<string | null>`(select max(${full(t.postUpdates.createdAt)}) from ${t.postUpdates} where ${full(t.postUpdates.postId)} = ${full(t.posts.id)})`;
const listed = {
  ...columns,
  pictures: picturesOn(t.postPictures.postId, t.posts.id),
  lastUpdateAt,
};
export type PostView = Omit<Post, "image"> & { pictures: number[]; lastUpdateAt: string | null };

export function listPosts(kind: PostKind, includeDrafts: boolean): PostView[] {
  return getDb()
    .select(listed)
    .from(t.posts)
    .where(and(eq(t.posts.kind, kind), includeDrafts ? undefined : isNotNull(t.posts.publishedAt)))
    // drafts first (newest edited), then the newest published, or the most
    // recently updated: a post with fresh news comes back to the top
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

// ---- pictures ----

// Keep a picture for a post or update that's still being written. Saving that
// attaches it; one left behind for a week (a cancelled edit) is thrown away.
export function addPicture(value: unknown) {
  const image = imageDataUrl(value, "pictures must be png, jpeg, gif, webp or avif, and not too big");
  const pictures = t.postPictures;
  getDb()
    .delete(pictures)
    .where(and(isNull(pictures.postId), isNull(pictures.updateId), sql`${pictures.createdAt} < datetime('now', '-7 days')`))
    .run();
  return getDb().insert(pictures).values({ image }).returning({ id: pictures.id }).get();
}

// A picture's bytes, type, and whether the post it's on is published.
export function pictureBytes(id: number): { mime: string; bytes: Buffer; published: boolean } | null {
  const row = getDb()
    .select({ image: t.postPictures.image, publishedAt: t.posts.publishedAt })
    .from(t.postPictures)
    .leftJoin(t.postUpdates, eq(t.postUpdates.id, t.postPictures.updateId))
    .leftJoin(t.posts, or(eq(t.posts.id, t.postPictures.postId), eq(t.posts.id, t.postUpdates.postId)))
    .where(eq(t.postPictures.id, id))
    .get();
  const image = row && imageBytes(row.image);
  return image ? { ...image, published: row.publishedAt !== null } : null;
}

// Picture ids from a request, in order; undefined leaves them as they are.
function pictureIds(value: unknown): number[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every(id => Number.isSafeInteger(id)) || new Set(value).size !== value.length) {
    throw new HttpError(400, "expected pictures to be a list of picture ids");
  }
  if (value.length > MAX_PICTURES) throw new HttpError(400, `${MAX_PICTURES} pictures at most`);
  return value;
}

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

// Make `ids` the pictures on a post or an update: attach the new ones, put
// them in order, and delete the ones that were taken off.
function setPictures(tx: Tx, on: { postId: number } | { updateId: number }, ids: number[] | undefined) {
  if (!ids) return;
  const pictures = t.postPictures;
  const mine = "postId" in on ? eq(pictures.postId, on.postId) : eq(pictures.updateId, on.updateId);
  for (const { id } of tx.select({ id: pictures.id }).from(pictures).where(mine).all()) {
    if (!ids.includes(id)) tx.delete(pictures).where(eq(pictures.id, id)).run();
  }
  ids.forEach((id, position) => {
    const free = and(isNull(pictures.postId), isNull(pictures.updateId));
    const { changes } = tx.update(pictures).set({ ...on, position }).where(and(eq(pictures.id, id), or(mine, free))).run();
    if (!changes) throw new HttpError(400, "one of those pictures is gone: take it off and add it again");
  });
}

function fields(kind: PostKind, data: Record<string, unknown>) {
  const title = requiredText(data.title, 200, "a title");
  const body = optionalText(data.body, 200_000) ?? "";
  const slug = slugify(optionalText(data.slug, 120) ?? "") || slugify(title);
  if (!slug) throw new HttpError(400, "the link needs at least one letter or number");
  // /thoughts/new and /projects/new are the writing pages
  if (slug === "new") throw new HttpError(400, "the link can’t be just “new”");
  if (typeof data.published !== "boolean") throw new HttpError(400, "expected published to be true or false");

  // only projects have these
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
  return { title, body, slug, status, link, published: data.published };
}

function checkSlug(kind: PostKind, slug: string, exceptId?: number) {
  const other = getDb()
    .select({ id: t.posts.id })
    .from(t.posts)
    .where(and(eq(t.posts.kind, kind), eq(t.posts.slug, slug), exceptId ? ne(t.posts.id, exceptId) : undefined))
    .get();
  if (other) throw new HttpError(409, `another ${kind} already uses ${POST_PLACES[kind].path}/${slug}`);
}

export function createPost(data: Record<string, unknown>) {
  if (!POST_KINDS.includes(data.kind as PostKind)) throw new HttpError(400, "expected kind to be thought or project");
  const kind = data.kind as PostKind;
  const { published, ...post } = fields(kind, data);
  const pictures = pictureIds(data.pictures);
  checkSlug(kind, post.slug);
  return getDb().transaction(tx => {
    const { id, ...saved } = tx
      .insert(t.posts)
      .values({ kind, ...post, publishedAt: published ? sql`datetime('now')` : null })
      .returning({ id: t.posts.id, kind: t.posts.kind, slug: t.posts.slug })
      .get();
    setPictures(tx, { postId: id }, pictures);
    return saved;
  });
}

export function updatePost(id: number, data: Record<string, unknown>) {
  const was = getDb().select({ kind: t.posts.kind }).from(t.posts).where(eq(t.posts.id, id)).get();
  if (!was) throw notFound();
  const { published, ...post } = fields(was.kind, data);
  const pictures = pictureIds(data.pictures);
  checkSlug(was.kind, post.slug, id);
  return getDb().transaction(tx => {
    const row = tx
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
    setPictures(tx, { postId: id }, pictures);
    return row;
  });
}

export function deletePost(id: number) {
  getDb().transaction(tx => {
    for (const update of tx.select({ id: t.postUpdates.id }).from(t.postUpdates).where(eq(t.postUpdates.postId, id)).all()) {
      setPictures(tx, { updateId: update.id }, []);
    }
    setPictures(tx, { postId: id }, []);
    tx.delete(t.postUpdates).where(eq(t.postUpdates.postId, id)).run();
    if (!tx.delete(t.posts).where(eq(t.posts.id, id)).run().changes) throw notFound();
  });
}

// ---- updates on a post, newest first ----

export type UpdateView = Omit<PostUpdate, "image"> & { pictures: number[] };
const { image: _updateImage, ...updateColumns } = getTableColumns(t.postUpdates);
const updateListed = { ...updateColumns, pictures: picturesOn(t.postPictures.updateId, t.postUpdates.id) };

export function listUpdates(postId: number): UpdateView[] {
  return getDb()
    .select(updateListed)
    .from(t.postUpdates)
    .where(eq(t.postUpdates.postId, postId))
    .orderBy(desc(t.postUpdates.createdAt), desc(t.postUpdates.id))
    .all();
}

// An update needs words or a picture.
function updateFields(data: Record<string, unknown>, had: number[] = []) {
  const body = optionalText(data.body, 50_000) ?? "";
  const pictures = pictureIds(data.pictures);
  if (!body && !(pictures ?? had).length) throw new HttpError(400, "an update needs some words or a picture");
  return { body, pictures };
}

export function addUpdate(postId: number, data: Record<string, unknown>) {
  if (!getDb().select({ id: t.posts.id }).from(t.posts).where(eq(t.posts.id, postId)).get()) throw notFound();
  const { body, pictures } = updateFields(data);
  return getDb().transaction(tx => {
    const saved = tx.insert(t.postUpdates).values({ postId, body }).returning({ id: t.postUpdates.id }).get();
    setPictures(tx, { updateId: saved.id }, pictures);
    return saved;
  });
}

export function editUpdate(id: number, data: Record<string, unknown>) {
  const had = getDb().select({ pictures: updateListed.pictures }).from(t.postUpdates).where(eq(t.postUpdates.id, id)).get();
  if (!had) throw notFound();
  const { body, pictures } = updateFields(data, had.pictures);
  getDb().transaction(tx => {
    tx.update(t.postUpdates).set({ body, updatedAt: sql`datetime('now')` }).where(eq(t.postUpdates.id, id)).run();
    setPictures(tx, { updateId: id }, pictures);
  });
}

export function deleteUpdate(id: number) {
  getDb().transaction(tx => {
    setPictures(tx, { updateId: id }, []);
    if (!tx.delete(t.postUpdates).where(eq(t.postUpdates.id, id)).run().changes) throw notFound();
  });
}
