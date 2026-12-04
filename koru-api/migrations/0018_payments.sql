-- Buying Koins with a card (koru-api pay.js). One row per checkout started; Koins are added (a 'buy' row in koin_ledger
-- with request 'pay_<reference>', so a payment can never count twice) only once the payment provider confirms it.
CREATE TABLE IF NOT EXISTS koin_payments (
  reference TEXT PRIMARY KEY,         -- ours, sent to the provider
  provider TEXT NOT NULL DEFAULT 'paystack',
  mode TEXT NOT NULL,                 -- 'test' or 'live' (which key started it)
  user_id INTEGER NOT NULL,
  pack TEXT NOT NULL,
  koins INTEGER NOT NULL CHECK (koins > 0),
  amount INTEGER NOT NULL CHECK (amount > 0),   -- in the smallest unit (kobo)
  currency TEXT NOT NULL,
  usd REAL NOT NULL,                  -- the pack's dollar price at the time
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
  record TEXT,                        -- the koin_ledger row that added the Koins
  created INTEGER NOT NULL,
  paid_at INTEGER
);
CREATE INDEX IF NOT EXISTS koin_payments_user ON koin_payments (user_id, created DESC);
