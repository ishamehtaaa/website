import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Timestamps are SQLite's datetime('now'): UTC, "YYYY-MM-DD HH:MM:SS", no zone marker.
const createdAt = () =>
  text("created_at").notNull().default(sql`(datetime('now'))`);

export const counter = sqliteTable("counter", {
  id: integer("id").primaryKey(),
  visits: integer("visits").notNull().default(0),
});

export const guestbook = sqliteTable("guestbook", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  message: text("message").notNull(),
  createdAt: createdAt(),
});

export const boards = sqliteTable("boards", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  visibility: text("visibility", { enum: ["public", "friends", "private"] }).notNull().default("public"),
  // the original scrapbook: always public, can't be deleted
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  // secret for a private board's view-only share link; null = not shared
  shareToken: text("share_token").unique(),
  createdAt: createdAt(),
});

export const scrapbook = sqliteTable(
  "scrapbook",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    type: text("type", { enum: ["note", "image", "link"] }).notNull().default("note"),
    // note text, image data URL, or link URL
    content: text("content").notNull(),
    caption: text("caption"),
    x: real("x").notNull().default(40),
    y: real("y").notNull().default(40),
    rotation: real("rotation").notNull().default(0),
    scale: real("scale").notNull().default(1),
    z: integer("z").notNull().default(0),
    // phones arrange the same board separately; null = not placed on mobile yet
    mx: real("mx"),
    my: real("my"),
    mscale: real("mscale"),
    boardId: integer("board_id").references(() => boards.id),
    createdAt: createdAt(),
  },
  t => [index("idx_scrapbook_board").on(t.boardId)],
);

export const bookshelf = sqliteTable("bookshelf", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  author: text("author"),
  url: text("url"),
  category: text("category").notNull().default("other"),
  medium: text("medium"),
  love: integer("love").notNull().default(0),
  favorite: integer("favorite", { mode: "boolean" }).notNull().default(false),
  tags: text("tags"),
  readingTime: integer("reading_time"),
  writeup: text("writeup"),
  status: text("status", { enum: ["read", "queue"] }).notNull().default("read"),
  createdAt: createdAt(),
});

export type Board = typeof boards.$inferSelect;
export type ScrapItem = typeof scrapbook.$inferSelect;
export type BookEntry = typeof bookshelf.$inferSelect;
export type GuestbookEntry = typeof guestbook.$inferSelect;
