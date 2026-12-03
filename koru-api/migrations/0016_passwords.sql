-- Signing in with a Koru ID and a password (src/password.js). Only a slow, salted, peppered hash is kept.
CREATE TABLE passwords (
  user_id INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  hash    TEXT NOT NULL,
  salt    TEXT NOT NULL,
  iters   INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
-- wrong passwords and new accounts, counted per Koru ID or scrambled network for an hour (or a day); old ones are deleted
CREATE TABLE pass_tries (k TEXT NOT NULL, slot INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (k, slot)) WITHOUT ROWID;
