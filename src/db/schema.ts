import type { SheetNotes } from "../features/homes/lib/sheet.ts";
import type { Fact, Form } from "../features/homes/lib/reading.ts";
import type { GetBy } from "../features/homes/lib/trips.ts";
import type { Feature, From, HomeSettings } from "../features/homes/lib/types.ts";
import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { RecipeDetails } from "../features/recipes/lib/recipe-draft";
import { type PhotoCrop, POST_KINDS, PROJECT_STATUSES, VISIBILITIES } from "../lib/types";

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
  visibility: text("visibility", { enum: VISIBILITIES }).notNull().default("public"),
  // the current main board: always public, can't be deleted
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  // secret for a non-public board's view-only share link; null = not shared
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
    // Only cropped photos need a second copy. Never sent with the board.
    original: text("original"),
    crop: text("crop", { mode: "json" }).$type<PhotoCrop>(),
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
    // when it was removed: it's in the trash, for me to put back. null = on the board
    deletedAt: text("deleted_at"),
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

// ---- money (owner only): statements I upload, expenses I add by hand, and
// which ones I split with friends. Amounts are integer cents, positive =
// spent, negative = money in.

export const moneyDocuments = sqliteTable("money_documents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

export const moneyTransactions = sqliteTable(
  "money_transactions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // the statement it came from; null = added by hand
    documentId: integer("document_id").references(() => moneyDocuments.id),
    date: text("date").notNull(), // YYYY-MM-DD
    description: text("description").notNull(),
    amount: integer("amount").notNull(),
    // the statement's own line for it: [field, value] pairs, as the bank wrote them
    source: text("source", { mode: "json" }).$type<[string, string][]>(),
    // hidden from my list and totals (still in a friend's report if shared)
    hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
    // added by hand, a friend paid it: amount is my share, which I owe them
    // (a split of -amount). null = I paid.
    paidBy: integer("paid_by").references(() => moneyFriends.id),
  },
  t => [index("idx_money_tx_document").on(t.documentId), index("idx_money_tx_date").on(t.date)],
);

// people I split with: just names, nothing to do with the friend link
export const moneyFriends = sqliteTable("money_friends", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  // secret for their read-only report (/owed/<token>); null = no link
  shareToken: text("share_token").unique(),
  createdAt: createdAt(),
});

// a friend's share of a transaction: what they owe me for it (negative: what
// I owe them), until settled
export const moneySplits = sqliteTable(
  "money_splits",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    transactionId: integer("transaction_id")
      .notNull()
      .references(() => moneyTransactions.id),
    friendId: integer("friend_id")
      .notNull()
      .references(() => moneyFriends.id),
    amount: integer("amount").notNull(),
    settledAt: text("settled_at"),
    // the transfer that settled this, if linked: theirs to me (money in), or
    // mine to them (money out)
    paidWith: integer("paid_with").references(() => moneyTransactions.id),
  },
  t => [uniqueIndex("idx_money_split_tx_friend").on(t.transactionId, t.friendId), index("idx_money_split_friend").on(t.friendId)],
);

export type Board = typeof boards.$inferSelect;
export type ScrapItem = typeof scrapbook.$inferSelect;

export type RecipeLine = { position: number; kind: "heading" | "subheading" | "step"; text: string };

export const recipes = sqliteTable("recipes", {
  id: text("id").primaryKey().notNull(), // Instagram post ID or paste-UUID
  title: text("title").notNull(),
  sourceUrl: text("source_url").notNull(),
  details: text("details", { mode: "json" }).$type<RecipeDetails>(),
  lines: text("lines", { mode: "json" }).$type<RecipeLine[]>().notNull(),
  hasMethod: integer("has_method", { mode: "boolean" }).notNull(),
  servings: integer("servings"),
  archivedAt: text("archived_at"),
  revision: integer("revision").notNull().default(0),
});

export const ingredients = sqliteTable("ingredients", {
  id: integer("id").primaryKey(),
  name: text("name").notNull().unique(),
});

export const ingredientAliases = sqliteTable("ingredient_aliases", {
  name: text("name").primaryKey().notNull(),
  ingredientId: integer("ingredient_id").notNull().references(() => ingredients.id),
}, t => [index("idx_ingredient_alias_target").on(t.ingredientId)]);

