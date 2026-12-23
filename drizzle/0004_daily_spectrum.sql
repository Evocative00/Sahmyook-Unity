CREATE TABLE `mail_challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`student` text NOT NULL,
	`address` text NOT NULL,
	`digest` text NOT NULL,
	`created` integer NOT NULL,
	`attempts` integer NOT NULL,
	`sent` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `mail_time` ON `mail_challenges` (`created`);--> statement-breakpoint
CREATE INDEX `mail_recipient` ON `mail_challenges` (`address`,`created`);--> statement-breakpoint
CREATE INDEX `mail_owner` ON `mail_challenges` (`student`,`created`);--> statement-breakpoint
CREATE TABLE `mail_service` (
	`id` integer PRIMARY KEY NOT NULL,
	`secret` text NOT NULL,
	`enabled` integer NOT NULL,
	`rev` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `student_mail` (
	`student` text PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`code` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `student_mail_address_unique` ON `student_mail` (`address`);--> statement-breakpoint
CREATE UNIQUE INDEX `student_mail_code_unique` ON `student_mail` (`code`);