-- Forge projects saved to the account (src/forge.js). Private to their owner. A save is a list of parts; parts never change once uploaded.
CREATE TABLE forge_projects (
  owner      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  id         TEXT NOT NULL,                 -- the project's own id, made on the computer it was started on
  title      TEXT NOT NULL,
  mode       TEXT NOT NULL,
  w          INTEGER NOT NULL,
  h          INTEGER NOT NULL,
  pages      INTEGER NOT NULL,
  thumb      TEXT,
  rev        INTEGER NOT NULL,              -- goes up by one with every save
  head       TEXT NOT NULL,                 -- the newest save's list (a part)
  device     TEXT NOT NULL DEFAULT '',
  created    INTEGER NOT NULL,
  updated    INTEGER NOT NULL,
  deleted_at INTEGER,                       -- in the bin; gone for good after 30 days
  PRIMARY KEY (owner, id)
);
CREATE TABLE forge_revs (
  owner   INTEGER NOT NULL,
  project TEXT NOT NULL,
  rev     INTEGER NOT NULL,
  head    TEXT NOT NULL,
  parts   TEXT NOT NULL,                    -- JSON list, the list itself included
  device  TEXT NOT NULL DEFAULT '',
  at      INTEGER NOT NULL,
  PRIMARY KEY (owner, project, rev),
  FOREIGN KEY (owner, project) REFERENCES forge_projects (owner, id) ON DELETE CASCADE
);
CREATE TABLE forge_parts (
  id    TEXT PRIMARY KEY,                   -- forge/<id> in storage
  owner INTEGER NOT NULL,
  size  INTEGER NOT NULL,
  at    INTEGER NOT NULL
);
CREATE INDEX forge_parts_owner ON forge_parts (owner, at);
CREATE TRIGGER forge_parts_in AFTER INSERT ON forge_parts BEGIN INSERT INTO storage (owner, bytes) VALUES (NEW.owner, NEW.size), (0, NEW.size) ON CONFLICT (owner) DO UPDATE SET bytes = bytes + excluded.bytes; END;
CREATE TRIGGER forge_parts_out AFTER DELETE ON forge_parts BEGIN UPDATE storage SET bytes = MAX(0, bytes - OLD.size) WHERE owner IN (OLD.owner, 0); END;
