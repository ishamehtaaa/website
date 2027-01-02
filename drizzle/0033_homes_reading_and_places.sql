CREATE TABLE `home_places` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`who` text NOT NULL,
	`what` text NOT NULL,
	`place` text NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`by` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `home_listings` ADD `full` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `home_listings` ADD `form` text;--> statement-breakpoint
ALTER TABLE `home_listings` ADD `answers` text;