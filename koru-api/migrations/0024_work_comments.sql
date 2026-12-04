-- Comments on a whole work (chapter_id = 'work', comments.js) are looked up by the work, so they don't scan every work's comments.
CREATE INDEX IF NOT EXISTS comments_work ON comments (series_id, chapter_id, id);
