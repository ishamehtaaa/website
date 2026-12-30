CREATE TABLE `home_listings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`source_id` text NOT NULL,
	`url` text NOT NULL,
	`title` text NOT NULL,
	`price` integer,
	`beds` real,
	`baths` real,
	`sqft` integer,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`area` text NOT NULL,
	`available_on` text,
	`features` text NOT NULL,
	`photos` text NOT NULL,
	`body` text NOT NULL,
	`complete` integer NOT NULL,
	`open_tries` integer DEFAULT 0 NOT NULL,
	`photo_score` real,
	`photo_best` text,
	`photo_note` text,
	`photo_tries` integer DEFAULT 0 NOT NULL,
	`photo_at` text,
	`mark` text,
	`first_seen` text NOT NULL,
	`last_seen` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_home_listing` ON `home_listings` (`source`,`source_id`);--> statement-breakpoint
CREATE TABLE `home_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`body` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `home_sources` (
	`source` text PRIMARY KEY NOT NULL,
	`checked_at` text,
	`ok_at` text,
	`error` text,
	`wait_until` text
);
