CREATE TABLE `post_pictures` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`post_id` integer,
	`update_id` integer,
	`position` integer DEFAULT 0 NOT NULL,
	`image` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`update_id`) REFERENCES `post_updates`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_post_pictures_post` ON `post_pictures` (`post_id`,`position`);--> statement-breakpoint
CREATE INDEX `idx_post_pictures_update` ON `post_pictures` (`update_id`,`position`);--> statement-breakpoint
INSERT INTO `post_pictures` (`post_id`, `image`, `created_at`) SELECT `id`, `image`, `created_at` FROM `posts` WHERE `image` IS NOT NULL;--> statement-breakpoint
INSERT INTO `post_pictures` (`update_id`, `image`, `created_at`) SELECT `id`, `image`, `created_at` FROM `post_updates` WHERE `image` IS NOT NULL;
