import "server-only";
import { cookies } from "next/headers";
import { asc, eq, inArray } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { Board } from "@/db/schema";
import type { BoardSummary } from "@/lib/types";
import { safeEqual, viewer } from "./auth";
import { notFound } from "./http";

// Who can do what on a board:
//   owner                          everything
//   anyone, public board           view, add, move and remove items
//   friend link, friends board     view only
//   share link, non-public board   view only (that one board)
//   anyone else                    nothing (looks like the board doesn't exist)
export type Access = { view: boolean; edit: boolean; owner: boolean };

// Opening a share link stores its token in this cookie (one per board).
export const shareCookie = (boardId: number) => `sb_share_${boardId}`;

export async function accessTo(board: Board): Promise<Access> {
  const who = await viewer();
  if (who === "owner") return { view: true, edit: true, owner: true };
  if (board.visibility === "public") return { view: true, edit: true, owner: false };
  if (board.visibility === "friends" && who === "friend") return { view: true, edit: false, owner: false };
  const token = (await cookies()).get(shareCookie(board.id))?.value;
  const shared = !!token && !!board.shareToken && safeEqual(token, board.shareToken);
  return { view: shared, edit: false, owner: false };
}

export function findBoard(slug: string): Board | undefined {
  return getDb().select().from(t.boards).where(eq(t.boards.slug, slug)).get();
}

export function boardById(id: number | null): Board | undefined {
  if (id == null) return getDb().select().from(t.boards).where(eq(t.boards.isDefault, true)).get();
  return getDb().select().from(t.boards).where(eq(t.boards.id, id)).get();
}

// The board (and the caller's access to it), or a 404 if they can't see it.
export async function visibleBoard(board: Board | undefined) {
  if (!board) throw notFound();
  const access = await accessTo(board);
  if (!access.view) throw notFound();
  return { board, access };
}

// Boards the switcher lists: all of them for the owner, public and friends
// boards for a friend, public ones otherwise.
export async function listBoards(): Promise<Board[]> {
  const query = getDb().select().from(t.boards).orderBy(asc(t.boards.id));
  const who = await viewer();
  if (who === "owner") return query.all();
  const shown: Board["visibility"][] = who === "friend" ? ["public", "friends"] : ["public"];
  return query.where(inArray(t.boards.visibility, shown)).all();
}

export const VISIBILITIES: readonly Board["visibility"][] = ["public", "friends", "private"];
export const isVisibility = (v: unknown): v is Board["visibility"] => VISIBILITIES.includes(v as Board["visibility"]);

// A url-safe slug from a title, unique among boards. "main" stays reserved.
export function makeSlug(title: string): string {
  let base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  if (!base || base === "main") base = "board";
  let slug = base;
  for (let n = 2; findBoard(slug); n++) slug = `${base}-${n}`;
  return slug;
}

export const summary = (b: Board): BoardSummary => ({
  slug: b.slug,
  title: b.title,
  visibility: b.visibility,
  isDefault: b.isDefault,
});

export function createBoard(title: string, visibility: Board["visibility"]): Board {
  return getDb().insert(t.boards).values({ slug: makeSlug(title), title, visibility }).returning().get();
}

export function updateBoard(id: number, changes: Partial<Pick<Board, "title" | "visibility" | "shareToken">>): Board {
  return getDb().update(t.boards).set(changes).where(eq(t.boards.id, id)).returning().get()!;
}

export function boardByShareToken(token: string): Board | undefined {
  if (!token) return undefined;
  return getDb().select().from(t.boards).where(eq(t.boards.shareToken, token)).get();
}
