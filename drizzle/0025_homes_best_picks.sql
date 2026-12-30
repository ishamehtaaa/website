ALTER TABLE `home_listings` DROP COLUMN `photo_score`;--> statement-breakpoint
ALTER TABLE `home_listings` DROP COLUMN `photo_best`;--> statement-breakpoint
ALTER TABLE `home_listings` DROP COLUMN `photo_note`;--> statement-breakpoint
ALTER TABLE `home_listings` DROP COLUMN `photo_tries`;--> statement-breakpoint
ALTER TABLE `home_listings` DROP COLUMN `photo_at`;--> statement-breakpoint
UPDATE `home_settings` SET `body` = json_set(json_remove(`body`, '$.minPhotoScore', '$.ratingsPerDay'), '$.minPhotos', CASE json_extract(`body`, '$.minPhotos') WHEN 4 THEN 1 ELSE json_extract(`body`, '$.minPhotos') END);
