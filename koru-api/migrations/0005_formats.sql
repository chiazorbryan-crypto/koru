-- More comic formats. The old column keeps how a work is read (manga = pages, manhwa = one long scroll), because its
-- CHECK can't be changed in place; the new one keeps which named format it is ('' = the same as the old column).
ALTER TABLE series ADD COLUMN layout TEXT NOT NULL DEFAULT '';
