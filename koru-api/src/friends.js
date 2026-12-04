// Friends: find someone by username, ask, accept. Two friends share one direct message (a conversation of kind 'dm').
// One row per pair in `friends`, the smaller id first. A direct message between people who aren't friends (any more)
// is closed: both can still read it, nobody can write in it or see the other's presence.
import { json, err, clean, rand, person, card } from './util.js';

const MAX_FRIENDS = 200, MAX_WAITING = 50, ASKS_PER_HOUR = 20, AGAIN_MS = 7 * 86400e3, SEARCHES_PER_MIN = 40;
export const pair = (a, b) => (a < b ? [a, b] : [b, a]);
export const dmKey = (a, b) => pair(a, b).join(':');

// What anyone signed in may see. Status, custom status and what they read are for friends (and people in the same crew).
const open = u => { const p = person(u); return { id: p.id, login: p.login, name: p.name, avatar: p.avatar, color: p.color, ...(p.look ? { look: p.look } : {}), ...(p.earned ? { earned: p.earned } : {}) }; };   // look: the Koin frame, name effect and theme; earned badges (badges.js): meant to be seen
export function openCard(u) {
  const c = card(u), s = c.stats;
  return { ...open(u), bio: c.bio, pronouns: c.pronouns, banner: c.banner, theme: c.theme, joined: c.joined, stats: s ? { streak: s.streak, chapters: s.chapters, hours: s.hours, badges: s.badges } : null };
}
// someone who has used Koru themselves (not only looked up on GitHub by somebody else)
const USED = '(u.nick IS NOT NULL OR EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id))';
const NOT_BLOCKED = 'NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.user_id = ?1 AND k.blocked_id = u.id) OR (k.user_id = u.id AND k.blocked_id = ?1))';

export const areFriends = async (one, env, a, b) => { const [l, h] = pair(a, b); return !!(await one(env, 'SELECT 1 AS x FROM friends WHERE low = ? AND high = ? AND state = \'friends\'', l, h)); };
// the one direct message of two people, made when needed
export async function ensureDm({ one }, env, a, b) {
  const key = dmKey(a, b), t = Date.now(), id = rand(8);
  const c = await one(env, 'SELECT id FROM conversations WHERE dm_key = ?', key);
  if (c) return c.id;
  // made in one go; if two requests race, the second finds the first one's
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO conversations (id, kind, name, owner, dm_key, created) VALUES (?, \'dm\', NULL, NULL, ?, ?)').bind(id, key, t),
    env.DB.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role, added, added_by) SELECT c.id, u.id, \'member\', ?, ? FROM conversations c, users u WHERE c.dm_key = ? AND u.id IN (?, ?)').bind(t, a, key, a, b)
  ]);
  return (await one(env, 'SELECT id FROM conversations WHERE dm_key = ?', key))?.id || null;
}
const relation = (row, me) => !row ? 'none' : row.state === 'friends' ? 'friends' : row.state === 'pending' ? (row.asked_by === me ? 'outgoing' : 'incoming') : 'none';

// everything the friends list needs
export async function friendsOf(h, env, me) {
  const rows = await h.all(env, `SELECT u.*, f.state AS f_state, f.asked_by AS f_by, f.changed AS f_at, c.id AS f_conv FROM friends f
    JOIN users u ON u.id = CASE WHEN f.low = ?1 THEN f.high ELSE f.low END
    LEFT JOIN conversations c ON c.dm_key = f.low || ':' || f.high
    WHERE (f.low = ?1 OR f.high = ?1) AND f.state != 'declined' ORDER BY f.changed DESC`, me.id);
  const out = { friends: [], incoming: [], outgoing: [] };
  let make = 6;   // missing chats are made a few at a time (a Worker may only make 50 queries); the rest next time
  for (const r of rows) {
    if (r.f_state === 'friends') { const p = person(r); out.friends.push({ ...open(r), custom: p.custom, reading: card(r).stats?.reading || null, conv: r.f_conv || (make-- > 0 ? await ensureDm(h, env, me.id, r.id) : null), since: r.f_at }); }
    else out[r.f_by === me.id ? 'outgoing' : 'incoming'].push({ ...open(r), at: r.f_at });
  }
  return out;
}

const searches = new Map();   // per person, this minute (in memory: only a brake)
function tooFast(id) {
  const min = Math.floor(Date.now() / 60e3); let s = searches.get(id);
  if (!s || s.min !== min) { if (searches.size > 5000) searches.clear(); s = { min, n: 0 }; searches.set(id, s); }
  return ++s.n > SEARCHES_PER_MIN;
}

