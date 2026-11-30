-- Koru's catalogue: the one record of each published work, read by Koru Reader. Only works a reviewer accepted and
-- a publisher published are here. What readers see is the snapshot that was reviewed, not the creator's current draft.
ALTER TABLE series ADD COLUMN rating TEXT NOT NULL DEFAULT '';      -- everyone, teen, mature
ALTER TABLE submissions ADD COLUMN snapshot TEXT;                   -- what exactly was accepted (JSON)

CREATE TABLE publications (
  series_id    TEXT PRIMARY KEY REFERENCES series(id),
  submission   TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('published', 'paused', 'removed')),
  label        TEXT NOT NULL CHECK (label IN ('independent', 'originals', 'koru', 'licensed')),
  title        TEXT NOT NULL,
  data         TEXT NOT NULL,               -- JSON: synopsis, creator, contributors, genres, language, format, rating, cover, chapters
  publish_at   INTEGER NOT NULL,            -- in the future = scheduled
  rights_until INTEGER,                     -- the earliest end of the rights it needs; hidden after that
  first_at     INTEGER NOT NULL,
  updated      INTEGER NOT NULL,
  published_by INTEGER NOT NULL,
  reason       TEXT NOT NULL DEFAULT ''     -- why it's paused or removed
);
CREATE INDEX publications_list ON publications (status, updated);

-- the pictures readers may open (nothing else in studio/ is public)
CREATE TABLE publication_files (
  file_id     TEXT PRIMARY KEY,
  series_id   TEXT NOT NULL REFERENCES publications(series_id)
);
CREATE INDEX publication_files_series ON publication_files (series_id);
