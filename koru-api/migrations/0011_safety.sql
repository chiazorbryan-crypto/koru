-- How much everyone stores, counted by the database itself. owner 0 is everything together.
CREATE TABLE storage (
  owner INTEGER PRIMARY KEY,
  bytes INTEGER NOT NULL DEFAULT 0,
  hour  INTEGER NOT NULL DEFAULT 0,      -- uploads in this hour (n)
  n     INTEGER NOT NULL DEFAULT 0
);
-- profile pictures and banners (studio/<id> in storage)
CREATE TABLE profile_files (
  id    TEXT PRIMARY KEY,
  owner INTEGER NOT NULL,
  size  INTEGER NOT NULL
);
INSERT INTO storage (owner, bytes) SELECT owner, SUM(size) FROM studio_files GROUP BY owner;
INSERT INTO storage (owner, bytes) SELECT 0, (SELECT COALESCE(SUM(size), 0) FROM studio_files) + (SELECT COALESCE(SUM(size), 0) FROM media);
CREATE TRIGGER studio_files_in AFTER INSERT ON studio_files BEGIN INSERT INTO storage (owner, bytes) VALUES (NEW.owner, NEW.size), (0, NEW.size) ON CONFLICT (owner) DO UPDATE SET bytes = bytes + excluded.bytes; END;
CREATE TRIGGER studio_files_out AFTER DELETE ON studio_files BEGIN UPDATE storage SET bytes = MAX(0, bytes - OLD.size) WHERE owner IN (OLD.owner, 0); END;
CREATE TRIGGER profile_files_in AFTER INSERT ON profile_files BEGIN INSERT INTO storage (owner, bytes) VALUES (NEW.owner, NEW.size), (0, NEW.size) ON CONFLICT (owner) DO UPDATE SET bytes = bytes + excluded.bytes; END;
CREATE TRIGGER profile_files_out AFTER DELETE ON profile_files BEGIN UPDATE storage SET bytes = MAX(0, bytes - OLD.size) WHERE owner IN (OLD.owner, 0); END;
CREATE TRIGGER media_in AFTER INSERT ON media BEGIN INSERT INTO storage (owner, bytes) VALUES (0, COALESCE(NEW.size, 0)) ON CONFLICT (owner) DO UPDATE SET bytes = bytes + excluded.bytes; END;
CREATE TRIGGER media_out AFTER DELETE ON media BEGIN UPDATE storage SET bytes = MAX(0, bytes - COALESCE(OLD.size, 0)) WHERE owner = 0; END;

-- Reports from readers about a published work or a creator's page. who = a code made from the Reader's random one, as for likes.
CREATE TABLE work_reports (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  target    TEXT NOT NULL,
  what      TEXT NOT NULL CHECK (what IN ('work', 'creator')),
  title     TEXT NOT NULL,
  kind      TEXT NOT NULL,
  text      TEXT NOT NULL,
  contact   TEXT,                        -- only what they typed; cleared when it's closed
  who       TEXT NOT NULL,
  status    TEXT NOT NULL CHECK (status IN ('open', 'done', 'dismissed')),
  note      TEXT NOT NULL DEFAULT '',
  closed_by INTEGER,
  closed_at INTEGER,
  at        INTEGER NOT NULL,
  UNIQUE (target, who)
);
CREATE INDEX work_reports_status ON work_reports (status, id);
