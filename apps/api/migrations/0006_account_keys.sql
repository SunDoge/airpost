CREATE TABLE account_keys (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  sealed_private TEXT NOT NULL,
  recovery_wrap TEXT NOT NULL
);

-- Deleting a passkey deletes its copy of the wrapped master key.
ALTER TABLE passkeys ADD COLUMN master_wrap TEXT;
