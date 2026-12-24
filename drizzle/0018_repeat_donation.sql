CREATE UNIQUE INDEX `one_part_payment` ON `parts` (`donor`) WHERE state IN ('offered','authorized');--> statement-breakpoint
CREATE UNIQUE INDEX `one_direct_payment` ON `requests` (`donor`) WHERE state IN ('offered','authorized');--> statement-breakpoint
-- Keep the old Worker safe during rollout and rollback. New allocations use
-- parts, including for the full balance. Never block reporting an older gift.
CREATE TRIGGER guard_new_donation BEFORE INSERT ON parts
WHEN NEW.state IN ('offered','authorized') AND (
  EXISTS(SELECT 1 FROM parts WHERE donor=NEW.donor AND state IN ('hold','offered','authorized'))
  OR EXISTS(SELECT 1 FROM requests WHERE donor=NEW.donor AND state IN ('hold','offered','authorized'))
  OR (SELECT COUNT(*) FROM parts WHERE donor=NEW.donor AND state='sent')
    +(SELECT COUNT(*) FROM requests WHERE donor=NEW.donor AND state='sent') >= 3
  OR EXISTS(SELECT 1 FROM parts p JOIN requests r ON r.id=p.parent
    WHERE p.donor=NEW.donor AND p.state IN ('sent','unconfirmed')
      AND r.student=(SELECT student FROM requests WHERE id=NEW.parent))
  OR EXISTS(SELECT 1 FROM requests WHERE donor=NEW.donor AND state IN ('sent','unconfirmed')
      AND student=(SELECT student FROM requests WHERE id=NEW.parent))
  OR EXISTS(SELECT 1 FROM parts WHERE donor=NEW.donor AND parent=NEW.parent AND state='done'
      AND NEW.donor<>'guest:practice-donor')
)
BEGIN
  SELECT RAISE(IGNORE);
END;--> statement-breakpoint
DROP INDEX `one_active_part`;--> statement-breakpoint
DROP INDEX `one_match`;
