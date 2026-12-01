-- Which Studio workspace someone on the Koru team wants to see. A preference and nothing more: no permission is decided from this table
-- (src/workspace.js). No row = the Creator Workspace is off, and Studio opens in the Team Workspace.
CREATE TABLE workspace_prefs (
  user_id INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  creator INTEGER NOT NULL DEFAULT 0 CHECK (creator IN (0, 1)),
  last    TEXT CHECK (last IN ('team', 'creator')),
  updated INTEGER NOT NULL
);
