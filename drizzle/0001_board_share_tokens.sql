ALTER TABLE `boards` ADD `share_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `boards_share_token_unique` ON `boards` (`share_token`);