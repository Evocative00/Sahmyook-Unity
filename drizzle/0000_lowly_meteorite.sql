CREATE TABLE `requests` (
	`id` text PRIMARY KEY NOT NULL,
	`student` text NOT NULL,
	`code` text NOT NULL,
	`inbound` integer NOT NULL,
	`outbound` integer NOT NULL,
	`amount` integer NOT NULL,
	`state` text NOT NULL,
	`created` integer NOT NULL,
	`changed` integer NOT NULL,
	`donor` text,
	`email` text,
	`payment` text,
	`proof` text,
	`note` text,
	`rev` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `requests_code_unique` ON `requests` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `one_student` ON `requests` (`student`) WHERE state NOT IN ('rejected','cancelled');--> statement-breakpoint
CREATE UNIQUE INDEX `one_match` ON `requests` (`donor`) WHERE state IN ('offered','authorized','sent','hold');--> statement-breakpoint
CREATE INDEX `queue` ON `requests` (`state`,`created`);--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`date` text NOT NULL,
	`place` text NOT NULL,
	`cap` integer NOT NULL,
	`contact` text NOT NULL,
	`accepting` integer NOT NULL,
	`funding` integer NOT NULL,
	`rev` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tickets` (
	`code` text PRIMARY KEY NOT NULL,
	`issued` integer NOT NULL
);
