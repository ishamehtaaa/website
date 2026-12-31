import "server-only";
import { and, asc, desc, eq, getTableColumns, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { ScrapItem } from "@/db/schema";
import { MAX_SCALE, MIN_SCALE, type Item, type ItemType, type TrashedItem } from "@/lib/types";
import { isHttpUrl } from "@/lib/url";
import { HttpError, notFound, numberIn, optionalText, requiredText } from "@/server/http";
import { cropKey, readCrop, renderCrop } from "./photo-crop";
import { imageDataUrl } from "@/server/images";

// Keep image data in SQLite until a photo is actually requested or cropped.
// Use the same projection for lists, trash and mutation results.
const { original: _original, content, ...columns } = getTableColumns(t.scrapbook);
const listed = {
  ...columns,
  content: sql<string>`case when ${columns.type} = 'image' then '' else ${content} end`,
};
type Listed = Omit<ScrapItem, "original">;

function toItem({ boardId, createdAt, deletedAt, ...item }: Listed): Item {
  if (item.type !== "image") return item;
  const version = item.crop ? `?crop=${cropKey(item.crop)}` : "";
  return { ...item, content: `/api/items/${item.id}/image${version}` };
}

export function listItems(boardId: number): Item[] {
  return getDb()
    .select(listed)
    .from(t.scrapbook)
    .where(and(eq(t.scrapbook.boardId, boardId), isNull(t.scrapbook.deletedAt)))
    .orderBy(asc(t.scrapbook.z), asc(t.scrapbook.id))
    .all()
    .map(toItem);
}

// An item on a board, or with `trashed`, one that may be in the trash.
export function findItem(id: number, { trashed = false } = {}): Listed | undefined {
  return getDb()
    .select(listed)
    .from(t.scrapbook)
    .where(and(eq(t.scrapbook.id, id), trashed ? undefined : isNull(t.scrapbook.deletedAt)))
    .get();
}

export function photoData(id: number, original: boolean) {
  const image = original ? sql<string>`coalesce(${t.scrapbook.original}, ${content})` : content;
  return getDb().select({ image }).from(t.scrapbook)
    .where(and(eq(t.scrapbook.id, id), eq(t.scrapbook.type, "image"))).get()?.image ?? null;
}

// How much visitors can fill the scrapbook up to: every board and the trash
// together, since it's all one database on one disk. I can still add past it.
const maxBytes = () => (Number(process.env.SCRAPBOOK_MAX_MB) || 500) * 1_000_000;

function checkRoom(content: string) {
  // octet_length answers from each row's header, without reading the photos
  const { used } = getDb()
    .select({ used: sql<number>`coalesce(sum(octet_length(${t.scrapbook.content}) + coalesce(octet_length(${t.scrapbook.original}), 0)), 0)` })
    .from(t.scrapbook)
    .get()!;
  if (used + Buffer.byteLength(content) > maxBytes()) throw new HttpError(507, "the scrapbook is full right now");
}

// Positions are kept on the board and within reason, so one bad request can't
// fling an item (or the board's size) off into the millions.
const coord = (v: unknown) => numberIn(v, 0, 20_000, "position");
const scale = (v: unknown) => numberIn(v, MIN_SCALE, MAX_SCALE, "scale");
const rotation = (v: unknown) => numberIn(v, -45, 45, "rotation");
const has = (body: Record<string, unknown>, k: string) => body[k] != null;

// `capped`: only if there's room (see checkRoom).
export function createItem(boardId: number, body: Record<string, unknown>, { capped }: { capped: boolean }): Item {
  const type: ItemType = body.type === "image" || body.type === "link" ? body.type : "note";
  const content = type === "image"
    ? imageDataUrl(body.content, "photos must be png, jpeg, gif, webp or avif")
    : itemText(type, body.content);
  if (capped) checkRoom(content);

  const db = getDb();
  const top = db
    .select({ z: sql<number>`coalesce(max(${t.scrapbook.z}), 0) + 1` })
    .from(t.scrapbook)
    .where(eq(t.scrapbook.boardId, boardId))
    .get()!.z;

  const row = db
    .insert(t.scrapbook)
    .values({
      boardId,
      type,
      content,
      caption: optionalText(body.caption, 200),
      ...placement(body),
      z: top,
    })
    .returning(listed)
    .get();
  return toItem(row);
}

function itemText(type: ItemType, value: unknown) {
  if (type === "image") throw new HttpError(400, "a photo can't be swapped");
  const text = requiredText(value, 2000, "content");
  if (type === "link" && !isHttpUrl(text)) throw new HttpError(400, "links must start with http:// or https://");
  return text;
}

// Move/resize/restack. Desktop sends x/y/scale, phones send mx/my/mscale, so
// each layout leaves the other alone.
function placement(body: Record<string, unknown>) {
  const changes: Partial<ScrapItem> = {};
  if (has(body, "x")) changes.x = coord(body.x);
  if (has(body, "y")) changes.y = coord(body.y);
  if (has(body, "scale")) changes.scale = scale(body.scale);
  if (has(body, "mx")) changes.mx = coord(body.mx);
  if (has(body, "my")) changes.my = coord(body.my);
  if (has(body, "mscale")) changes.mscale = scale(body.mscale);
  if (has(body, "rotation")) changes.rotation = rotation(body.rotation);
  return changes;
}

// Validate the entire patch before writing any part of it. Visitors can
// rearrange a public board, but only its owner can change the contents.
export async function updateItem(item: Listed, body: Record<string, unknown>, owner: boolean) {
  const changes = placement(body);
  if (has(body, "z")) changes.z = Math.round(numberIn(body.z, 0, 1_000_000, "z"));
  const editing = body.content !== undefined || body.caption !== undefined || body.crop !== undefined;
  if (editing && !owner) throw new HttpError(401, "log in first");
  if (body.content !== undefined) changes.content = itemText(item.type, body.content);
  if (body.caption !== undefined) changes.caption = optionalText(body.caption, 200);
  if (body.crop !== undefined) {
    if (item.type !== "image") throw new HttpError(400, "only photos can be cropped");
    const crop = readCrop(body.crop);
    if (cropKey(crop) !== cropKey(item.crop)) {
      const original = photoData(item.id, true);
      if (!original) throw notFound();
      changes.crop = crop;
      changes.original = crop ? original : null;
      changes.content = crop ? await renderCrop(original, crop) : original;
    }
  }
  if (!Object.keys(changes).length) return editing ? toItem(item) : null;
  const query = getDb().update(t.scrapbook).set(changes)
    .where(and(eq(t.scrapbook.id, item.id), isNull(t.scrapbook.deletedAt)));
  if (!editing) {
    query.run();
    return null;
  }
  const saved = query.returning(listed).get();
  if (!saved) throw notFound();
  return toItem(saved);
}

// ---- the trash: what's been removed, kept until I put it back or empty it ----

export function trashItem(id: number) {
  getDb().update(t.scrapbook).set({ deletedAt: sql`datetime('now')` }).where(eq(t.scrapbook.id, id)).run();
}

const inTrash = (boardId: number) => and(eq(t.scrapbook.boardId, boardId), isNotNull(t.scrapbook.deletedAt));

export function listTrash(boardId: number): TrashedItem[] {
  return getDb()
    .select(listed)
    .from(t.scrapbook)
    .where(inTrash(boardId))
    .orderBy(desc(t.scrapbook.deletedAt), desc(t.scrapbook.id))
    .all()
    .map(row => ({ ...toItem(row), deletedAt: row.deletedAt! }));
}

// Back where it was: one item, or everything in the board's trash.
export function putBack(boardId: number, id?: number): Item[] {
  const rows = getDb()
    .update(t.scrapbook)
    .set({ deletedAt: null })
    .where(and(inTrash(boardId), id === undefined ? undefined : eq(t.scrapbook.id, id)))
    .returning(listed)
    .all();
  if (id !== undefined && !rows.length) throw notFound();
  return rows.map(toItem);
}

export function emptyTrash(boardId: number) {
  getDb().delete(t.scrapbook).where(inTrash(boardId)).run();
}
