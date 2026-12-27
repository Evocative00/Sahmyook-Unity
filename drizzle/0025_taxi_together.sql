ALTER TABLE trips ADD COLUMN direction text NOT NULL DEFAULT 'outbound';
--> statement-breakpoint
ALTER TABLE trips ADD COLUMN selfService integer NOT NULL DEFAULT 0;
--> statement-breakpoint
DROP INDEX one_departure;
--> statement-breakpoint
CREATE UNIQUE INDEX one_departure ON trips(direction,destination,departure) WHERE state<>'ended';
--> statement-breakpoint
CREATE TABLE members_next (
 student text NOT NULL, code text NOT NULL, trip text, team integer NOT NULL, arrived integer NOT NULL, stamp text NOT NULL,
 direction text NOT NULL DEFAULT 'outbound', signal text, ready integer NOT NULL DEFAULT 0,
 approved text, attempts integer NOT NULL DEFAULT 0, marker text, seat integer, PRIMARY KEY(student,direction)
);
--> statement-breakpoint
INSERT INTO members_next(student,code,trip,team,arrived,stamp) SELECT student,code,trip,team,arrived,stamp FROM members;
--> statement-breakpoint
DROP TABLE members;
--> statement-breakpoint
ALTER TABLE members_next RENAME TO members;
--> statement-breakpoint
CREATE UNIQUE INDEX members_code_unique ON members(code,direction);
--> statement-breakpoint
CREATE INDEX team_members ON members(trip,team);
--> statement-breakpoint
CREATE TABLE passengers_next(student text NOT NULL,settlement text NOT NULL,direction text NOT NULL DEFAULT 'outbound',PRIMARY KEY(student,direction));
--> statement-breakpoint
INSERT INTO passengers_next(student,settlement) SELECT student,settlement FROM taxi_passengers;
--> statement-breakpoint
DROP TABLE taxi_passengers;
--> statement-breakpoint
ALTER TABLE passengers_next RENAME TO taxi_passengers;
--> statement-breakpoint
CREATE INDEX taxi_party ON taxi_passengers(settlement);
--> statement-breakpoint
ALTER TABLE taxi_settlements ADD COLUMN round text;
--> statement-breakpoint
ALTER TABLE taxi_settlements ADD COLUMN pin text;
--> statement-breakpoint
ALTER TABLE taxi_settlements ADD COLUMN pinUntil integer;
--> statement-breakpoint
CREATE TABLE taxi_alerts(id text PRIMARY KEY NOT NULL,trip text NOT NULL,team integer NOT NULL,reason text NOT NULL,at integer NOT NULL,seen integer NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE UNIQUE INDEX taxi_alert_once ON taxi_alerts(trip,team,reason) WHERE seen=0;
--> statement-breakpoint
CREATE TRIGGER taxi_roster_insert AFTER INSERT ON members WHEN NEW.trip IS NOT NULL BEGIN
 UPDATE members SET seat=(SELECT column1 FROM (VALUES (0),(1),(2),(3)) WHERE column1 NOT IN
   (SELECT seat FROM members WHERE trip=NEW.trip AND team=NEW.team AND seat IS NOT NULL AND rowid<>NEW.rowid) LIMIT 1)
   WHERE rowid=NEW.rowid;
 UPDATE taxi_settlements SET round=lower(hex(randomblob(12))),pin=NULL,pinUntil=NULL WHERE trip=NEW.trip AND team=NEW.team AND confirmed=0;
END;
--> statement-breakpoint
CREATE TRIGGER taxi_roster_update AFTER UPDATE OF trip,team,arrived ON members
 WHEN OLD.trip IS NOT NEW.trip OR OLD.team<>NEW.team OR (OLD.arrived=1 AND NEW.arrived=0) BEGIN
 UPDATE members SET seat=(SELECT column1 FROM (VALUES (0),(1),(2),(3)) WHERE NEW.trip IS NOT NULL AND column1 NOT IN
   (SELECT seat FROM members WHERE trip=NEW.trip AND team=NEW.team AND seat IS NOT NULL AND rowid<>NEW.rowid) LIMIT 1)
   WHERE rowid=NEW.rowid AND (OLD.trip IS NOT NEW.trip OR OLD.team<>NEW.team);
 UPDATE taxi_settlements SET round=lower(hex(randomblob(12))),pin=NULL,pinUntil=NULL WHERE confirmed=0 AND ((trip=OLD.trip AND team=OLD.team) OR (trip=NEW.trip AND team=NEW.team));
END;
--> statement-breakpoint
CREATE TRIGGER taxi_round_update AFTER UPDATE OF round ON taxi_settlements WHEN OLD.round IS NOT NEW.round BEGIN
 UPDATE members SET approved=NULL, attempts=0 WHERE trip=NEW.trip AND team=NEW.team;
END;
