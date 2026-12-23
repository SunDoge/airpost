-- NULL means keep indefinitely. Existing messages that have already expired stay expired.
ALTER TABLE users ADD COLUMN plain_history_days INTEGER CHECK (plain_history_days BETWEEN 1 AND 3650);
ALTER TABLE users ADD COLUMN encrypted_history_days INTEGER CHECK (encrypted_history_days BETWEEN 1 AND 3650);

-- Rebuild the table to make expires_at nullable. Never revive an expired message.
CREATE TABLE history_v2 (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 3,
  tags TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  encrypted INTEGER NOT NULL DEFAULT 0
);
INSERT INTO history_v2 (id,user_id,topic,title,body,url,priority,tags,created_at,expires_at,encrypted)
SELECT id,user_id,topic,title,
       CASE WHEN encrypted = 1 THEN body ELSE json_object('body',body) END,
       url,priority,tags,created_at,
       CASE WHEN expires_at <= unixepoch() THEN expires_at ELSE NULL END, encrypted
FROM notification_history;
DROP TABLE notification_history;
ALTER TABLE history_v2 RENAME TO notification_history;
CREATE INDEX idx_history_user_page ON notification_history(user_id, created_at DESC, id DESC);
CREATE INDEX idx_history_expires ON notification_history(expires_at) WHERE expires_at IS NOT NULL;
