CREATE TABLE `ingredient_aliases` (
	`name` text PRIMARY KEY NOT NULL,
	`ingredient_id` integer NOT NULL,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_ingredient_alias_target` ON `ingredient_aliases` (`ingredient_id`);--> statement-breakpoint
ALTER TABLE `recipe_ingredients` ADD `amount` real;--> statement-breakpoint
ALTER TABLE `recipe_ingredients` ADD `amount_max` real;--> statement-breakpoint
ALTER TABLE `recipe_ingredients` ADD `unit` text;--> statement-breakpoint
ALTER TABLE `recipe_ingredients` ADD `description` text;--> statement-breakpoint
ALTER TABLE `recipes` ADD `servings` integer;--> statement-breakpoint
ALTER TABLE `recipes` ADD `revision` integer DEFAULT 0 NOT NULL;