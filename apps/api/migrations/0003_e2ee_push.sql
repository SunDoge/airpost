-- E2EE push: device identity public keys and ciphertext history flag.
ALTER TABLE devices ADD COLUMN e2ee_public_key TEXT;

ALTER TABLE notification_history ADD COLUMN encrypted INTEGER NOT NULL DEFAULT 0;
