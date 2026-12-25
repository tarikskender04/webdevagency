-- One row per feedback sent from Lupo: when, in UTC, the rating (1 to 5, or none) and the version. The message and the
-- sender's email go only to our inbox. `id` is random, made by the app for each message, so a retry counts once.
CREATE TABLE lupo_feedback (
  id TEXT PRIMARY KEY,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  rating INTEGER CHECK (rating BETWEEN 1 AND 5),
  version TEXT NOT NULL
);

CREATE INDEX lupo_feedback_by_time ON lupo_feedback (received_at);
