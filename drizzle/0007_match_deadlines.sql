CREATE TABLE `match_events` (
	`id` text PRIMARY KEY NOT NULL,
	`ref` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`at` integer NOT NULL,
	`student` text NOT NULL,
	`donor` text,
	`studentRead` integer DEFAULT 0 NOT NULL,
	`donorRead` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `student_inbox` ON `match_events` (`student`,`at`);--> statement-breakpoint
CREATE INDEX `donor_inbox` ON `match_events` (`donor`,`at`);--> statement-breakpoint
CREATE UNIQUE INDEX `one_warning` ON `match_events` (`ref`,`kind`) WHERE kind='reminder';--> statement-breakpoint
CREATE INDEX `match_event_kind` ON `match_events` (`kind`);--> statement-breakpoint
ALTER TABLE `parts` ADD `expiresAt` integer;--> statement-breakpoint
CREATE INDEX `part_expiry` ON `parts` (`expiresAt`) WHERE state='offered';--> statement-breakpoint
ALTER TABLE `requests` ADD `expiresAt` integer;--> statement-breakpoint
CREATE INDEX `request_expiry` ON `requests` (`expiresAt`) WHERE state='offered';--> statement-breakpoint
ALTER TABLE `settings` ADD `responseMinutes` integer DEFAULT 30 NOT NULL;--> statement-breakpoint
UPDATE parts SET expiresAt=(unixepoch()+1800)*1000 WHERE state='offered' AND payment IS NULL;--> statement-breakpoint
UPDATE requests SET expiresAt=(unixepoch()+1800)*1000 WHERE state='offered' AND payment IS NULL;
