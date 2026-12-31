-- My usual search moves out of settings, to be the first of the kept ones.
UPDATE `home_kept` SET `id` = `id` + 1000;--> statement-breakpoint
-- the others leaned on settings for a pasted map link, and for the must-haves
UPDATE `home_kept` SET `query` = `query` || '&near=' || (
  SELECT replace(replace(replace(replace(json_extract(`body`, '$.place'), '%', '%25'), '&', '%26'), '+', '%2B'), '#', '%23') FROM `home_settings`
) WHERE '&' || `query` NOT LIKE '%&near=%' AND (SELECT json_extract(`body`, '$.place') FROM `home_settings`) IS NOT NULL;--> statement-breakpoint
UPDATE `home_kept` SET `query` = CASE
  WHEN '&' || `query` LIKE '%&has=%' THEN substr(replace('&' || `query`, '&has=', '&has=' || (SELECT group_concat(j.value, ',') FROM `home_settings`, json_each(`body`, '$.must') j) || ','), 2)
  ELSE `query` || '&has=' || (SELECT group_concat(j.value, ',') FROM `home_settings`, json_each(`body`, '$.must') j)
END WHERE (SELECT count(*) FROM `home_settings`, json_each(`body`, '$.must') j) > 0;--> statement-breakpoint
INSERT INTO `home_kept` (`id`, `name`, `query`, `searched_at`)
SELECT 1,
  CASE
    WHEN `place` LIKE 'http%' OR `place` GLOB '[0-9]*,*' THEN 'my pin'
    WHEN lower(`place`) IN (SELECT lower(`name`) FROM `home_kept`) THEN substr(`place`, 1, 25) || ' 1'
    ELSE substr(`place`, 1, 30)
  END,
  'beds=' || coalesce(json_extract(`body`, '$.minBeds'), 3)
    || '&baths=' || coalesce(json_extract(`body`, '$.minBaths'), 3)
    || '&min=' || coalesce(json_extract(`body`, '$.minRent'), 1500)
    || '&max=' || coalesce(json_extract(`body`, '$.maxRent'), 6000)
    || '&km=' || coalesce(json_extract(`body`, '$.radiusKm'), 5)
    || '&by=' || CASE WHEN json_type(`body`, '$.moveIn') IS NULL THEN '2027-02-01' ELSE coalesce(json_extract(`body`, '$.moveIn'), 'any') END
    || '&near=' || replace(replace(replace(replace(`place`, '%', '%25'), '&', '%26'), '+', '%2B'), '#', '%23')
    || coalesce((SELECT '&has=' || group_concat(j.value, ',') FROM json_each(`body`, '$.must') j), ''),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM (SELECT `body`, coalesce(json_extract(`body`, '$.place'), 'False Creek') AS `place` FROM `home_settings`);--> statement-breakpoint
UPDATE `home_settings` SET `body` = json_remove(`body`, '$.place', '$.lat', '$.lon', '$.radiusKm', '$.minRent', '$.maxRent', '$.minBeds', '$.minBaths', '$.moveIn', '$.must');--> statement-breakpoint
-- these were written as differences from it
DELETE FROM `home_searches`;
