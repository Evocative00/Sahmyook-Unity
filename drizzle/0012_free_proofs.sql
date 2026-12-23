CREATE TABLE `proof_chunks` (
	`path` text NOT NULL,
	`seq` integer NOT NULL,
	`bytes` integer NOT NULL,
	`content` blob NOT NULL,
	PRIMARY KEY(`path`, `seq`)
);
--> statement-breakpoint
CREATE INDEX `proof_sizes` ON `proof_chunks` (`bytes`) WHERE seq=0;
--> statement-breakpoint
-- Reserve at most 256 MiB across all pending images, charging at least one
-- page per image. The check runs inside the same transaction as the form.
CREATE TRIGGER proof_quota BEFORE INSERT ON proof_chunks
WHEN NEW.seq=0
BEGIN
 SELECT RAISE(ABORT,'proof_quota_reached')
 WHERE (SELECT COALESCE(SUM(MAX(bytes,4096)),0) FROM proof_chunks WHERE seq=0)
       + MAX(NEW.bytes,4096) > 268435456;
END;