export const recipeIngredients = sqliteTable("recipe_ingredients", {
  recipeId: text("recipe_id").notNull().references(() => recipes.id, { onDelete: "cascade" }),
  ingredientId: integer("ingredient_id").references(() => ingredients.id),
  position: integer("position").notNull(),
  line: text("line").notNull(),
  amount: real("amount"),
  amountMax: real("amount_max"),
  unit: text("unit"),
  description: text("description"),
}, t => [
  uniqueIndex("idx_recipe_ingredient_position").on(t.recipeId, t.position),
  index("idx_recipe_ingredient_lookup").on(t.ingredientId, t.recipeId),
]);

// ---- blog: posts I write on the site, thoughts or projects (see POST_KINDS).
// Body is plain text with a little markdown (see lib/markup.tsx).
export const posts = sqliteTable(
  "posts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    slug: text("slug").notNull(), // unique within its kind
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    // unused: pictures moved to post_pictures. Kept so the version before that
    // still runs on this database.
    image: text("image"),
    kind: text("kind", { enum: POST_KINDS }).notNull().default("thought"),
    // projects only: how it's going, and where it lives (repo, demo, paper)
    status: text("status", { enum: PROJECT_STATUSES }),
    link: text("link"),
    // null = draft, only I can see it
    publishedAt: text("published_at"),
    createdAt: createdAt(),
    updatedAt: text("updated_at").notNull().default(sql`(datetime('now'))`),
  },
  t => [index("idx_posts_published").on(t.publishedAt), uniqueIndex("idx_posts_kind_slug").on(t.kind, t.slug)],
);

export type Post = typeof posts.$inferSelect;

// Dated updates on a post, shown newest first under it. They're as public as
// their post. Deleting the post deletes them (features/posts/server/posts.ts).
export const postUpdates = sqliteTable(
  "post_updates",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    postId: integer("post_id")
      .notNull()
      .references(() => posts.id),
    body: text("body").notNull().default(""),
    // unused, like posts.image
    image: text("image"),
    createdAt: createdAt(),
    updatedAt: text("updated_at").notNull().default(sql`(datetime('now'))`),
  },
  t => [index("idx_post_updates_post").on(t.postId, t.createdAt)],
);

export type PostUpdate = typeof postUpdates.$inferSelect;

// The pictures on a post or on an update, in order. A picture belongs to one
// or the other, or to neither while the post it's for is still being written
// (see addPicture in features/posts/server/posts.ts).
export const postPictures = sqliteTable(
  "post_pictures",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    postId: integer("post_id").references(() => posts.id),
    updateId: integer("update_id").references(() => postUpdates.id),
    position: integer("position").notNull().default(0),
    // a data URL (served by /api/pictures/[id])
    image: text("image").notNull(),
    createdAt: createdAt(),
  },
  t => [index("idx_post_pictures_post").on(t.postId, t.position), index("idx_post_pictures_update").on(t.updateId, t.position)],
);

// ---- trip briefs (features/flights/server/briefs.ts): what to do in a place, made by Claude
// with web search. A place's guide is made once and shared by every trip
// there; each trip adds what's on during its dates and a day-by-day plan.
// Bodies are JSON (the shapes are in features/flights/server/briefs.ts). status: pending →
// working → ready | failed; `attempt_at` is when work last started, so a job
// a restart cut off can be picked up again.
export const travelGuides = sqliteTable("travel_guides", {
  code: text("code").primaryKey(), // IATA, as the scanner has it
  name: text("name").notNull(),
  status: text("status", { enum: ["pending", "working", "ready", "failed"] }).notNull().default("pending"),
  body: text("body"),
  error: text("error"),
  attemptAt: text("attempt_at"),
  madeAt: text("made_at"),
});

export const travelTripBriefs = sqliteTable(
  "travel_trip_briefs",
  {
    tripId: text("trip_id").notNull(),
    code: text("code").notNull(),
    // the trip's dates when this was made: new dates mean a new brief
    depart: text("depart").notNull(),
    returnOn: text("return_on").notNull(),
    status: text("status", { enum: ["pending", "working", "ready", "failed"] }).notNull().default("pending"),
    events: text("events"), // what's on during the dates (web search)
    itinerary: text("itinerary"), // day by day; redone when what it was made from changes
    // what the itinerary was made from (JSON; see Inputs in features/flights/server/briefs.ts)
    madeFor: text("made_for"),
    error: text("error"),
    attemptAt: text("attempt_at"),
    madeAt: text("made_at"),
    // when I last opened the page while it had no plan: it gets one then, even
    // if it isn't among the trip's cheapest places
    openedAt: text("opened_at"),
  },
  t => [uniqueIndex("idx_trip_brief").on(t.tripId, t.code)],
);

