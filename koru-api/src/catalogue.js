// Koru's public catalogue: what Koru Reader reads. No sign-in needed, read-only, and only published works whose time
// has come and whose rights haven't run out. A draft, a paused work and a made-up id all answer the same: not found.
import { json, err, clean } from './util.js';
import { count } from './stats.js';
import { report } from './reports.js';
import { EXTRA, creatorPage, creatorList, avatar, fans, likesOf } from './fans.js';

export const LIVE = 'status = \'published\' AND publish_at <= ?1 AND (rights_until IS NULL OR rights_until > ?1)';
export const LABELS = { independent: 'Published independently through Koru', originals: 'Koru Original', koru: 'Published by Koru', licensed: 'Licensed publication' };
const PER = 24, parse = t => { try { return JSON.parse(t); } catch { return {}; } };
const outBy = (d, now) => (d.chapters || []).filter(c => !(c.at > now));   // a scheduled chapter stays hidden until its time
const short = { 'Cache-Control': 'public, max-age=60' };   // a pause shows within a minute

export async function catalogue({ req, env, path, M, url, origin }) {
  const p = path.slice('/catalogue'.length) || '/', now = Date.now();
  if (p === '/count' && M === 'POST') return count(req, env);   // a view, with nothing about the person
  if ((p === '/like' || p === '/subscribe' || p === '/mine') && M === 'POST') return fans({ req, env, what: p.slice(1) });
  if (p === '/report' && M === 'POST') return report({ req, env });
  if (M !== 'GET') return err(405, 'Read only');
  const file = id => id ? `${origin}/v1/catalogue/files/${id}` : null;
  const card = r => { const d = parse(r.data); return { id: r.series_id, title: r.title, creator: d.creator, cover: file(d.cover), synopsis: d.synopsis.slice(0, 200), genres: d.genres, format: String(d.format || '').replace(/^own:/, ''), reads: d.reads || (d.format === 'manhwa' ? 'scroll' : 'pages'), rating: d.rating, label: LABELS[r.label], latest: outBy(d, now).at(-1)?.number ?? null, updated: Math.max(r.updated || 0, outBy(d, now).at(-1)?.at || 0), first: r.first_at, maker: r.maker || null, likes: r.likes || 0 }; };
  if (p === '/' || p === '') {
    const page = Math.max(1, Math.min(500, Math.floor(Number(url.searchParams.get('page')) || 1))), q = clean(url.searchParams.get('q') || '', 60).trim(), by = url.searchParams.get('sort'), sort = by === 'new' ? 'first_at' : by === 'popular' ? '(SELECT COALESCE(SUM(d.views), 0) FROM stats_daily d WHERE d.series_id = publications.series_id AND d.day >= ?5)' : 'updated';
    const like = '%' + q.replace(/[%_\\]/g, '\\$&') + '%';
    const rows = (await env.DB.prepare(`SELECT *, ${EXTRA} FROM publications WHERE ${LIVE} AND (?2 = '' OR title LIKE ?3 ESCAPE '\\' OR json_extract(data, '$.creator') LIKE ?3 ESCAPE '\\') ORDER BY ${sort} DESC, updated DESC, series_id LIMIT ${PER + 1} OFFSET ?4`).bind(now, q, like, (page - 1) * PER, ...(by === 'popular' ? [new Date(now - 27 * 864e5).toISOString().slice(0, 10)] : [])).all()).results;
    return json({ items: rows.slice(0, PER).map(card), hasMore: rows.length > PER }, 200, short);
  }
  let m;
  if ((m = p.match(/^\/([a-z2-9]{12})$/))) {
    const r = await env.DB.prepare(`SELECT *, ${EXTRA} FROM publications WHERE ${LIVE} AND series_id = ?2`).bind(now, m[1]).first();
    if (!r) return err(404, 'Not found');
    const d = parse(r.data);
    return json({ ...card(r), synopsis: d.synopsis, contributors: d.contributors, language: d.language, chapters: outBy(d, now).map(c => ({ id: c.id, number: c.number, title: c.title, date: c.at, pages: c.pages.length })) }, 200, short);
  }
  if ((m = p.match(/^\/([a-z2-9]{12})\/([a-z2-9]{12})$/))) {
    const r = await env.DB.prepare(`SELECT data FROM publications WHERE ${LIVE} AND series_id = ?2`).bind(now, m[1]).first();
    const c = r && outBy(parse(r.data), now).find(x => x.id === m[2]);
    return c ? json({ id: c.id, number: c.number, title: c.title, pages: c.pages.map(id => ({ url: file(id) })) }, 200, short) : err(404, 'Not found');
  }
  if (p === '/creators') return creatorList({ env, url, origin, short });
  if ((m = p.match(/^\/creators\/([a-z0-9]{12})$/))) return creatorPage({ env, id: m[1], origin, card, short });
  if ((m = p.match(/^\/likes\/(x[0-9a-f]{15})$/))) return likesOf({ env, id: m[1], short });
  if ((m = p.match(/^\/avatars\/([a-z2-9]{20})$/))) return avatar({ env, id: m[1] });
  if ((m = p.match(/^\/files\/([a-z2-9]{20})$/))) {
    const r = await env.DB.prepare(`SELECT f.file_id FROM publication_files f JOIN publications p ON p.series_id = f.series_id WHERE ${LIVE} AND f.file_id = ?2`).bind(now, m[1]).first();
    const o = r && await env.MEDIA.get('studio/' + m[1]);
    if (!o) return err(404, 'Not found');
    return new Response(o.body, { headers: { 'Content-Type': o.httpMetadata?.contentType || 'application/octet-stream', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' } });
  }
  return err(404, 'Not found');
}
