// How published works are doing: counted for creators, without following any single reader.
//
// POST /v1/catalogue/count {series, chapter, done}   from Koru Reader, no sign-in and nothing about the person
//   - a view: a chapter was open for a few seconds. One person counts once per chapter per day.
//   - done: the same person reached the end of it that day.
//   - reader: a random code the Reader makes new every day, so every reader counts, also two on one Wi-Fi, and one who
//     changes network counts once. One network can bring at most 40 of them a day; after that (and for readers without a
//     code) the network counts as one. That limits made-up readers.
//   - The code, or the network address, is mixed with a random text that exists for one day (UTC) and turned into one that
//     can't be turned back. Codes and the random text are deleted when the next day starts, so
//     nobody can be followed from one day to the next. The address itself is never stored.
// GET /v1/studio/dashboard?days=   a creator's own works only
import { json, err, rand, sha256 } from './util.js';
import { LIVE } from './catalogue.js';

const DAY = 864e5, ID = /^[a-z2-9]{12}$/, MAX_A_DAY = 400, MAX_PER_NETWORK = 40;   // chapters one reader, and readers one network, can count in a day
export const dayOf = t => new Date(t).toISOString().slice(0, 10);
const parse = t => { try { return JSON.parse(t); } catch { return {}; } };

// an IPv6 home gets a whole range of addresses: count the range
export const network = ip => ip.includes(':') ? expand6(ip).slice(0, 4).join(':') : ip;
function expand6(ip) {
  const [a, b] = ip.split('%')[0].split('::'), A = a ? a.split(':') : [], B = b ? b.split(':') : [];
  return (b === undefined ? A : [...A, ...Array(Math.max(0, 8 - A.length - B.length)).fill('0'), ...B]).map(x => (parseInt(x, 16) || 0).toString(16));
}

// today's code for the network someone is on, and the random text it's mixed with
export async function dayCode(req, env, day) {
  // tests on the test server can stand in for different readers
  const test = env.ENVIRONMENT === 'dev' && env.TEST_LOGIN_KEY && req.headers.get('X-Test-Key') === env.TEST_LOGIN_KEY && req.headers.get('X-Test-Reader');
  const who0 = test ? 'test:' + test : network(req.headers.get('CF-Connecting-IP') || '');
  let salt = await env.DB.prepare('SELECT salt FROM view_days WHERE day = ?').bind(day).first('salt');
  if (!salt) {
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO view_days (day, salt) VALUES (?, ?)').bind(day, rand(32)),
      env.DB.prepare('DELETE FROM view_days WHERE day < ?').bind(day),
      env.DB.prepare('DELETE FROM view_seen WHERE day < ?').bind(day)
    ]);
    salt = await env.DB.prepare('SELECT salt FROM view_days WHERE day = ?').bind(day).first('salt');
  }
  return { salt, net: (await sha256(salt + '|' + who0)).slice(0, 24) };
}

export async function count(req, env) {
  const text = await req.text();
  if (text.length > 300) return err(400, 'Bad request');
  const b = parse(text), now = Date.now(), day = dayOf(now);
  if (!b || !ID.test(b.series || '') || !ID.test(b.chapter || '')) return err(400, 'Bad request');
  const pub = await env.DB.prepare(`SELECT data FROM publications WHERE ${LIVE} AND series_id = ?2`).bind(now, b.series).first();
  if (!pub || !(parse(pub.data).chapters || []).some(c => c.id === b.chapter)) return err(404, 'Not found');
  const { salt, net: netWho } = await dayCode(req, env, day);
  let who = netWho;
  if (typeof b.reader === 'string' && /^[0-9a-f]{16}$/.test(b.reader)) {
    const mine = (await sha256(salt + '|reader|' + b.reader)).slice(0, 24), one = (sql, ...v) => env.DB.prepare(sql).bind(...v).first('n');
    if (await one('SELECT COUNT(*) AS n FROM view_seen WHERE day = ? AND who = ?', day, mine)) who = mine;   // known today, on whichever network
    else if (b.done !== true && await one('SELECT COUNT(*) AS n FROM view_seen WHERE day = ? AND who = ? AND chapter_id LIKE \'r:%\'', day, netWho) < MAX_PER_NETWORK) {
      await env.DB.prepare('INSERT OR IGNORE INTO view_seen (day, who, series_id, chapter_id) VALUES (?, ?, \'\', ?)').bind(day, netWho, 'r:' + mine).run();
      who = mine;
    }
  }
  const add = (chapter, col) => env.DB.prepare(`INSERT INTO stats_daily (day, series_id, chapter_id, ${col}) VALUES (?, ?, ?, 1) ON CONFLICT (day, series_id, chapter_id) DO UPDATE SET ${col} = ${col} + 1`).bind(day, b.series, chapter).run();
  const changed = async (sql, ...v) => (await env.DB.prepare(sql).bind(...v).run()).meta.changes > 0;
  if (b.done === true) {   // only after a view counted the same day
    if (await changed('UPDATE view_seen SET done = 1 WHERE day = ? AND who = ? AND chapter_id = ? AND done = 0', day, who, b.chapter)) await add(b.chapter, 'done');
    return json({ ok: true });
  }
  if ((await env.DB.prepare('SELECT COUNT(*) AS n FROM view_seen WHERE day = ? AND who = ? AND chapter_id NOT LIKE \'r:%\'').bind(day, who).first('n')) >= MAX_A_DAY) return json({ ok: true });
  if (await changed('INSERT OR IGNORE INTO view_seen (day, who, series_id, chapter_id) VALUES (?, ?, ?, ?)', day, who, b.series, b.chapter)) {
    await add(b.chapter, 'views');
    // chapter_id '' = the whole work: its readers that day
    if (await changed('INSERT OR IGNORE INTO view_seen (day, who, series_id, chapter_id) VALUES (?, ?, ?, ?)', day, who, b.series, 's:' + b.series)) await add('', 'readers');
  }
  return json({ ok: true });
}

