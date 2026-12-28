ALTER TABLE `parts` ADD `payoutUntil` integer;--> statement-breakpoint
CREATE INDEX `payout_unopened_expiry` ON `parts` (`payoutUntil`) WHERE payoutUntil IS NOT NULL;--> statement-breakpoint
ALTER TABLE `requests` ADD `payout` text;--> statement-breakpoint
ALTER TABLE `requests` ADD `payoutUntil` integer;--> statement-breakpoint
CREATE INDEX `payout_registration_expiry` ON `requests` (`payoutUntil`) WHERE payoutUntil IS NOT NULL;--> statement-breakpoint
ALTER TABLE `match_events` ADD `payoutConsentAt` integer;--> statement-breakpoint
-- Consume the grant on exactly the next assignment, even on a partial gift,
-- an older client or a Worker rollback. A failed INSERT consumes nothing.
CREATE TRIGGER consume_payout AFTER INSERT ON parts
WHEN NEW.state IN ('offered','authorized')
BEGIN
  UPDATE requests SET payout=NULL,payoutUntil=NULL,rev=rev+1
   WHERE id=NEW.parent AND payout IS NOT NULL;
END;--> statement-breakpoint
CREATE TRIGGER clear_closed_payout AFTER UPDATE OF state ON requests
WHEN NEW.state NOT IN ('pending','ready') AND NEW.payout IS NOT NULL
BEGIN
  UPDATE requests SET payout=NULL,payoutUntil=NULL WHERE id=NEW.id;
END;--> statement-breakpoint
-- The prior Worker already knows how to open an authorized v2 account and
-- start its 10-minute timer. Keep its writes compatible during a rollback.
CREATE TRIGGER finish_payout_wait AFTER UPDATE OF accountOpenedAt,state ON parts
WHEN NEW.payoutUntil IS NOT NULL AND (NEW.accountOpenedAt>0 OR NEW.state<>'authorized')
BEGIN
  UPDATE parts SET payoutUntil=NULL WHERE id=NEW.id;
END;
