-- Joining the Koru team: applications, how they were looked at, and who's on trial or on the team. See src/recruit.js.
-- What applicants write is only for recruiters and leads. It's never public and never sent anywhere else.
CREATE TABLE applications (
  id           TEXT PRIMARY KEY,
  code         TEXT NOT NULL,              -- SHA-256 of the applicant's private code (to see the status, answer or withdraw)
  status       TEXT NOT NULL CHECK (status IN ('submitted', 'under_review', 'assessment', 'interview', 'accepted', 'waitlisted', 'rejected', 'withdrawn')),
  data         TEXT NOT NULL,              -- JSON: what they filled in. Emptied when it's kept no longer
  email_hash   TEXT NOT NULL,              -- one open application per address
  position     TEXT NOT NULL,              -- the one they asked for
  terms        TEXT NOT NULL,              -- which version of the terms and privacy notice they agreed to
  agreed       INTEGER NOT NULL,
  given        TEXT,                       -- the position given, once accepted
  accepted_at  INTEGER,
  user_id      INTEGER REFERENCES users (id) ON DELETE SET NULL,   -- set when they sign in with their Team ID, never from the form
  created      INTEGER NOT NULL,
  updated      INTEGER NOT NULL,
  cleared      INTEGER
);
CREATE INDEX applications_status ON applications (status, updated);
CREATE UNIQUE INDEX applications_open ON applications (email_hash) WHERE status IN ('submitted', 'under_review', 'assessment', 'interview', 'waitlisted');

-- everything that happened to an application. shown = 1: the applicant sees it too (questions, tasks, their answers, the status)
CREATE TABLE application_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  application TEXT NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('status', 'note', 'question', 'assessment', 'answer', 'invite')),
  actor       INTEGER,                     -- null: the applicant
  text        TEXT NOT NULL DEFAULT '',
  shown       INTEGER NOT NULL DEFAULT 0,
  at          INTEGER NOT NULL
);
CREATE INDEX application_events_app ON application_events (application, id);

-- one sheet per reviewer. It never decides anything by itself
CREATE TABLE application_scores (
  application TEXT NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
  reviewer    INTEGER NOT NULL,
  scores      TEXT NOT NULL,
  comment     TEXT NOT NULL DEFAULT '',
  at          INTEGER NOT NULL,
  PRIMARY KEY (application, reviewer)
) WITHOUT ROWID;

-- people on trial and on the team. What they may do is users.roles, as before; this is the record around it
CREATE TABLE team_members (
  user_id     INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  state       TEXT NOT NULL CHECK (state IN ('probation', 'active', 'suspended', 'removed')),
  position    TEXT NOT NULL,
  supervisor  INTEGER,
  application TEXT,
  joined      INTEGER NOT NULL,
  trial_until INTEGER,
  confirmed   INTEGER,
  checklist   TEXT NOT NULL DEFAULT '{}',
  held        TEXT NOT NULL DEFAULT '',    -- the roles put aside while suspended
  was         TEXT,                        -- probation or active, before being suspended
  updated     INTEGER NOT NULL
);

-- what's filled in already on a Team ID that hasn't been used yet. Gone once it's used
CREATE TABLE team_presets (
  key  TEXT PRIMARY KEY,                   -- team_ids.key
  data TEXT NOT NULL
);

CREATE TABLE recruit_tries (net TEXT NOT NULL, day INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (net, day)) WITHOUT ROWID;   -- only today is kept
