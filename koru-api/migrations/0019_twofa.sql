-- Two-step sign-in (twofa.js): a 6-digit code from an authenticator app after the usual sign-in.
-- secret: the app's key, encrypted with a key made from the server's PASSWORD_PEPPER (not in the database).
-- on_at: when it was turned on (NULL while it's being set up). last_step: the last 30-second step used, so a code works once.
-- backup: SHA-256 hashes of the one-time backup codes still unused (JSON list).
CREATE TABLE IF NOT EXISTS twofa (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret TEXT NOT NULL,
  on_at INTEGER,
  last_step INTEGER NOT NULL DEFAULT 0,
  backup TEXT NOT NULL DEFAULT '[]',
  updated INTEGER NOT NULL
);
-- a sign-in that's waiting for its code: only the hash of the one-use ticket is kept, for 10 minutes
CREATE TABLE IF NOT EXISTS twofa_wait (
  hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  via TEXT,
  label TEXT,
  extra TEXT,
  created INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS twofa_wait_created ON twofa_wait (created);
