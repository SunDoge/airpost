CREATE TABLE notification_history (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 3,
  tags TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX idx_notification_history_user_created
  ON notification_history(user_id, created_at DESC);

CREATE INDEX idx_notification_history_expires
  ON notification_history(expires_at);
