ALTER TABLE `parts` ADD `heldAccount` text;--> statement-breakpoint
ALTER TABLE `requests` ADD `heldAccount` text;--> statement-breakpoint
-- A waiting account is never the auto-share grant or a donor payment.
-- The INSERT copies it to at most one offer. Even a legacy writer that
-- creates an offer without copying it must consume the original.
CREATE TRIGGER consume_held_account AFTER INSERT ON parts
WHEN NEW.state IN ('offered','authorized')
BEGIN
  UPDATE requests SET heldAccount=NULL,payoutUntil=NULL,rev=rev+1
   WHERE id=NEW.parent AND heldAccount IS NOT NULL;
END;--> statement-breakpoint
-- Also cover expiry, withdrawal and closure by older Workers.
CREATE TRIGGER clear_held_account AFTER UPDATE OF state,payoutUntil,payout ON requests
WHEN NEW.heldAccount IS NOT NULL AND
 (NEW.state NOT IN ('pending','ready') OR NEW.payoutUntil IS NULL OR NEW.payout IS NOT NULL)
BEGIN
  UPDATE requests SET heldAccount=NULL,payoutUntil=CASE WHEN NEW.payout IS NULL THEN NULL ELSE NEW.payoutUntil END
   WHERE id=NEW.id;
END;--> statement-breakpoint
CREATE TRIGGER finish_held_account AFTER UPDATE OF state ON parts
WHEN NEW.heldAccount IS NOT NULL AND NEW.state<>'offered'
BEGIN
  UPDATE parts SET heldAccount=NULL WHERE id=NEW.id;
END;
