import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { ScrapItem } from "@/db/schema";
import { MAX_SCALE, MIN_SCALE, type Item, type ItemType } from "@/lib/types";
import { HttpError, isHttpUrl, numberIn, optionalText, requiredText } from "./http";

// Photos are stored as data URLs but sent to the page as their own cacheable URL.
export function toItem(row: ScrapItem): Item {
  return {
    id: row.id,
    type: row.type,
    content: row.type === "image" ? `/api/items/${row.id}/image` : row.content,
    caption: row.caption,
    // older rows can sit in negative space, out of scrolling reach
    x: Math.max(0, row.x),
    y: Math.max(0, row.y),
    rotation: row.rotation,
    scale: row.scale,
    z: row.z,
    mx: row.mx == null ? null : Math.max(0, row.mx),
    my: row.my == null ? null : Math.max(0, row.my),
    mscale: row.mscale,
  };
}

export function listItems(boardId: number): Item[] {
  return getDb()
    .select()
    .from(t.scrapbook)
    .where(eq(t.scrapbook.boardId, boardId))
    .orderBy(asc(t.scrapbook.z), asc(t.scrapbook.id))
    .all()
    .map(toItem);
}

export function findItem(id: number): ScrapItem | undefined {
  return getDb().select().from(t.scrapbook).where(eq(t.scrapbook.id, id)).get();
}

// Only plain raster images: an SVG or HTML "photo" served from this origin
// could run script with the owner's session.
const IMAGE_DATA_URL = /^data:image\/(png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_CHARS = 6_000_000;

// Positions are kept on the board and within reason, so one bad request can't
// fling an item (or the board's size) off into the millions.
const coord = (v: unknown) => numberIn(v, 0, 20_000, "position");
const scale = (v: unknown) => numberIn(v, MIN_SCALE, MAX_SCALE, "scale");
const rotation = (v: unknown) => numberIn(v, -45, 45, "rotation");
const has = (body: Record<string, unknown>, k: string) => body[k] != null;

export function createItem(boardId: number, body: Record<string, unknown>): Item {
  const type: ItemType = body.type === "image" || body.type === "link" ? body.type : "note";
  let content: string;
  if (type === "image") {
    content = String(body.content || "").replace(/\s+/g, "");
    if (content.length > MAX_IMAGE_CHARS || !IMAGE_DATA_URL.test(content)) {
      throw new HttpError(400, "photos must be png, jpeg, gif, webp or avif");
    }
  } else {
    content = requiredText(body.content, 2000, "content");
    if (type === "link" && !isHttpUrl(content)) throw new HttpError(400, "links must start with http:// or https://");
  }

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

export function deleteItem(id: number) {
  getDb().delete(t.scrapbook).where(eq(t.scrapbook.id, id)).run();
}

export function deleteBoardAndItems(boardId: number) {
  getDb().transaction(tx => {
    tx.delete(t.scrapbook).where(eq(t.scrapbook.boardId, boardId)).run();
    tx.delete(t.boards).where(and(eq(t.boards.id, boardId), eq(t.boards.isDefault, false))).run();
  });
}

// The bytes and type of a stored photo, or null if it isn't a valid image.
export function imageBytes(row: ScrapItem): { mime: string; bytes: Buffer } | null {
  const m = /^data:(image\/(?:png|jpeg|gif|webp|avif));base64,([\s\S]*)$/.exec(row.content);
  if (row.type !== "image" || !m) return null;
  return { mime: m[1], bytes: Buffer.from(m[2], "base64") };
}
