CREATE TABLE `money_documents` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `money_friends` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `money_friends_name_unique` ON `money_friends` (`name`);--> statement-breakpoint
CREATE TABLE `money_splits` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`transaction_id` integer NOT NULL,
	`friend_id` integer NOT NULL,
	`amount` integer NOT NULL,
	`settled_at` text,
	FOREIGN KEY (`transaction_id`) REFERENCES `money_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`friend_id`) REFERENCES `money_friends`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_money_split_tx_friend` ON `money_splits` (`transaction_id`,`friend_id`);--> statement-breakpoint
CREATE INDEX `idx_money_split_friend` ON `money_splits` (`friend_id`);--> statement-breakpoint
CREATE TABLE `money_transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`document_id` integer NOT NULL,
	`date` text NOT NULL,
	`description` text NOT NULL,
	`amount` integer NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `money_documents`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_money_tx_document` ON `money_transactions` (`document_id`);--> statement-breakpoint
CREATE INDEX `idx_money_tx_date` ON `money_transactions` (`date`);