ALTER TABLE `posts` ADD `kind` text DEFAULT 'thought' NOT NULL;--> statement-breakpoint
ALTER TABLE `posts` ADD `status` text;--> statement-breakpoint
ALTER TABLE `posts` ADD `link` text;--> statement-breakpoint
CREATE INDEX `idx_posts_kind` ON `posts` (`kind`);