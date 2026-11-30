-- How published works are doing (src/stats.js). Only totals are kept.
CREATE TABLE stats_daily (
  day         TEXT NOT NULL,               -- UTC, 2026-11-30
  series_id   TEXT NOT NULL,
  chapter_id  TEXT NOT NULL,               -- '' = the whole work (readers that day)
  views       INTEGER NOT NULL DEFAULT 0,
  done        INTEGER NOT NULL DEFAULT 0,  -- reached the end
  readers     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (series_id, day, chapter_id)
) WITHOUT ROWID;

-- today only: so one person counts once. Both are emptied when the next day starts.
CREATE TABLE view_days (day TEXT PRIMARY KEY, salt TEXT NOT NULL);
CREATE TABLE view_seen (
  day         TEXT NOT NULL,
  who         TEXT NOT NULL,               -- a one-day code, not an address or an account
  series_id   TEXT NOT NULL,
  chapter_id  TEXT NOT NULL,
  done        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, who, chapter_id)
) WITHOUT ROWID;
