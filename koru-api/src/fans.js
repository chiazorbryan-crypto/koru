// Public creator pages, likes and subscribers, for Koru Reader. No sign-in.
//
// GET  /v1/catalogue/creators?sort=new|popular&page=N   creators with a published work (Creators in the Reader): newest or most subscribed
// GET  /v1/catalogue/creators/<public id>   name, bio, links, picture, published works, how many subscribe
// POST /v1/catalogue/like       {target: work id, on, reader}
// GET  /v1/catalogue/likes/<code>                    how many like a series from another source (the code is made from its name there)
// POST /v1/catalogue/subscribe  {target: creator's public id, on, reader}
// POST /v1/catalogue/mine       {reader}     what this device likes and subscribes to
//
// - reader: a random code the Reader makes once and keeps on that device (32 hex). Only a code made from it is stored here,
//   which can't be turned back. It isn't connected to an account, to reading, or to the daily code that counts views.
// - One device counts once. One network can add at most 8 a day to the same work or creator, and 80 in all, which limits
//   made-up readers. The network is only known as that day's code (stats.js) and is deleted when the next day starts.
// - A creator without a published work has no page. Their bio, links and picture are the ones the team checked (studio.js),
//   so nothing a creator types goes straight to readers.
import { json, err, sha256 } from './util.js';
import { LIVE } from './catalogue.js';
import { dayCode, dayOf } from './stats.js';

const ID = /^[a-z0-9]{12}$/, OTHER = /^x[0-9a-f]{15}$/, READER = /^[0-9a-f]{32}$/, PER_TARGET = 8, PER_NETWORK = 80, MAX_MINE = 2000;
const parse = t => { try { return JSON.parse(t); } catch { return {}; } };
const works = owner => `SELECT publications.series_id FROM publications JOIN series s ON s.id = publications.series_id WHERE ${LIVE.replace('status', 'publications.status')} AND s.owner = ${owner}`;

// added to a list of publications: who made it and how many like it
export const EXTRA = `(SELECT c.pub_id FROM creator_profiles c JOIN series s ON s.owner = c.user_id WHERE s.id = publications.series_id AND c.status = 'active') AS maker, (SELECT COUNT(*) FROM fans f WHERE f.kind = 'like' AND f.target = publications.series_id) AS likes`;

const creatorOf = (env, id, now) => env.DB.prepare(`SELECT c.* FROM creator_profiles c WHERE c.pub_id = ?2 AND c.status = 'active' AND EXISTS (${works('c.user_id')})`).bind(now, id).first();
const subs = (env, id) => env.DB.prepare('SELECT COUNT(*) AS n FROM fans WHERE kind = \'sub\' AND target = ?').bind(id).first('n');
const likes = (env, id) => env.DB.prepare('SELECT COUNT(*) AS n FROM fans WHERE kind = \'like\' AND target = ?').bind(id).first('n');
export const VERIFIED = `(CASE WHEN c.verified_at IS NOT NULL THEN 1 ELSE 0 END)`;   // the creator's ✓ (verify.js)
const picture = (origin, id) => id ? `${origin}/v1/catalogue/avatars/${id}` : null;

