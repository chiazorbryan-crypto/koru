-- Koins (Koru-plans/10 and 11): Koru's own in-app currency. The server keeps every balance; the app only shows them.
-- Real-money buying is not switched on: Koins come from the sign-up bonus and grants by a lead.
-- Gifts: anyone can send Koins to a Koru ID, within daily limits (koins.js); official payments go through escrow (koin_holds).

-- Every Koin movement, for good. Rows are never changed or deleted (the triggers below refuse it); a mistake is fixed
-- with a new row that points at the old one.
CREATE TABLE IF NOT EXISTS koin_ledger (
  id TEXT PRIMARY KEY,                -- the record's number, shown to the person
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('bonus', 'grant', 'gift', 'buy', 'spend', 'hold', 'release', 'refund', 'fee', 'correction')),
  promo INTEGER NOT NULL DEFAULT 0,   -- change in free Koins (bonus, grants): spendable, never cashed out
  earned INTEGER NOT NULL DEFAULT 0,  -- change in Koins earned from other people (Market, later)
  bought INTEGER NOT NULL DEFAULT 0,  -- change in Koins bought with real money (not switched on)
  balance INTEGER NOT NULL,           -- spendable balance after this row
  item TEXT,                          -- what it was for (a store item, a Market order)
  ref TEXT,                           -- a related record (the hold, the row being corrected)
  note TEXT,
  by_user INTEGER,                    -- who did it, when it wasn't the person themself (a lead's grant); for a gift, the other person
  request TEXT,                       -- the app's one-time request id: the same request never counts twice
  created INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS koin_ledger_request ON koin_ledger (user_id, request) WHERE request IS NOT NULL;
CREATE INDEX IF NOT EXISTS koin_ledger_user ON koin_ledger (user_id, created DESC);
CREATE TRIGGER IF NOT EXISTS koin_ledger_no_update BEFORE UPDATE ON koin_ledger BEGIN SELECT RAISE(ABORT, 'Koin records never change'); END;
CREATE TRIGGER IF NOT EXISTS koin_ledger_no_delete BEFORE DELETE ON koin_ledger BEGIN SELECT RAISE(ABORT, 'Koin records are never deleted'); END;

-- The balances, kept in step with the ledger in the same transaction. They can never go below zero, so spending
-- more than you have fails as a whole (nothing is half-done).
CREATE TABLE IF NOT EXISTS koin_wallets (
  user_id INTEGER PRIMARY KEY,
  promo INTEGER NOT NULL DEFAULT 0 CHECK (promo >= 0),
  earned INTEGER NOT NULL DEFAULT 0 CHECK (earned >= 0),
  bought INTEGER NOT NULL DEFAULT 0 CHECK (bought >= 0),
  held INTEGER NOT NULL DEFAULT 0 CHECK (held >= 0),   -- reserved for Market orders (escrow), not spendable
  updated INTEGER NOT NULL
);

-- What each account owns from the store. Things you keep have qty 1; things you use up (streak restores) count down.
CREATE TABLE IF NOT EXISTS koin_owned (
  user_id INTEGER NOT NULL,
  item TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1 CHECK (qty >= 0),
  created INTEGER NOT NULL,
  PRIMARY KEY (user_id, item)
);

-- Escrow: Koins reserved from a buyer for a seller until the order is approved (released) or cancelled (refunded).
-- Market isn't open; this is ready for it.
CREATE TABLE IF NOT EXISTS koin_holds (
  id TEXT PRIMARY KEY,
  payer INTEGER NOT NULL,
  payee INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  promo INTEGER NOT NULL DEFAULT 0, earned INTEGER NOT NULL DEFAULT 0, bought INTEGER NOT NULL DEFAULT 0,   -- where the Koins came from
  fee INTEGER NOT NULL DEFAULT 0,     -- Koru's share, taken only when released
  status TEXT NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'released', 'refunded')),
  ref TEXT,                           -- the Market order
  created INTEGER NOT NULL,
  settled INTEGER
);
CREATE INDEX IF NOT EXISTS koin_holds_payer ON koin_holds (payer, status);
CREATE INDEX IF NOT EXISTS koin_holds_payee ON koin_holds (payee, status);
