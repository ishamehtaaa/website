CREATE TABLE `home_searches` (
	`query` text PRIMARY KEY NOT NULL,
	`used_at` text NOT NULL,
	`searched_at` text
);
--> statement-breakpoint
ALTER TABLE `home_listings` ADD `prints` text;