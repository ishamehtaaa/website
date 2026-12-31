// Shapes the server hands to the browser. Shared by routes and components.

import type { bookshelf, moneyDocuments, moneyFriends, moneySplits, moneyTransactions, scrapbook } from "@/db/schema";

// Rows as the browser sees them. Type-only, so no server code ships with them.
export type PhotoCrop = { left: number; top: number; right: number; bottom: number; turns: number };
type ScrapRow = typeof scrapbook.$inferSelect;
export type ItemType = ScrapRow["type"];
// content is note text, a link URL, or (for photos) the URL the image is
// served from; mx/my/mscale are the phone layout, null until placed on a phone
export type Item = Omit<ScrapRow, "original" | "boardId" | "createdAt" | "deletedAt">;
// something removed from a board, and when
export type TrashedItem = Item & { deletedAt: string };

// public: anyone can look and add. friends: the friend link can look.
// private: just me, plus anyone holding the board's share link.
export const VISIBILITIES = ["public", "friends", "private"] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const isVisibility = (v: unknown): v is Visibility => VISIBILITIES.includes(v as Visibility);

export type BoardSummary = {
  slug: string;
  title: string;
  visibility: Visibility;
  isDefault: boolean;
};

// What the viewer may do on a board (see accessTo in features/scrapbook/server/boards.ts).
export type Access = { view: boolean; edit: boolean; owner: boolean };

export const BOOK_CATEGORIES = ["fiction", "nonfiction", "essay", "advice", "tech", "other"] as const;
export const BOOK_MEDIA = ["book", "article", "essay", "blog post", "paper", "other"] as const;

export type Book = typeof bookshelf.$inferSelect;

export type GuestbookNote = { id: number; name: string; message: string; createdAt: string };

// What the add form can be prefilled with (share sheet, link lookup, draft).
export type BookDraft = Partial<Pick<Book, "title" | "author" | "url" | "medium" | "readingTime" | "status">>;

export const MIN_SCALE = 0.3;
export const MAX_SCALE = 4;

export type { StatementRow } from "@/features/money/lib/statements";

// money: everything the /money page shows. Amounts are cents, positive = spent.
export type MoneyDocument = typeof moneyDocuments.$inferSelect;
export type MoneyTransaction = typeof moneyTransactions.$inferSelect;
export type MoneyFriend = Omit<typeof moneyFriends.$inferSelect, "createdAt">;
export type MoneySplit = typeof moneySplits.$inferSelect;
export type MoneyState = {
  documents: MoneyDocument[];
  transactions: MoneyTransaction[];
  friends: MoneyFriend[];
  splits: MoneySplit[];
};
// a share as the split dialog sends it
export type ShareInput = { friendId: number; amount: number };
// an expense added by hand: amount is what I spent, or with paidBy (a
// friend), my share of what they paid
export type ExpenseInput = { date: string; description: string; amount: number; paidBy: number | null };

// a friend's read-only report: what they owe me, and for what
// record: the statement's line for it, minus anything private (see friendSafe)
export type ReportLine = {
  date: string;
  description: string;
  total: number;
  // what they owe me for it; negative when they paid and it's my share I owe
  share: number;
  // they paid it (added by hand): total is my share
  theyPaid: boolean;
  record: [string, string][];
};
// what's been settled, under the transfer that settled it, when I linked one:
// theirs to me (fromThem) or mine to them; amount is what was sent
export type PaidBack = { transfer: { date: string; amount: number; fromThem: boolean } | null; lines: ReportLine[] };
export type FriendReport = { name: string; open: ReportLine[]; paidBack: PaidBack[] };

// Thoughts (/thoughts) and projects (/projects) are separate sections for
// separate readers: a post is one or the other for good, and neither section
// mentions the other. They share their code (features/posts)
// and a table. Projects also carry a status and an optional link.
export const POST_KINDS = ["thought", "project"] as const;
export type PostKind = (typeof POST_KINDS)[number];
export const PROJECT_STATUSES = ["ongoing", "paused", "done"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
// on one post, or on one update
export const MAX_PICTURES = 20;
// where each kind lives, and its own words for things
export const POST_PLACES: Record<PostKind, { path: string; plural: string; add: string; empty: string }> = {
  thought: { path: "/thoughts", plural: "thoughts", add: "+ write", empty: "nothing here yet" },
  project: { path: "/projects", plural: "projects", add: "+ project", empty: "no projects up yet" },
};
