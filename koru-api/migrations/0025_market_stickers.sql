-- Koru Market stickers: a fourth picture kind. Creators make stickers in Studio, the team checks them, people buy them in the
-- Koin Shop and send them in chat (only people who own one can send it: conversation.js checks). SQLite can't change a
-- CHECK, so the table is copied into one that allows 'sticker' (same columns, same rows, same indexes).
CREATE TABLE market_items_new (
  id TEXT PRIMARY KEY,
  creator_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('theme', 'name', 'frame', 'badge', 'sticker')),
  name TEXT NOT NULL,
  about TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL CHECK (price BETWEEN 5 AND 500),
  data TEXT,
  pic TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'listed', 'rejected', 'removed')),
  note TEXT,
  reviewed_by INTEGER,
  reviewed_at INTEGER,
  sales INTEGER NOT NULL DEFAULT 0,
  earned INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  listed_at INTEGER
);
INSERT INTO market_items_new (id, creator_id, kind, name, about, price, data, pic, status, note, reviewed_by, reviewed_at, sales, earned, created, updated, listed_at)
  SELECT id, creator_id, kind, name, about, price, data, pic, status, note, reviewed_by, reviewed_at, sales, earned, created, updated, listed_at FROM market_items;
DROP TABLE market_items;
ALTER TABLE market_items_new RENAME TO market_items;
CREATE INDEX IF NOT EXISTS market_items_creator ON market_items (creator_id, updated);
CREATE INDEX IF NOT EXISTS market_items_status ON market_items (status, listed_at);
