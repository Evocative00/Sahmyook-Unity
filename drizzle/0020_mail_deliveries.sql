CREATE TABLE `mail_deliveries` (
	`message` text PRIMARY KEY NOT NULL,
	`challenge` text,
	`created` integer NOT NULL,
	`outcome` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `delivery_time` ON `mail_deliveries` (`created`);--> statement-breakpoint
CREATE INDEX `delivery_challenge` ON `mail_deliveries` (`challenge`);