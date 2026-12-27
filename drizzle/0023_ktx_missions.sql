CREATE TABLE `ktx_missions` (
	`id` text PRIMARY KEY NOT NULL,
	`event` text NOT NULL,
	`student` text NOT NULL,
	`gesture` integer NOT NULL,
	`issued` integer NOT NULL,
	`attempts` integer NOT NULL,
	`state` text NOT NULL,
	`submitted` integer,
	`rev` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`image` text,
	`digest` text,
	`hash` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mission_student` ON `ktx_missions` (`event`,`student`);--> statement-breakpoint
CREATE UNIQUE INDEX `mission_photo` ON `ktx_missions` (`event`,`digest`);--> statement-breakpoint
CREATE INDEX `mission_queue` ON `ktx_missions` (`state`,`submitted`);