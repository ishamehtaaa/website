// Shapes the server hands to the browser. Shared by routes and components.

export type ItemType = "note" | "image" | "link";

export type Item = {
  id: number;
  type: ItemType;
  // note text, link URL, or (for photos) the URL the image is served from
  content: string;
  caption: string | null;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  z: number;
  // the phone layout; null until the item is placed on a phone
  mx: number | null;
  my: number | null;
  mscale: number | null;
};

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

// What the viewer may do on a board (see accessTo in server/boards.ts).
export type Access = { view: boolean; edit: boolean; owner: boolean };

export const BOOK_CATEGORIES = ["fiction", "nonfiction", "essay", "advice", "tech", "other"] as const;
export const BOOK_MEDIA = ["book", "article", "essay", "blog post", "paper", "other"] as const;

export type Book = {
  id: number;
  title: string;
  author: string | null;
  url: string | null;
  category: string;
  medium: string | null;
  love: number;
  favorite: boolean;
  tags: string | null;
  readingTime: number | null;
  writeup: string | null;
  status: "read" | "queue";
  createdAt: string;
};

export type GuestbookNote = { id: number; name: string; message: string; createdAt: string };

// What the add form can be prefilled with (share sheet, link lookup, draft).
export type BookDraft = Partial<Pick<Book, "title" | "author" | "url" | "medium" | "readingTime" | "status">>;

export const MIN_SCALE = 0.3;
export const MAX_SCALE = 4;
