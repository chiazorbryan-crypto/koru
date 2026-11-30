-- Koru database v1 (D1 / SQLite). Shared by Koru Reader now and Koru Studio later.
-- Messages themselves live in each conversation's Durable Object (fast, real-time); everything about
-- who people are and who may see what lives here.

-- People. id = their GitHub user id (kept from the old server, so nothing has to be re-linked).
CREATE TABLE users (
  id        INTEGER PRIMARY KEY,
  login     TEXT NOT NULL,            -- GitHub username
  name      TEXT,                     -- GitHub display name
  nick      TEXT,                     -- the name they picked in Koru
  avatar    TEXT,                     -- GitHub picture
  profile   TEXT,                     -- JSON: bio, pronouns, status, banner, colours, theme, stats
  roles     TEXT NOT NULL DEFAULT '', -- space-separated: 'admin' (Koru staff); later 'creator', 'editor', ...
  joined    INTEGER NOT NULL,
  updated   INTEGER NOT NULL
);
CREATE INDEX users_login ON users (login COLLATE NOCASE);

-- Sign-ins. Only a SHA-256 hash of the token is kept. Sessions expire; `last` is refreshed at most hourly.
CREATE TABLE sessions (
  hash      TEXT PRIMARY KEY,
  user_id   INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  label     TEXT,                     -- e.g. "Koru for Windows"
  created   INTEGER NOT NULL,
  last      INTEGER NOT NULL,
  expires   INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

-- Crews (groups) and direct messages. Same id format as the old server's crews.
CREATE TABLE conversations (
  id        TEXT PRIMARY KEY,
  kind      TEXT NOT NULL CHECK (kind IN ('crew', 'dm')),
  name      TEXT,
  image     TEXT,
  owner     INTEGER REFERENCES users (id),
  dm_key    TEXT UNIQUE,              -- "smallerId:largerId" for DMs, so a pair only ever has one
  created   INTEGER NOT NULL
);

CREATE TABLE conversation_members (
  conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  user_id   INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role      TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  added     INTEGER NOT NULL,
  added_by  INTEGER,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX members_user ON conversation_members (user_id);

-- Invite links for crews.
CREATE TABLE invites (
  code      TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  created_by INTEGER NOT NULL,
  created   INTEGER NOT NULL,
  expires   INTEGER,
  max_uses  INTEGER,
  uses      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX invites_conv ON invites (conversation_id);

CREATE TABLE blocks (
  user_id   INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL,
  created   INTEGER NOT NULL,
  PRIMARY KEY (user_id, blocked_id)
);

CREATE TABLE reports (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter  INTEGER NOT NULL,
  target_user INTEGER,
  conversation_id TEXT,
  message_id INTEGER,
  reason    TEXT NOT NULL,
  snapshot  TEXT,                     -- copy of the reported message at the time
  status    TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed', 'actioned')),
  created   INTEGER NOT NULL
);
CREATE INDEX reports_status ON reports (status, id);

-- Uploaded files (the bytes are in R2 under m/<id>).
CREATE TABLE media (
  id        TEXT PRIMARY KEY,
  owner     INTEGER NOT NULL,
  type      TEXT NOT NULL,
  size      INTEGER NOT NULL,
  purpose   TEXT,                     -- avatar, banner, chat, ... (later: studio)
  created   INTEGER NOT NULL
);
CREATE INDEX media_owner ON media (owner, created);

-- In-app notifications (push providers can be added on top of this later).
CREATE TABLE notifications (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id   INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind      TEXT NOT NULL,
  data      TEXT,
  created   INTEGER NOT NULL,
  read_at   INTEGER
);
CREATE INDEX notifications_user ON notifications (user_id, id);

CREATE TABLE notification_prefs (
  user_id   INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  prefs     TEXT NOT NULL
);

-- Who did what (admin and membership actions).
CREATE TABLE audit_log (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  actor     INTEGER,
  action    TEXT NOT NULL,
  target    TEXT,
  data      TEXT,
  at        INTEGER NOT NULL
);
CREATE INDEX audit_at ON audit_log (at);