// from /v1 routes; answers null when the path isn't about friends
export async function friends({ env, req, path, M, me, url, ctx, h }) {
  const { one, all, run, audit, notify, body, tell } = h;
  let m;
  const row = id => { const [l, hi] = pair(me.id, id); return one(env, 'SELECT * FROM friends WHERE low = ? AND high = ?', l, hi); };
  const answer = async (state, u) => json({ state, user: open(u), ...(await friendsOf(h, env, me)) });
  const made = async (u, asker) => {
    const conv = await ensureDm(h, env, me.id, u.id);
    await tell(env, conv);   // an old chat of theirs opens again
    ctx.waitUntil(Promise.all([audit(env, me.id, 'friend.accept', u.id), notify(env, asker, 'friend_accept', { user: me.id, name: person(me).name })]));
    return answer('friends', u);
  };
  const full = async id => (await one(env, 'SELECT COUNT(*) AS n FROM friends WHERE (low = ?1 OR high = ?1) AND state = \'friends\'', id)).n >= MAX_FRIENDS;
  // only the one who was asked can accept; does nothing if it was taken back meanwhile
  const accept = async id => { const [l, hi] = pair(me.id, id); return (await run(env, 'UPDATE friends SET state = \'friends\', changed = ? WHERE low = ? AND high = ? AND state = \'pending\' AND asked_by = ?', Date.now(), l, hi, id)).meta.changes === 1; };

  if (path === '/people' && M === 'GET') {
    const q = clean(url.searchParams.get('q') || '', 40).trim().replace(/^@/, '');
    if (q.length < 2) return json({ people: [] });
    if (tooFast(me.id)) return err(429, 'Slow down a little.');
    const like = q.replace(/[%_\\]/g, '\\$&') + '%';
    const rows = await all(env, `SELECT u.*, f.state, f.asked_by FROM users u
      LEFT JOIN friends f ON f.low = MIN(u.id, ?1) AND f.high = MAX(u.id, ?1)
      WHERE u.id != ?1 AND (u.login LIKE ?2 ESCAPE '\\' OR u.nick LIKE ?2 ESCAPE '\\' OR u.nick LIKE ?3 ESCAPE '\\') AND ${USED} AND ${NOT_BLOCKED}
      ORDER BY (u.login = ?4 COLLATE NOCASE) DESC, (COALESCE(u.nick, '') = ?4 COLLATE NOCASE) DESC, LENGTH(u.login), u.login LIMIT 20`, me.id, like, '% ' + like, q);
    return json({ people: rows.map(r => ({ ...open(r), state: relation(r.state ? r : null, me.id) })) });
  }
  if (path === '/me/friends' && M === 'GET') return json(await friendsOf(h, env, me));

  if (path === '/friends/requests' && M === 'POST') {
    const id = Number((await body(req)).userId);
    if (!Number.isSafeInteger(id) || id <= 0) return err(400, 'Who?');
    if (id === me.id) return err(400, 'That\'s you.');
    const u = await one(env, `SELECT u.* FROM users u WHERE u.id = ?2 AND ${USED} AND ${NOT_BLOCKED}`, me.id, id);
    if (!u) return err(404, 'Nobody in Koru has that username.');
    let r = await row(id);
    if (r?.state === 'friends') return answer('friends', u);
    if (r?.state === 'pending' && r.asked_by === me.id) return answer('outgoing', u);
    if (r?.state === 'declined' && r.asked_by === me.id && r.changed > Date.now() - AGAIN_MS) return err(429, 'You asked them not long ago. Try again in a few days.');
    if (await full(me.id)) return err(400, `You have ${MAX_FRIENDS} friends already, that's the most.`);
    if (r?.state === 'pending') { if (await full(id)) return err(400, 'They have too many friends already.'); if (await accept(id)) return made(u, id); r = await row(id); }   // they asked you too: friends at once
    const waiting = await one(env, 'SELECT COUNT(*) AS n FROM friends WHERE (low = ?1 OR high = ?1) AND state = \'pending\' AND asked_by = ?1', me.id);
    if (waiting.n >= MAX_WAITING) return err(400, 'You have a lot of requests waiting. Let people answer those first.');
    const asked = await one(env, 'SELECT COUNT(*) AS n FROM audit_log WHERE actor = ? AND action = \'friend.ask\' AND at > ?', me.id, Date.now() - 3600e3);
    if (asked.n >= ASKS_PER_HOUR) return err(429, 'That\'s a lot of requests. Try again in an hour.');
    const [l, hi] = pair(me.id, id), t = Date.now();
    await audit(env, me.id, 'friend.ask', id);
    // if they asked at the very same moment, their row is kept and this accepts it
    await run(env, 'INSERT INTO friends (low, high, state, asked_by, created, changed) VALUES (?1, ?2, \'pending\', ?3, ?4, ?4) ON CONFLICT (low, high) DO UPDATE SET state = \'pending\', asked_by = ?3, created = ?4, changed = ?4 WHERE friends.state = \'declined\'', l, hi, me.id, t);
    r = await row(id);
    if (r?.state === 'pending' && r.asked_by === id) { if (await accept(id)) return made(u, id); r = await row(id); }
    if (r?.state === 'pending') ctx.waitUntil(notify(env, id, 'friend_request', { user: me.id, name: person(me).name }));
    return answer(relation(r, me.id), u);
  }
  if ((m = path.match(/^\/friends\/requests\/(\d{1,12})(\/accept|\/decline)?$/))) {
    const id = Number(m[1]), [l, hi] = pair(me.id, id);
    const u = await one(env, 'SELECT * FROM users WHERE id = ?', id);
    if (!u) return err(404, 'Not found');
    if (m[2] === '/accept' && M === 'POST') {
      const r = await row(id);
      if (r?.state === 'friends') return answer('friends', u);   // tapped twice
      if (relation(r, me.id) !== 'incoming') return err(404, 'That request isn\'t there any more.');
      if (await h.blocked(env, me.id, id)) return err(403, 'You can\'t add this person.');
      if (await full(me.id) || await full(id)) return err(400, 'One of you has too many friends already.');
      if (await accept(id)) return made(u, id);
      return (await row(id))?.state === 'friends' ? answer('friends', u) : err(404, 'That request isn\'t there any more.');   // (tapped twice at once)
    }
    if (m[2] === '/decline' && M === 'POST') {
      await run(env, 'UPDATE friends SET state = \'declined\', changed = ? WHERE low = ? AND high = ? AND state = \'pending\' AND asked_by = ?', Date.now(), l, hi, id);
      return answer('none', u);
    }
    if (!m[2] && M === 'DELETE') {   // take your own request back
      await run(env, 'DELETE FROM friends WHERE low = ? AND high = ? AND state = \'pending\' AND asked_by = ?', l, hi, me.id);
      return answer('none', u);
    }
  }
  if ((m = path.match(/^\/friends\/(\d{1,12})$/)) && M === 'DELETE') {
    const u = await one(env, 'SELECT * FROM users WHERE id = ?', Number(m[1]));
    if (!u) return err(404, 'Not found');
    await unfriend(h, env, me.id, u.id, ['friends']);
    ctx.waitUntil(audit(env, me.id, 'friend.remove', u.id));
    return answer('none', u);
  }
  return null;
}

