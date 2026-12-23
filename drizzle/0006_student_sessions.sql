CREATE TABLE `student_sessions` (
	`digest` text PRIMARY KEY NOT NULL,
	`student` text NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `session_expiry` ON `student_sessions` (`expires`);--> statement-breakpoint
CREATE INDEX `session_student` ON `student_sessions` (`student`);--> statement-breakpoint
ALTER TABLE `student_mail` ADD `account` text;--> statement-breakpoint
CREATE UNIQUE INDEX `student_account` ON `student_mail` (`account`);