CREATE TABLE `alerts` (
	`id` integer PRIMARY KEY NOT NULL,
	`hook` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `enrollments` (
	`id` text PRIMARY KEY NOT NULL,
	`student` text NOT NULL,
	`numberKey` text NOT NULL,
	`state` text NOT NULL,
	`image` text,
	`note` text NOT NULL,
	`hint` text NOT NULL,
	`updated` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `enrollments_student_unique` ON `enrollments` (`student`);--> statement-breakpoint
CREATE UNIQUE INDEX `one_enrollment` ON `enrollments` (`numberKey`) WHERE state='approved';--> statement-breakpoint
CREATE TABLE `parts` (
	`id` text PRIMARY KEY NOT NULL,
	`parent` text NOT NULL,
	`donor` text NOT NULL,
	`amount` integer NOT NULL,
	`state` text NOT NULL,
	`created` integer NOT NULL,
	`changed` integer NOT NULL,
	`sender` text,
	`payment` text,
	`note` text,
	`cheer` text,
	`rev` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `one_active_part` ON `parts` (`donor`) WHERE state IN ('offered','authorized','sent','hold');--> statement-breakpoint
CREATE INDEX `parent_parts` ON `parts` (`parent`,`state`);--> statement-breakpoint
CREATE TABLE `taxi_passengers` (
	`student` text PRIMARY KEY NOT NULL,
	`settlement` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `taxi_settlements` (
	`id` text PRIMARY KEY NOT NULL,
	`trip` text NOT NULL,
	`team` integer NOT NULL,
	`leader` text NOT NULL,
	`confirmed` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trip_team` ON `taxi_settlements` (`trip`,`team`);--> statement-breakpoint
DROP INDEX `one_student`;--> statement-breakpoint
ALTER TABLE `requests` ADD `settlement` text;--> statement-breakpoint
ALTER TABLE `requests` ADD `scan` text;--> statement-breakpoint
ALTER TABLE `requests` ADD `received` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `one_personal` ON `requests` (`student`) WHERE settlement IS NULL AND state NOT IN ('rejected','cancelled');--> statement-breakpoint
CREATE UNIQUE INDEX `one_taxi_claim` ON `requests` (`settlement`) WHERE settlement IS NOT NULL AND state NOT IN ('rejected','cancelled');--> statement-breakpoint
ALTER TABLE `settings` ADD `stage` text DEFAULT 'pre' NOT NULL;