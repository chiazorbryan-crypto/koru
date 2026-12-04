-- Comments on chapters of Koru's own published works (comments.js).
-- removed_at: deleted by the writer, the work's creator or the team (kept a while for reports, never shown).
-- hidden_at: hidden by itself after 3 reports, until the team looks. kept: the team looked and kept it (reports don't hide it again).
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  series_id TEXT NOT NULL,
  chapter_id TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  reply_to INTEGER,
  created INTEGER NOT NULL,
  edited INTEGER,
  reports INTEGER NOT NULL DEFAULT 0,
  hidden_at INTEGER,
  kept INTEGER NOT NULL DEFAULT 0,
  removed_at INTEGER,
  removed_by INTEGER
);
CREATE INDEX IF NOT EXISTS comments_chapter ON comments (chapter_id, id);
CREATE INDEX IF NOT EXISTS comments_reported ON comments (reports, id) WHERE reports > 0 AND removed_at IS NULL;
CREATE TABLE IF NOT EXISTS comment_reports (
  comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (comment_id, user_id)
) WITHOUT ROWID;
