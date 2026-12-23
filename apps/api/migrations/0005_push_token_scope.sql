-- Existing tokens retain cross-topic delivery. NULL means all topics.
ALTER TABLE api_tokens ADD COLUMN topic TEXT;
CREATE INDEX api_tokens_scope ON api_tokens(user_id, topic);

-- Recreating a topic must never reactivate an old token.
CREATE TRIGGER revoke_topic_tokens AFTER DELETE ON user_topics
BEGIN
  DELETE FROM api_tokens WHERE user_id = OLD.user_id AND topic = OLD.name;
END;
