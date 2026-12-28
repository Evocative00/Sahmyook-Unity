CREATE TABLE `transfer_timeouts` (
	`id` text PRIMARY KEY NOT NULL,
	`parent` text NOT NULL,
	`student` text NOT NULL,
	`donor` text NOT NULL,
	`amount` integer NOT NULL,
	`openedAt` integer NOT NULL,
	`deadline` integer NOT NULL,
	`expiredAt` integer NOT NULL,
	`studentAnswer` text DEFAULT '' NOT NULL,
	`studentAt` integer DEFAULT 0 NOT NULL,
	`donorAnswer` text DEFAULT '' NOT NULL,
	`donorAt` integer DEFAULT 0 NOT NULL,
	`releasedAt` integer DEFAULT 0 NOT NULL,
	`releasedBy` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`lateAt` integer DEFAULT 0 NOT NULL,
	`lateRole` text DEFAULT '' NOT NULL,
	`lateAnswer` text DEFAULT '' NOT NULL,
	`lateClosedAt` integer DEFAULT 0 NOT NULL,
	`lateResult` text DEFAULT '' NOT NULL,
	`lateNote` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `timeout_parent` ON `transfer_timeouts` (`parent`);--> statement-breakpoint
CREATE INDEX `timeout_student` ON `transfer_timeouts` (`student`);--> statement-breakpoint
CREATE INDEX `timeout_donor` ON `transfer_timeouts` (`donor`);--> statement-breakpoint
CREATE INDEX `timeout_late` ON `transfer_timeouts` (`parent`) WHERE lateAt>0 AND lateClosedAt=0;--> statement-breakpoint
ALTER TABLE `parts` ADD `transferExpiresAt` integer;--> statement-breakpoint
ALTER TABLE `parts` ADD `reportedAt` integer;--> statement-breakpoint
CREATE INDEX `part_transfer` ON `parts` (`transferExpiresAt`) WHERE state='authorized';--> statement-breakpoint
-- Existing rows keep NULL deadlines and never expire retroactively. A released share
-- can be offered again, so the database itself also refuses to exceed the claim.
CREATE TRIGGER guard_part_total BEFORE INSERT ON parts
WHEN NEW.amount<=0 OR NEW.amount+COALESCE((SELECT SUM(amount) FROM parts WHERE parent=NEW.parent),0)
  >COALESCE((SELECT amount FROM requests WHERE id=NEW.parent),0)
BEGIN
  SELECT RAISE(ABORT,'allocation exceeds claim');
END;
