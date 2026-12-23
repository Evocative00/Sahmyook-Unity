CREATE TABLE `disputes` (
	`id` text PRIMARY KEY NOT NULL,
	`ref` text NOT NULL,
	`parent` text NOT NULL,
	`amount` integer NOT NULL,
	`student` text NOT NULL,
	`donor` text NOT NULL,
	`role` text NOT NULL,
	`category` text NOT NULL,
	`detail` text NOT NULL,
	`state` text DEFAULT 'open' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`opened` integer NOT NULL,
	`reviewed` integer DEFAULT 0 NOT NULL,
	`closed` integer DEFAULT 0 NOT NULL,
	`studentAnswer` text DEFAULT '' NOT NULL,
	`donorAnswer` text DEFAULT '' NOT NULL,
	`studentAt` integer DEFAULT 0 NOT NULL,
	`donorAt` integer DEFAULT 0 NOT NULL,
	`resolution` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `one_live_dispute` ON `disputes` (`ref`) WHERE state IN ('open','review');--> statement-breakpoint
CREATE INDEX `student_disputes` ON `disputes` (`student`,`opened`);--> statement-breakpoint
CREATE INDEX `donor_disputes` ON `disputes` (`donor`,`opened`);--> statement-breakpoint
ALTER TABLE `requests` ADD `riskCheckedAt` integer;--> statement-breakpoint
INSERT INTO disputes (id,ref,parent,amount,student,donor,role,category,detail,opened)
SELECT upper(hex(randomblob(6))),p.id,p.parent,p.amount,r.student,p.donor,'legacy','other',coalesce(p.note,''),p.changed
FROM parts p JOIN requests r ON r.id=p.parent WHERE p.state='hold'
UNION ALL
SELECT upper(hex(randomblob(6))),id,id,amount,student,donor,'legacy','other',coalesce(note,''),changed
FROM requests WHERE state='hold' AND donor IS NOT NULL;--> statement-breakpoint
UPDATE parts SET note=NULL WHERE state='hold';--> statement-breakpoint
UPDATE requests SET note=NULL WHERE state='hold';