export async function creatorPage({ env, id, origin, card, short }) {
  const now = Date.now(), c = await creatorOf(env, id, now); if (!c) return err(404, 'Not found');
  const rows = (await env.DB.prepare(`SELECT *, ${EXTRA} FROM publications WHERE series_id IN (${works('?2')}) ORDER BY updated DESC LIMIT 60`).bind(now, c.user_id).all()).results, list = rows.map(card), pub = parse(c.pub || '{}');
  return json({ id: c.pub_id, verified: !!c.verified_at, name: pub.pen_name || list[0]?.creator || c.pen_name, bio: pub.bio || '', links: pub.links || [], avatar: picture(origin, pub.avatar), banner: picture(origin, pub.banner), subscribers: await subs(env, c.pub_id), likes: list.reduce((a, w) => a + w.likes, 0), works: list }, 200, short);
}
// the Creators list: only creators with a published work, 24 a page
export async function creatorList({ env, url, origin, short }) {
  const now = Date.now(), page = Math.max(1, Math.min(200, Math.floor(Number(url.searchParams.get('page')) || 1))), popular = url.searchParams.get('sort') === 'popular';
  const rows = (await env.DB.prepare(`SELECT c.pub_id, c.pen_name, c.pub, ${VERIFIED} AS verified,
      (SELECT COUNT(*) FROM fans f WHERE f.kind = 'sub' AND f.target = c.pub_id) AS subs,
      (SELECT COUNT(*) FROM (${works('c.user_id')})) AS works,
      (SELECT MIN(p.first_at) FROM publications p WHERE p.series_id IN (${works('c.user_id')})) AS since
    FROM creator_profiles c WHERE c.status = 'active' AND c.pub_id IS NOT NULL AND EXISTS (${works('c.user_id')})
    ORDER BY ${popular ? 'subs DESC, since DESC' : 'since DESC'}, c.pub_id LIMIT 25 OFFSET ?2`).bind(now, (page - 1) * 24).all()).results;
  return json({ items: rows.slice(0, 24).map(r => { const pub = parse(r.pub || '{}'); return { id: r.pub_id, name: pub.pen_name || r.pen_name, bio: String(pub.bio || '').slice(0, 140), avatar: picture(origin, pub.avatar), subscribers: r.subs, works: r.works, since: r.since, verified: !!r.verified }; }), hasMore: rows.length > 24 }, 200, short);
}
// only a picture that was checked, of someone whose page can be opened
export async function avatar({ env, id }) {
  const c = await env.DB.prepare('SELECT user_id FROM creator_profiles WHERE status = \'active\' AND (json_extract(pub, \'$.avatar\') = ?1 OR json_extract(pub, \'$.banner\') = ?1)').bind(id).first(), o = c && await env.MEDIA.get('studio/' + id);
  if (!o) return err(404, 'Not found');
  return new Response(o.body, { headers: { 'Content-Type': o.httpMetadata?.contentType || 'application/octet-stream', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' } });
}

export const likesOf = async ({ env, id, short }) => json({ likes: await likes(env, id) }, 200, short);

export async function fans({ req, env, what }) {
  const text = await req.text(); if (text.length > 300) return err(400, 'Bad request');
  const b = parse(text) || {}, now = Date.now(); if (!READER.test(b.reader || '')) return err(400, 'Bad request');
  const who = (await sha256('fan|' + b.reader)).slice(0, 32);
  if (what === 'mine') { const rows = (await env.DB.prepare('SELECT kind, target FROM fans WHERE who = ? LIMIT ?').bind(who, MAX_MINE).all()).results; return json({ likes: rows.filter(r => r.kind === 'like').map(r => r.target), subs: rows.filter(r => r.kind === 'sub').map(r => r.target) }, 200, { 'Cache-Control': 'private, no-store' }); }
  const kind = what === 'like' ? 'like' : 'sub', t = b.target; if (!(ID.test(t || '') || (kind === 'like' && OTHER.test(t || ''))) || typeof b.on !== 'boolean') return err(400, 'Bad request');
  const total = () => kind === 'like' ? likes(env, t) : subs(env, t);
  if (!b.on) { await env.DB.prepare('DELETE FROM fans WHERE kind = ? AND target = ? AND who = ?').bind(kind, t, who).run(); return json({ on: false, total: await total() }); }   // always possible, also once it's gone
  const there = OTHER.test(t) ? true : kind === 'like' ? await env.DB.prepare(`SELECT 1 AS x FROM publications WHERE ${LIVE} AND series_id = ?2`).bind(now, t).first() : await creatorOf(env, t, now);
  if (!there) return err(404, 'Not found');
  if (await env.DB.prepare('SELECT 1 AS x FROM fans WHERE kind = ? AND target = ? AND who = ?').bind(kind, t, who).first()) return json({ on: true, total: await total() });
  const day = dayOf(now), { net } = await dayCode(req, env, day), one = start => env.DB.prepare('SELECT COUNT(*) AS n FROM view_seen WHERE day = ? AND who = ? AND chapter_id >= ? AND chapter_id < ?').bind(day, 'f' + net.slice(1), start, start + '~').first('n');
  const mark = `f:${kind}:${t}:`;
  // switching it on and off again isn't a new one
  if (!await one(mark + who)) {
    if (await one(mark) >= PER_TARGET || await one('f:') >= PER_NETWORK) return err(429, 'That\'s a lot from one network today. Try again tomorrow.');
    if ((await env.DB.prepare('SELECT COUNT(*) AS n FROM fans WHERE who = ?').bind(who).first('n')) >= MAX_MINE) return err(429, 'That\'s as many as one device can have.');
    await env.DB.prepare('INSERT OR IGNORE INTO view_seen (day, who, series_id, chapter_id) VALUES (?, ?, \'\', ?)').bind(day, 'f' + net.slice(1), mark + who).run();
  }
  await env.DB.prepare('INSERT OR IGNORE INTO fans (kind, target, who, at) VALUES (?, ?, ?, ?)').bind(kind, t, who, now).run();
  return json({ on: true, total: await total() });
}
