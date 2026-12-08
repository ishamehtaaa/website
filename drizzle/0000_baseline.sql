-- Baseline: the schema as it stood before the move to Next.js. IF NOT EXISTS
-- (hand-added) makes this a no-op on the existing production database and a
-- normal create on a fresh one.
CREATE TABLE IF NOT EXISTS `boards` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`visibility` text DEFAULT 'public' NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `boards_slug_unique` ON `boards` (`slug`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bookshelf` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`author` text,
	`url` text,
	`category` text DEFAULT 'other' NOT NULL,
	`medium` text,
	`love` integer DEFAULT 0 NOT NULL,
	`favorite` integer DEFAULT false NOT NULL,
	`tags` text,
	`reading_time` integer,
	`writeup` text,
	`status` text DEFAULT 'read' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `counter` (
	`id` integer PRIMARY KEY NOT NULL,
	`visits` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `guestbook` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`message` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `scrapbook` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text DEFAULT 'note' NOT NULL,
	`content` text NOT NULL,
	`caption` text,
	`x` real DEFAULT 40 NOT NULL,
	`y` real DEFAULT 40 NOT NULL,
	`rotation` real DEFAULT 0 NOT NULL,
	`scale` real DEFAULT 1 NOT NULL,
	`z` integer DEFAULT 0 NOT NULL,
	`mx` real,
	`my` real,
	`mscale` real,
	`board_id` integer,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`board_id`) REFERENCES `boards`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_scrapbook_board` ON `scrapbook` (`board_id`);--> statement-breakpoint
INSERT OR IGNORE INTO `counter` (`id`, `visits`) VALUES (1, 0);--> statement-breakpoint
INSERT INTO `boards` (`slug`, `title`, `visibility`, `is_default`)
  SELECT 'main', 'scrapbook', 'public', 1
  WHERE NOT EXISTS (SELECT 1 FROM `boards` WHERE `is_default` = 1);--> statement-breakpoint
UPDATE `scrapbook` SET `board_id` = (SELECT `id` FROM `boards` WHERE `is_default` = 1) WHERE `board_id` IS NULL;
