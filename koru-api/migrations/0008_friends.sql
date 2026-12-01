-- Friends. One row per pair, the smaller id first.
CREATE TABLE friends (
  low       INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  high      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  state     TEXT NOT NULL CHECK (state IN ('pending', 'friends', 'declined')),
  asked_by  INTEGER NOT NULL,
  created   INTEGER NOT NULL,
  changed   INTEGER NOT NULL,
  PRIMARY KEY (low, high),
  CHECK (low < high)
) WITHOUT ROWID;
CREATE INDEX friends_high ON friends (high);
CREATE INDEX users_nick ON users (nick COLLATE NOCASE);

-- People who already share a crew (12 people at most, the old server's limit) or a direct message are friends.
-- Bigger groups are communities: being in one doesn't make people friends.
INSERT OR IGNORE INTO friends (low, high, state, asked_by, created, changed)
SELECT a.user_id, b.user_id, 'friends', a.user_id, MIN(c.created), MIN(c.created)
FROM conversations c
JOIN conversation_members a ON a.conversation_id = c.id
JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id > a.user_id
WHERE (SELECT COUNT(*) FROM conversation_members x WHERE x.conversation_id = c.id) <= 12
  AND NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.user_id = a.user_id AND k.blocked_id = b.user_id) OR (k.user_id = b.user_id AND k.blocked_id = a.user_id))
GROUP BY a.user_id, b.user_id;

-- A crew of exactly two friends becomes their direct chat, with everything already in it. Its old name and the
-- messages stay. (If the two share several, the oldest; none if they already have a direct chat.)
UPDATE conversations SET kind = 'dm', owner = NULL,
  dm_key = (SELECT MIN(m.user_id) || ':' || MAX(m.user_id) FROM conversation_members m WHERE m.conversation_id = conversations.id)
WHERE id IN (
  SELECT id FROM (
    SELECT p.id, p.k, ROW_NUMBER() OVER (PARTITION BY p.k ORDER BY p.created, p.id) AS n FROM (
      SELECT c.id, c.created, MIN(m.user_id) || ':' || MAX(m.user_id) AS k, MIN(m.user_id) AS low, MAX(m.user_id) AS high
      FROM conversations c JOIN conversation_members m ON m.conversation_id = c.id
      WHERE c.kind = 'crew' GROUP BY c.id HAVING COUNT(*) = 2
    ) p JOIN friends f ON f.low = p.low AND f.high = p.high AND f.state = 'friends'
  ) WHERE n = 1 AND k NOT IN (SELECT dm_key FROM conversations WHERE dm_key IS NOT NULL)
);
UPDATE conversation_members SET role = 'member' WHERE role != 'member' AND conversation_id IN (SELECT id FROM conversations WHERE kind = 'dm');
DELETE FROM invites WHERE conversation_id IN (SELECT id FROM conversations WHERE kind = 'dm');
