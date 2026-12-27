CREATE TABLE `ktx_checkins` (
	`event` text NOT NULL,
	`student` text NOT NULL,
	`at` integer NOT NULL,
	PRIMARY KEY(`event`, `student`)
);
