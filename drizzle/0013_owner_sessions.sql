CREATE TABLE `owner_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `owner_expiry` ON `owner_sessions` (`expires`);