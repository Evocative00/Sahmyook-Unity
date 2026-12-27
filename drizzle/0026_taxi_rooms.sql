ALTER TABLE `trips` ADD `lastTeam` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE trips SET lastTeam=MAX(
 COALESCE((SELECT MAX(team) FROM members WHERE trip=trips.id),0),
 COALESCE((SELECT MAX(team) FROM taxi_settlements WHERE trip=trips.id),0),
 COALESCE((SELECT MAX(team) FROM taxi_alerts WHERE trip=trips.id),0)
);
--> statement-breakpoint
CREATE TRIGGER taxi_room_insert AFTER INSERT ON members WHEN NEW.trip IS NOT NULL BEGIN
 UPDATE trips SET lastTeam=NEW.team WHERE id=NEW.trip AND lastTeam<NEW.team;
END;
--> statement-breakpoint
CREATE TRIGGER taxi_room_update AFTER UPDATE OF trip,team ON members WHEN NEW.trip IS NOT NULL BEGIN
 UPDATE trips SET lastTeam=NEW.team WHERE id=NEW.trip AND lastTeam<NEW.team;
END;