// owner: a creator's id, or null for every published work (the Koru team's view)
// team: someone on the team looking at a creator's: published works only, so a draft's title never shows
export async function dashboard({ env, url, h, owner, team = false }) {
  const days = [7, 28, 90, 365].includes(Number(url.searchParams.get('days'))) ? Number(url.searchParams.get('days')) : 28;
  const now = Date.now(), to = dayOf(now), from = dayOf(now - (days - 1) * DAY), before = dayOf(now - (2 * days - 1) * DAY);
  const { all } = h, mine = owner == null ? 'SELECT series_id FROM publications' : 'SELECT id FROM series WHERE owner = ?' + (team ? ' AND id IN (SELECT series_id FROM publications)' : ''), own = owner == null ? [] : [owner];
  const [works, chapters, daily, byChapter, prev, ever, likes, subs] = await Promise.all([
    all(env, 'SELECT s.id, s.title, COALESCE(NULLIF(s.layout, \'\'), s.format) AS format, p.status AS pub, p.publish_at, p.data FROM series s LEFT JOIN publications p ON p.series_id = s.id WHERE ' + (owner == null ? 'p.series_id IS NOT NULL' : 's.owner = ?' + (team ? ' AND p.series_id IS NOT NULL' : '')) + ' ORDER BY s.updated DESC LIMIT 500', ...own),
    all(env, `SELECT id, series_id, number, title FROM chapters WHERE series_id IN (${mine})`, ...own),
    all(env, `SELECT day, series_id, SUM(views) AS views, SUM(done) AS done, SUM(readers) AS readers FROM stats_daily WHERE day >= ? AND day <= ? AND series_id IN (${mine}) GROUP BY day, series_id ORDER BY day`, from, to, ...own),
    all(env, `SELECT series_id, chapter_id, SUM(views) AS views, SUM(done) AS done FROM stats_daily WHERE day >= ? AND day <= ? AND chapter_id != '' AND series_id IN (${mine}) GROUP BY series_id, chapter_id`, from, to, ...own),
    all(env, `SELECT series_id, SUM(views) AS views, SUM(done) AS done, SUM(readers) AS readers FROM stats_daily WHERE day >= ? AND day < ? AND series_id IN (${mine}) GROUP BY series_id`, before, from, ...own),
    all(env, `SELECT series_id, SUM(views) AS views FROM stats_daily WHERE series_id IN (${mine}) GROUP BY series_id`, ...own),
    all(env, `SELECT target AS series_id, COUNT(*) AS n, SUM(at >= ${now - days * DAY}) AS fresh FROM fans WHERE kind = 'like' AND target IN (${mine}) GROUP BY target`, ...own),
    all(env, `SELECT COUNT(*) AS n, COALESCE(SUM(at >= ${now - days * DAY}), 0) AS fresh FROM fans WHERE kind = 'sub'` + (owner == null ? '' : ' AND target = (SELECT pub_id FROM creator_profiles WHERE user_id = ?)'), ...own)
  ]);
  return json({
    days, from, to,
    works: works.map(w => {
      const data = parse(w.data || '{}'), live = new Set((data.chapters || []).map(c => c.id));
      return { id: w.id, title: w.title, format: w.format, cover: data.cover || null, status: w.pub === 'published' && w.publish_at > now ? 'scheduled' : w.pub || null, live: live.size,
        chapters: chapters.filter(c => c.series_id === w.id && live.has(c.id)).sort((a, b) => a.number - b.number).map(c => ({ id: c.id, number: c.number, title: c.title })) };
    }),
    daily, byChapter, prev, ever, likes, subs: subs[0] || { n: 0, fresh: 0 }
  }, 200, { 'Cache-Control': 'private, no-store' });
}
