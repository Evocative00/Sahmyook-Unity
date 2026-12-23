CREATE TABLE `reconciliation_log` (
	`id` text NOT NULL,
	`version` integer NOT NULL,
	`checked` integer NOT NULL,
	`amount` integer NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reconciliation_version` ON `reconciliation_log` (`id`,`version`);