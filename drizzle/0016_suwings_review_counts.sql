CREATE TABLE `suwings_review_counts` (
	`reason` text PRIMARY KEY NOT NULL,
	`hits` integer NOT NULL,
	CONSTRAINT "suwings_reason" CHECK("suwings_review_counts"."reason" IN ('labels','digits','status','position')),
	CONSTRAINT "suwings_hits" CHECK("suwings_review_counts"."hits" > 0)
);
