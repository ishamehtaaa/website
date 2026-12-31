import "server-only";
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { ScrapItem } from "@/db/schema";
import { MAX_SCALE, MIN_SCALE, type Item, type ItemType, type TrashedItem } from "@/lib/types";
import { isHttpUrl } from "@/lib/url";
import { HttpError, notFound, numberIn, optionalText, requiredText } from "./http";
import { cropKey, readCrop, renderCrop } from "./photo-crop";
import { imageDataUrl } from "./images";

// Photos are stored as data URLs but sent to the page as their own cacheable URL.
function toItem({ boardId, createdAt, deletedAt, original, ...item }: ScrapItem): Item {
  if (item.type !== "image") return item;
  const version = item.crop ? `?crop=${cropKey(item.crop)}` : "";
  return { ...item, content: `/api/items/${item.id}/image${version}` };
}

export function listItems(boardId: number): Item[] {
  return getDb()
    .select()
    .from(t.scrapbook)
    .where(and(eq(t.scrapbook.boardId, boardId), isNull(t.scrapbook.deletedAt)))
    .orderBy(asc(t.scrapbook.z), asc(t.scrapbook.id))
    .all()
    .map(toItem);
}

// An item on a board, or with `trashed`, one that may be in the trash.
export function findItem(id: number, { trashed = false } = {}): ScrapItem | undefined {
  return getDb()
    .select()
    .from(t.scrapbook)
    .where(and(eq(t.scrapbook.id, id), trashed ? undefined : isNull(t.scrapbook.deletedAt)))
    .get();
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
  let content: string;
  if (type === "image") {
    content = imageDataUrl(body.content, "photos must be png, jpeg, gif, webp or avif");
  } else {
    content = requiredText(body.content, 2000, "content");
    if (type === "link" && !isHttpUrl(content)) throw new HttpError(400, "links must start with http:// or https://");
  }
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
      x: has(body, "x") ? coord(body.x) : 40,
      y: has(body, "y") ? coord(body.y) : 40,
      rotation: has(body, "rotation") ? rotation(body.rotation) : 0,
      scale: has(body, "scale") ? scale(body.scale) : 1,
      z: top,
      mx: has(body, "mx") ? coord(body.mx) : null,
      my: has(body, "my") ? coord(body.my) : null,
      mscale: has(body, "mscale") ? scale(body.mscale) : null,
    })
    .returning()
    .get();
  return toItem(row);
}

// What it says: a note's words, a link's address, a photo's or link's caption.
export async function editItem(item: ScrapItem, body: Record<string, unknown>) {
  const changes: Partial<ScrapItem> = {};
  if (body.content !== undefined) {
    if (item.type === "image") throw new HttpError(400, "a photo can't be swapped");
    changes.content = requiredText(body.content, 2000, "content");
    if (item.type === "link" && !isHttpUrl(changes.content)) throw new HttpError(400, "links must start with http:// or https://");
  }
  if (body.caption !== undefined) changes.caption = optionalText(body.caption, 200);
  if (body.crop !== undefined) {
    if (item.type !== "image") throw new HttpError(400, "only photos can be cropped");
    const crop = readCrop(body.crop);
    if (cropKey(crop) !== cropKey(item.crop)) {
      const original = item.original ?? item.content;
      changes.crop = crop;
      changes.original = crop ? original : null;
      changes.content = crop ? await renderCrop(original, crop) : original;
    }
  }
  if (!Object.keys(changes).length) return toItem(item);
  const saved = getDb().update(t.scrapbook).set(changes)
    .where(and(eq(t.scrapbook.id, item.id), isNull(t.scrapbook.deletedAt))).returning().get();
  if (!saved) throw notFound();
  return toItem(saved);
}

// Move/resize/restack. Desktop sends x/y/scale, phones send mx/my/mscale, so
// each layout leaves the other alone.
export function updateItem(id: number, body: Record<string, unknown>) {
  const changes: Partial<ScrapItem> = {};
  if (has(body, "x")) changes.x = coord(body.x);
  if (has(body, "y")) changes.y = coord(body.y);
  if (has(body, "scale")) changes.scale = scale(body.scale);
  if (has(body, "mx")) changes.mx = coord(body.mx);
  if (has(body, "my")) changes.my = coord(body.my);
  if (has(body, "mscale")) changes.mscale = scale(body.mscale);
  if (has(body, "rotation")) changes.rotation = rotation(body.rotation);
  if (has(body, "z")) changes.z = Math.round(numberIn(body.z, 0, 1_000_000, "z"));
  if (Object.keys(changes).length) {
    getDb().update(t.scrapbook).set(changes).where(eq(t.scrapbook.id, id)).run();
  }
}

// ---- the trash: what's been removed, kept until I put it back or empty it ----

export function trashItem(id: number) {
  getDb().update(t.scrapbook).set({ deletedAt: sql`datetime('now')` }).where(eq(t.scrapbook.id, id)).run();
}

const inTrash = (boardId: number) => and(eq(t.scrapbook.boardId, boardId), isNotNull(t.scrapbook.deletedAt));

export function listTrash(boardId: number): TrashedItem[] {
  return getDb()
    .select()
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
    .returning()
    .all();
  if (id !== undefined && !rows.length) throw notFound();
  return rows.map(toItem);
}

export function emptyTrash(boardId: number) {
  getDb().delete(t.scrapbook).where(inTrash(boardId)).run();
}

export function deleteBoardAndItems(boardId: number) {
  getDb().transaction(tx => {
    tx.delete(t.scrapbook).where(eq(t.scrapbook.boardId, boardId)).run();
    tx.delete(t.boards).where(and(eq(t.boards.id, boardId), eq(t.boards.isDefault, false))).run();
  });
}
