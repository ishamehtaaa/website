CREATE TABLE `travel_guides` (
	`code` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`body` text,
	`error` text,
	`attempt_at` text,
	`made_at` text
);
--> statement-breakpoint
CREATE TABLE `travel_place_prefs` (
	`code` text PRIMARY KEY NOT NULL,
	`interests` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `travel_trip_briefs` (
	`trip_id` text NOT NULL,
	`code` text NOT NULL,
	`depart` text NOT NULL,
	`return_on` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`events` text,
	`itinerary` text,
	`made_for` text,
	`error` text,
	`attempt_at` text,
	`made_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_trip_brief` ON `travel_trip_briefs` (`trip_id`,`code`);