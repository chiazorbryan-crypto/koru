-- Public creator pages, likes and subscribers.
ALTER TABLE creator_profiles ADD COLUMN pub_id TEXT;      -- the creator's public id: random, says nothing about their account
ALTER TABLE creator_profiles ADD COLUMN avatar TEXT;      -- their profile picture (studio/<id> in storage)
ALTER TABLE creator_profiles ADD COLUMN asked INTEGER;    -- when they asked for it to be shown to readers
ALTER TABLE creator_profiles ADD COLUMN pub TEXT;         -- JSON: the bio, links and picture readers see, as the team checked them
ALTER TABLE creator_profiles ADD COLUMN pub_at INTEGER;
UPDATE creator_profiles SET pub_id = lower(hex(randomblob(6)));
CREATE UNIQUE INDEX creator_profiles_pub ON creator_profiles (pub_id);

-- who = a code made from a random one the Reader keeps on that device. Nothing about the person, and no address.
CREATE TABLE fans (
  kind   TEXT NOT NULL CHECK (kind IN ('like', 'sub')),
  target TEXT NOT NULL,                                   -- like: a work; sub: a creator's public id
  who    TEXT NOT NULL,
  at     INTEGER NOT NULL,
  PRIMARY KEY (kind, target, who)
) WITHOUT ROWID;
CREATE INDEX fans_who ON fans (who);
