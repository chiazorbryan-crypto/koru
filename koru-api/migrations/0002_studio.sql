-- Koru Studio, first part: creator profiles, works, submissions, rights records and DRAFT contracts.
-- Nothing here publishes anything, signs anything or touches money. Times are milliseconds, like 0001.

-- A creator profile. Creators must say they're 18 or over: the guardian system for ages 15-17 isn't open.
CREATE TABLE creator_profiles (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id),
  pen_name    TEXT NOT NULL,
  bio         TEXT NOT NULL DEFAULT '',
  links       TEXT NOT NULL DEFAULT '[]',   -- JSON list of https links
  languages   TEXT NOT NULL DEFAULT '',
  formats     TEXT NOT NULL DEFAULT '',     -- manga, manhwa (space-separated)
  adult_at    INTEGER NOT NULL,             -- when they declared being 18+ (self-declared, not verified)
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created     INTEGER NOT NULL,
  updated     INTEGER NOT NULL
);

CREATE TABLE series (
  id          TEXT PRIMARY KEY,
  owner       INTEGER NOT NULL REFERENCES users(id),
  title       TEXT NOT NULL,
  format      TEXT NOT NULL CHECK (format IN ('manga', 'manhwa')),
  synopsis    TEXT NOT NULL DEFAULT '',
  genres      TEXT NOT NULL DEFAULT '',
  language    TEXT NOT NULL DEFAULT 'en',
  contributors TEXT NOT NULL DEFAULT '[]',  -- JSON [{name, role}]
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'archived')),
  created     INTEGER NOT NULL,
  updated     INTEGER NOT NULL
);
CREATE INDEX series_owner ON series (owner, updated);

CREATE TABLE chapters (
  id          TEXT PRIMARY KEY,
  series_id   TEXT NOT NULL REFERENCES series(id),
  number      REAL NOT NULL,
  title       TEXT NOT NULL DEFAULT '',
  notes       TEXT NOT NULL DEFAULT '',
  created     INTEGER NOT NULL,
  updated     INTEGER NOT NULL,
  UNIQUE (series_id, number)
);

-- Uploaded pages and covers. Private: only the owner and Koru reviewers can open them (unlike chat pictures).
CREATE TABLE studio_files (
  id          TEXT PRIMARY KEY,
  series_id   TEXT NOT NULL REFERENCES series(id),
  chapter_id  TEXT REFERENCES chapters(id),
  role        TEXT NOT NULL CHECK (role IN ('cover', 'page')),
  pos         INTEGER NOT NULL DEFAULT 0,
  type        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  owner       INTEGER NOT NULL,
  created     INTEGER NOT NULL
);
CREATE INDEX studio_files_series ON studio_files (series_id, chapter_id, pos);

CREATE TABLE submissions (
  id          TEXT PRIMARY KEY,
  series_id   TEXT NOT NULL REFERENCES series(id),
  track       TEXT NOT NULL CHECK (track IN ('independent', 'originals')),
  status      TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'in_review', 'changes', 'accepted', 'declined', 'withdrawn')),
  pitch       TEXT NOT NULL DEFAULT '',
  created_by  INTEGER NOT NULL,
  reviewer    INTEGER,
  created     INTEGER NOT NULL,
  updated     INTEGER NOT NULL
);
CREATE INDEX submissions_status ON submissions (status, updated);
CREATE INDEX submissions_series ON submissions (series_id, created);
-- one open submission per work
CREATE UNIQUE INDEX submissions_open ON submissions (series_id) WHERE status IN ('submitted', 'in_review', 'changes');

CREATE TABLE submission_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id TEXT NOT NULL REFERENCES submissions(id),
  actor         INTEGER NOT NULL,
  from_status   TEXT,
  to_status     TEXT NOT NULL,
  note          TEXT NOT NULL DEFAULT '',
  at            INTEGER NOT NULL
);
CREATE INDEX submission_events_sub ON submission_events (submission_id, id);

-- One row per right per work. A creator can only claim; Koru's rights staff mark it documented or disputed.
CREATE TABLE rights_records (
  id          TEXT PRIMARY KEY,
  series_id   TEXT NOT NULL REFERENCES series(id),
  right_kind  TEXT NOT NULL CHECK (right_kind IN ('ownership', 'publishing', 'distribution', 'hosting', 'display', 'offline', 'translation', 'commercial', 'adaptation', 'merchandise', 'promotion')),
  status      TEXT NOT NULL DEFAULT 'claimed' CHECK (status IN ('claimed', 'documented', 'disputed', 'revoked')),
  holder      TEXT NOT NULL,
  basis       TEXT NOT NULL DEFAULT '',     -- how they hold it (own work, licence from ...)
  territory   TEXT NOT NULL DEFAULT 'worldwide',
  language    TEXT NOT NULL DEFAULT 'all',
  exclusive   INTEGER NOT NULL DEFAULT 0,
  starts      INTEGER,
  ends        INTEGER,                      -- past = expired (worked out when read)
  contract_id TEXT,
  evidence    TEXT NOT NULL DEFAULT '',     -- what was checked, by whom; never an ID scan
  created_by  INTEGER NOT NULL,
  checked_by  INTEGER,
  checked_at  INTEGER,
  created     INTEGER NOT NULL,
  updated     INTEGER NOT NULL
);
CREATE INDEX rights_series ON rights_records (series_id, right_kind);

-- Draft contracts only. There is no signed or active status on purpose: that needs a lawyer's review and an
-- e-signature provider first, and will come as its own migration.
CREATE TABLE contracts (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('independent', 'originals', 'commission', 'collaboration', 'licensing', 'distribution', 'translation', 'contributor')),
  title       TEXT NOT NULL,
  series_id   TEXT REFERENCES series(id),
  party       INTEGER REFERENCES users(id),
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'shared', 'archived')),
  version     INTEGER NOT NULL DEFAULT 1,
  created_by  INTEGER NOT NULL,
  created     INTEGER NOT NULL,
  updated     INTEGER NOT NULL
);
CREATE INDEX contracts_party ON contracts (party, updated);
-- every saved version is kept; rows are never changed
CREATE TABLE contract_versions (
  contract_id TEXT NOT NULL REFERENCES contracts(id),
  version     INTEGER NOT NULL,
  fields      TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  created_by  INTEGER NOT NULL,
  created     INTEGER NOT NULL,
  PRIMARY KEY (contract_id, version)
);
CREATE TRIGGER contract_versions_no_update BEFORE UPDATE ON contract_versions BEGIN SELECT RAISE(ABORT, 'contract versions are kept as they were'); END;
CREATE TRIGGER contract_versions_no_delete BEFORE DELETE ON contract_versions BEGIN SELECT RAISE(ABORT, 'contract versions are kept as they were'); END;
