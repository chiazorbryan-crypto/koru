-- Creator verification (verify.js): one ✓ for creators who meet the rules (Koru-plans/12-creator-verification.md) and were checked by the team.
ALTER TABLE creator_profiles ADD COLUMN verified_at INTEGER;   -- when the ✓ was given (NULL: not verified)
ALTER TABLE creator_profiles ADD COLUMN verified_by INTEGER;   -- the team member who gave it
CREATE TABLE IF NOT EXISTS verification_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'refused', 'removed')),
  checks TEXT NOT NULL DEFAULT '{}',   -- what the server worked out when it was asked (JSON)
  note TEXT,                           -- the team's reason, shown to the creator
  created INTEGER NOT NULL,
  decided INTEGER,
  decided_by INTEGER
);
CREATE INDEX IF NOT EXISTS verification_requests_user ON verification_requests (user_id, created);
CREATE INDEX IF NOT EXISTS verification_requests_status ON verification_requests (status, created);