// ends it and closes their chat (also used when someone is blocked)
export async function unfriend({ one, run, tell }, env, a, b, states = ['friends', 'pending']) {
  const [l, hi] = pair(a, b);
  await run(env, `DELETE FROM friends WHERE low = ? AND high = ? AND state IN (${states.map(s => `'${s}'`).join(', ')})`, l, hi);
  const c = await one(env, 'SELECT id FROM conversations WHERE dm_key = ?', dmKey(a, b));
  if (c) await tell(env, c.id);
}

// After the move from the old server (scripts/restore.mjs): the people of each moved crew become friends, and a crew
// of two becomes their direct chat. The same as migration 0008, for crews that arrive later. Only the crews it's given.
export async function crewsToFriends({ one, all, run, tell }, env, ids) {
  const out = { friends: 0, chats: 0 };
  for (const id of ids) {
    const c = await one(env, 'SELECT * FROM conversations WHERE id = ? AND kind = \'crew\'', id);
    const who = c ? (await all(env, 'SELECT user_id FROM conversation_members WHERE conversation_id = ? ORDER BY user_id', id)).map(x => x.user_id) : [];
    if (who.length < 2 || who.length > 12) continue;
    out.friends += (await run(env, `INSERT INTO friends (low, high, state, asked_by, created, changed)
      SELECT a.user_id, b.user_id, 'friends', a.user_id, ?2, ?2 FROM conversation_members a JOIN conversation_members b ON b.conversation_id = a.conversation_id AND b.user_id > a.user_id
      WHERE a.conversation_id = ?1 AND NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.user_id = a.user_id AND k.blocked_id = b.user_id) OR (k.user_id = b.user_id AND k.blocked_id = a.user_id))
      ON CONFLICT (low, high) DO UPDATE SET state = 'friends' WHERE friends.state != 'friends'`, id, c.created)).meta.changes;
    if (who.length !== 2 || !(await areFriends(one, env, who[0], who[1])) || await one(env, 'SELECT 1 AS x FROM conversations WHERE dm_key = ?', dmKey(who[0], who[1]))) continue;
    await env.DB.batch([
      env.DB.prepare('UPDATE conversations SET kind = \'dm\', owner = NULL, dm_key = ? WHERE id = ?').bind(dmKey(who[0], who[1]), id),
      env.DB.prepare('UPDATE conversation_members SET role = \'member\' WHERE conversation_id = ?').bind(id),
      env.DB.prepare('DELETE FROM invites WHERE conversation_id = ?').bind(id)
    ]);
    await tell(env, id);
    out.chats++;
  }
  return out;
}
