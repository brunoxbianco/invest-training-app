ALTER TABLE `orders` ADD `checked_until` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `replay_issue` text;--> statement-breakpoint
-- Orders already waiting are not replayed into the past: they count as checked until now
UPDATE `orders` SET `checked_until` = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE `status` IN ('PENDING', 'OPEN');
