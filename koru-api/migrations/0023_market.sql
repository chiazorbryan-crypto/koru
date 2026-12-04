-- Koru Market, part one (Koru-plans/11): items creators make in Studio and sell for Koins in the Koin Shop.
-- A sale is a normal 'buy' row for the buyer and a 'release' row for the creator in koin_ledger (koins.js / market.js).
CREATE TABLE IF NOT EXISTS market_items (
  id TEXT PRIMARY KEY,                -- '<kind>.mk-<10 letters/digits>', also the item id in koin_owned and koin_ledger
  creator_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('theme', 'name', 'frame', 'badge')),
  name TEXT NOT NULL,
  about TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL CHECK (price BETWEEN 5 AND 500),
  data TEXT,                          -- JSON: a theme's colours and effect, a name effect's colours
  pic TEXT,                           -- R2 key (MEDIA) of a frame's or badge's picture
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'listed', 'rejected', 'removed')),
  note TEXT,                          -- the team's note to the creator
  reviewed_by INTEGER,
  reviewed_at INTEGER,
  sales INTEGER NOT NULL DEFAULT 0,
  earned INTEGER NOT NULL DEFAULT 0,  -- Koins the creator got from it, after Koru's fee
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  listed_at INTEGER
);
CREATE INDEX IF NOT EXISTS market_items_creator ON market_items (creator_id, updated);
CREATE INDEX IF NOT EXISTS market_items_status ON market_items (status, listed_at);
