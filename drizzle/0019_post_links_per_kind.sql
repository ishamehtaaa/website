DROP INDEX `posts_slug_unique`;--> statement-breakpoint
DROP INDEX `idx_posts_kind`;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_posts_kind_slug` ON `posts` (`kind`,`slug`);