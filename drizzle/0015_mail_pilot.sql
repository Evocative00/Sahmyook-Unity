CREATE TABLE `auth_mail_quota` (
	`bucket` text PRIMARY KEY NOT NULL,
	`hits` integer NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `auth_mail_expiry` ON `auth_mail_quota` (`expires`);