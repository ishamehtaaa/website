-- Transactions can be added by hand (no statement), and a friend can have
-- paid one. SQLite can't drop a NOT NULL, so the table is rebuilt.
-- Migrations run in one transaction, where foreign_keys can't be switched
-- off, so money_splits (which points at transactions) is rebuilt with it,
-- pointing at the new table; renaming that table carries the reference along.
CREATE TABLE `__new_money_transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`document_id` integer,
	`date` text NOT NULL,
	`description` text NOT NULL,
	`amount` integer NOT NULL,
	`source` text,
	`hidden` integer DEFAULT false NOT NULL,
	`paid_by` integer,
	FOREIGN KEY (`document_id`) REFERENCES `money_documents`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`paid_by`) REFERENCES `money_friends`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_money_transactions`("id", "document_id", "date", "description", "amount", "source", "hidden") SELECT "id", "document_id", "date", "description", "amount", "source", "hidden" FROM `money_transactions`;--> statement-breakpoint
CREATE TABLE `__new_money_splits` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`transaction_id` integer NOT NULL,
	`friend_id` integer NOT NULL,
	`amount` integer NOT NULL,
	`settled_at` text,
	`paid_with` integer,
	FOREIGN KEY (`transaction_id`) REFERENCES `__new_money_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`friend_id`) REFERENCES `money_friends`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`paid_with`) REFERENCES `__new_money_transactions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_money_splits`("id", "transaction_id", "friend_id", "amount", "settled_at", "paid_with") SELECT "id", "transaction_id", "friend_id", "amount", "settled_at", "paid_with" FROM `money_splits`;--> statement-breakpoint
DROP TABLE `money_splits`;--> statement-breakpoint
DROP TABLE `money_transactions`;--> statement-breakpoint
ALTER TABLE `__new_money_transactions` RENAME TO `money_transactions`;--> statement-breakpoint
ALTER TABLE `__new_money_splits` RENAME TO `money_splits`;--> statement-breakpoint
CREATE INDEX `idx_money_tx_document` ON `money_transactions` (`document_id`);--> statement-breakpoint
CREATE INDEX `idx_money_tx_date` ON `money_transactions` (`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_money_split_tx_friend` ON `money_splits` (`transaction_id`,`friend_id`);--> statement-breakpoint
CREATE INDEX `idx_money_split_friend` ON `money_splits` (`friend_id`);
