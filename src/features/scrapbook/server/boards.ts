import "server-only";
import { cookies } from "next/headers";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { Board } from "@/db/schema";
import { slugify } from "@/lib/slug";
import type { Access, BoardSummary, Visibility } from "@/lib/types";
import { requireOwner, safeEqual, viewer } from "@/server/auth";
import { HttpError, notFound } from "@/server/http";

// Who can do what on a board:
//   owner                          everything
//   anyone, public board           view, add, move and remove items
//   friend link, friends board     view only
//   share link, non-public board   view only (that one board)
//   anyone else                    nothing (looks like the board doesn't exist)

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

// The public board at /scrapbook. Each board also keeps its slug URL.
export function mainBoard(): Board | undefined {
  return getDb().select().from(t.boards).where(eq(t.boards.isDefault, true)).get();
}

export function makeMain(id: number): Board {
  return getDb().transaction(tx => {
    const board = tx.select().from(t.boards).where(eq(t.boards.id, id)).get();
    if (!board) throw notFound();
    if (board.visibility !== "public") throw new HttpError(400, "only a public board can be main");
    tx.update(t.boards).set({ isDefault: false }).where(eq(t.boards.isDefault, true)).run();
    return tx.update(t.boards).set({ isDefault: true }).where(eq(t.boards.id, id)).returning().get()!;
  });
}

export function boardById(id: number | null): Board | undefined {
  if (id == null) return undefined;
  return getDb().select().from(t.boards).where(eq(t.boards.id, id)).get();
}

// For routes: the board and the caller's access to it, or a 404 if they can't
// see it (a 403 if `edit` and they can only look).
export async function visibleBoard(board: Board | undefined, { edit = false } = {}) {
  if (!board) throw notFound();
  const access = await accessTo(board);
  if (!access.view) throw notFound();
  if (edit && !access.edit) throw new HttpError(403, "this board is view-only");
  return { board, access };
}

// For the owner's board routes: the board, or 401/404.
export async function ownedBoard(slug: string): Promise<Board> {
  await requireOwner();
  const board = findBoard(slug);
  if (!board) throw notFound();
  return board;
}

// Boards the switcher lists: all of them for the owner, public and friends
// boards for a friend, public ones otherwise.
export async function listBoards(): Promise<Board[]> {
  const query = getDb().select().from(t.boards).orderBy(desc(t.boards.isDefault), asc(t.boards.id));
  const who = await viewer();
  if (who === "owner") return query.all();
  const shown: Visibility[] = who === "friend" ? ["public", "friends"] : ["public"];
  return query.where(inArray(t.boards.visibility, shown)).all();
}

// A url-safe slug from a title, unique among boards. "main" stays reserved.
function makeSlug(title: string): string {
  let base = slugify(title, 40);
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

export function createBoard(title: string, visibility: Visibility): Board {
  return getDb().insert(t.boards).values({ slug: makeSlug(title), title, visibility }).returning().get();
}

export function updateBoard(id: number, changes: Partial<Pick<Board, "title" | "visibility" | "shareToken">>): Board {
  return getDb().update(t.boards).set(changes).where(eq(t.boards.id, id)).returning().get()!;
}

export function boardByShareToken(token: string): Board | undefined {
  if (!token) return undefined;
  return getDb().select().from(t.boards).where(eq(t.boards.shareToken, token)).get();
}

export function deleteBoard(board: Board) {
  if (board.isDefault) throw new HttpError(400, "the main scrapbook can't be deleted");
  getDb().transaction(tx => {
    tx.delete(t.scrapbook).where(eq(t.scrapbook.boardId, board.id)).run();
    tx.delete(t.boards).where(eq(t.boards.id, board.id)).run();
  });
}
