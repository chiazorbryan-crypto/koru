-- Better numbers for Studio's People page (active.js), still without knowing who: one total per day, app and measure.
-- Measures: 'new' (Readers opened for the first time), 'reported' (Readers that sent a day's summary), 'readers' (of those, ones that read),
-- 'minutes', 'chapters', 'sessions', 'crashes', and 'use:<page>' (Readers that opened that page that day). Nothing per person or device.
CREATE TABLE IF NOT EXISTS day_totals (
  day TEXT NOT NULL,
  app TEXT NOT NULL,
  metric TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, app, metric)
) WITHOUT ROWID;
