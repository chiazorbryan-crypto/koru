-- Sign-ins other than GitHub (a GitHub person's Koru id is their GitHub id, so they need no row here).
CREATE TABLE identities (
  provider  TEXT NOT NULL,            -- 'google'
  subject   TEXT NOT NULL,            -- the provider's own account number; nothing else about them is kept
  user_id   INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created   INTEGER NOT NULL,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX identities_user ON identities (user_id);
