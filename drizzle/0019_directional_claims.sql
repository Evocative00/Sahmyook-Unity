CREATE UNIQUE INDEX `one_personal_inbound` ON `requests` (`student`) WHERE settlement IS NULL AND state NOT IN ('rejected','cancelled') AND (inbound>0 OR outbound=0);--> statement-breakpoint
CREATE UNIQUE INDEX `one_personal_outbound` ON `requests` (`student`) WHERE settlement IS NULL AND state NOT IN ('rejected','cancelled') AND (outbound>0 OR inbound=0);--> statement-breakpoint
-- Every new claim, including a group leader's taxi bill, uses the same budget.
-- Unconfirmed amounts stay reserved. A final partial receipt frees only its shortfall.
CREATE TRIGGER guard_claim_budget BEFORE INSERT ON requests
WHEN NEW.state='pending' AND (
  NEW.inbound<0 OR NEW.outbound<0 OR NEW.amount<=0 OR NEW.amount>NEW.inbound+NEW.outbound
  OR NEW.amount + (SELECT COALESCE(SUM(CASE WHEN state='partial' THEN received ELSE amount END),0)
    FROM requests WHERE student=NEW.student AND state NOT IN ('rejected','cancelled'))
      > COALESCE((SELECT cap FROM settings WHERE id=1),0)
)
BEGIN
  SELECT RAISE(IGNORE);
END;--> statement-breakpoint
CREATE TRIGGER guard_event_cap BEFORE UPDATE OF cap ON settings
WHEN NEW.cap<OLD.cap AND EXISTS(
  SELECT 1 FROM requests WHERE state NOT IN ('rejected','cancelled') AND student NOT LIKE 'archived:%'
  GROUP BY student HAVING SUM(CASE WHEN state='partial' THEN received ELSE amount END)>NEW.cap
)
BEGIN
  SELECT RAISE(IGNORE);
END;--> statement-breakpoint
DROP INDEX `one_personal`;
