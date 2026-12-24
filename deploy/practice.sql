-- Only provision this marker on the separate practice database.
-- It must never be included in the main database migrations.
CREATE TABLE IF NOT EXISTS practice_instance (
  id INTEGER PRIMARY KEY CHECK (id = 1)
);
INSERT OR IGNORE INTO practice_instance (id) VALUES (1);