// how many guides and briefs were started each day, for the daily limit
export const travelBriefJobs = sqliteTable("travel_brief_jobs", {
  day: text("day").primaryKey(),
  started: integer("started").notNull(),
});

// What I want from a place: food, outdoors, neighbourhoods, slow. A place
// with no row gets the defaults (features/flights/server/briefs.ts).
export const travelPlacePrefs = sqliteTable("travel_place_prefs", {
  code: text("code").primaryKey(),
  interests: text("interests").notNull(), // JSON array
});

// My pto by calendar year, for /flights/settings. Days on trips aren't here:
// they're counted from the trips (the scanner's settings).
export const ptoYears = sqliteTable("pto_years", {
  year: integer("year").primaryKey(),
  allowance: real("allowance"), // days I get; null = not said yet
  other: real("other").notNull().default(0), // days used on things that aren't trips
  holidays: text("holidays", { mode: "json" }).$type<{ date: string; name: string }[]>(), // days work gives me; null = B.C.'s holidays
});

// ---- homes to rent (features/homes/server/homes.ts): what the listing sites have that could
// suit me. Times are ISO strings.
export const homeSettings = sqliteTable("home_settings", {
  id: integer("id").primaryKey(), // always 1
  body: text("body", { mode: "json" }).$type<Partial<HomeSettings>>().notNull(),
});

export const homeListings = sqliteTable(
  "home_listings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    source: text("source").$type<From>().notNull(),
    sourceId: text("source_id").notNull(),
    url: text("url").notNull(),
    title: text("title").notNull(),
    price: integer("price"),
    beds: real("beds"),
    baths: real("baths"),
    sqft: integer("sqft"),
    lat: real("lat").notNull(),
    lon: real("lon").notNull(),
    area: text("area").notNull(),
    availableOn: text("available_on"),
    features: text("features", { mode: "json" }).$type<Feature[]>().notNull(),
    photos: text("photos", { mode: "json" }).$type<string[]>().notNull(),
    body: text("body").notNull(),
    complete: integer("complete", { mode: "boolean" }).notNull(), // its own page has been read, or didn't need to be
    full: integer("full", { mode: "boolean" }).notNull().default(false), // `body` is all of it, off its own page
    form: text("form", { mode: "json" }).$type<Form>(), // what else the site's form says (features/homes/lib/reading.ts)
    answers: text("answers", { mode: "json" }).$type<{ of: string; facts: Fact[]; tries: number; at: string }>(), // what Claude made of what's unclear in it
    openTries: integer("open_tries").notNull().default(0),
    mark: text("mark", { enum: ["saved", "hidden"] }),
    been: integer("been", { mode: "boolean" }).notNull().default(false), // one of us went to see it
    firstSeen: text("first_seen").notNull(),
    lastSeen: text("last_seen").notNull(),
    prints: text("prints", { mode: "json" }).$type<string[]>(), // of its photos (features/homes/server/home-photos.ts)
    sheet: text("sheet", { mode: "json" }).$type<SheetNotes>(), // the rest of its row, when it's from the rental sheet
  },
  t => [uniqueIndex("idx_home_listing").on(t.source, t.sourceId)],
);

// Searches people made that reach past my settings, so they get looked for too.
export const homeSearches = sqliteTable("home_searches", {
  query: text("query").primaryKey(), // as in the page's address
  usedAt: text("used_at").notNull(),
  searchedAt: text("searched_at"),
});

// The searches I keep, by name. The page opens on the oldest, and there's always one.
export const homeKept = sqliteTable("home_kept", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  query: text("query").notNull(), // everything it's set to, as in the page's address
  searchedAt: text("searched_at"), // null until a check has looked for it
});

// Where the people who'd live there need to get to.
export const homePlaces = sqliteTable("home_places", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  who: text("who").notNull(),
  what: text("what").notNull(), // "work"
  place: text("place").notNull(), // as it was found: an address, a neighbourhood or a point
  lat: real("lat").notNull(),
  lon: real("lon").notNull(),
  by: text("by").$type<GetBy>().notNull(),
});

// How each site's last check went.
export const homeSources = sqliteTable("home_sources", {
  source: text("source").$type<From>().primaryKey(),
  checkedAt: text("checked_at"),
  okAt: text("ok_at"), // the last check that worked
  error: text("error"),
  waitUntil: text("wait_until"), // it turned us away: leave it alone until then
});
