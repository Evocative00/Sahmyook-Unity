ALTER TABLE `settings` ADD `urgent` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `urgentId` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `trips` ADD `region` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `trips` ADD `opensAt` integer;--> statement-breakpoint
ALTER TABLE `trips` ADD `closesAt` integer;