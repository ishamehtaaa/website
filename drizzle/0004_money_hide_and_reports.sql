ALTER TABLE `money_friends` ADD `share_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `money_friends_share_token_unique` ON `money_friends` (`share_token`);--> statement-breakpoint
ALTER TABLE `money_transactions` ADD `hidden` integer DEFAULT false NOT NULL;