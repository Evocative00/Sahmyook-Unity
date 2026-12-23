CREATE TABLE `members` (
	`student` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`trip` text,
	`team` integer NOT NULL,
	`arrived` integer NOT NULL,
	`stamp` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `members_code_unique` ON `members` (`code`);--> statement-breakpoint
CREATE INDEX `team_members` ON `members` (`trip`,`team`);--> statement-breakpoint
CREATE TABLE `trips` (
	`id` text PRIMARY KEY NOT NULL,
	`destination` text NOT NULL,
	`meeting` text NOT NULL,
	`departure` integer NOT NULL,
	`state` text NOT NULL,
	`sign` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `one_departure` ON `trips` (`destination`,`departure`) WHERE state<>'ended';--> statement-breakpoint
ALTER TABLE `requests` ADD `cheer` text;--> statement-breakpoint
ALTER TABLE `settings` ADD `kakao` text DEFAULT '' NOT NULL;