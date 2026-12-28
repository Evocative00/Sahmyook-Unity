ALTER TABLE `disputes` ADD `pendingLimitWaivedAt` integer;--> statement-breakpoint
DROP TRIGGER guard_new_donation;--> statement-breakpoint
-- One reviewed delay report anchors a member waiver until revocation or archive.
-- Preserve the previous trigger's checks for concurrent and duplicate allocations.
CREATE TRIGGER guard_new_donation BEFORE INSERT ON parts
WHEN NEW.state IN ('offered','authorized') AND (
  EXISTS(SELECT 1 FROM parts WHERE donor=NEW.donor AND state IN ('hold','offered','authorized'))
  OR EXISTS(SELECT 1 FROM requests WHERE donor=NEW.donor AND state IN ('hold','offered','authorized'))
  OR ((SELECT COUNT(*) FROM parts WHERE donor=NEW.donor AND state='sent')
    +(SELECT COUNT(*) FROM requests WHERE donor=NEW.donor AND state='sent') >= 3
    AND NOT EXISTS(SELECT 1 FROM disputes w WHERE w.donor=NEW.donor AND w.donor LIKE 'student:%'
      AND w.role='donor' AND w.state='restored' AND w.closed>0 AND w.pendingLimitWaivedAt>=w.closed))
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
END;
