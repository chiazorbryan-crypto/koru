-- How many people use Koru Reader. Only numbers: nothing here belongs to a person or a device. See src/active.js.
CREATE TABLE open_counts (
  period TEXT NOT NULL CHECK (period IN ('day', 'week', 'month')),
  key    TEXT NOT NULL,                  -- 2026-12-01, the week's Monday, or 2026-12
  app    TEXT NOT NULL CHECK (app IN ('windows', 'android')),
  n      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (period, key, app)
) WITHOUT ROWID;
-- made-up visits are kept small: how many one network added today. Deleted when the next day starts
CREATE TABLE open_net (day TEXT NOT NULL, net TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, net)) WITHOUT ROWID;
