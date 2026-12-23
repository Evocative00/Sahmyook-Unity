ALTER TABLE `enrollments` ADD `kind` text DEFAULT 'student' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `one_alumni` ON `enrollments` (`numberKey`) WHERE state='alumni';--> statement-breakpoint
CREATE INDEX `alumni_queue` ON `enrollments` (`kind`) WHERE state='pending';--> statement-breakpoint
ALTER TABLE `student_mail` ADD `school` integer DEFAULT 1 NOT NULL;