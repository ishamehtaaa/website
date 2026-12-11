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

export type BoardSummary = {
  slug: string;
  title: string;
  visibility: "public" | "friends" | "private";
  isDefault: boolean;
};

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
