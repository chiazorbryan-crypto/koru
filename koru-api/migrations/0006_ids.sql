-- Koru IDs and Team IDs, for the Koru team only. See src/ids.js.
ALTER TABLE users ADD COLUMN koru_id TEXT;
CREATE UNIQUE INDEX users_koru_id ON users (koru_id);

ALTER TABLE sessions ADD COLUMN via TEXT;   -- 'team': signed in with a Team ID

CREATE TABLE team_tries (net TEXT NOT NULL, hour INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (net, hour)) WITHOUT ROWID;   -- wrong tries; only the current hour is kept

CREATE TABLE team_ids (
  hash        TEXT PRIMARY KEY,            -- SHA-256; the ID itself is never kept
  key         TEXT NOT NULL UNIQUE,        -- names it in the team's list
  tail        TEXT NOT NULL,               -- its last 4 letters, to tell them apart
  roles       TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  created_by  INTEGER,
  created     INTEGER NOT NULL,
  expires     INTEGER NOT NULL,            -- unused ones stop working then
  user_id     INTEGER REFERENCES users (id) ON DELETE CASCADE,
  used_at     INTEGER,
  revoked_at  INTEGER
);
CREATE UNIQUE INDEX team_ids_user ON team_ids (user_id) WHERE revoked_at IS NULL AND user_id IS NOT NULL;
CREATE INDEX audit_actor ON audit_log (actor, action, at);
