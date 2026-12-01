// Forge projects saved to the account: /v1/studio/forge/...   Only their owner can list, open or change them. The team has no way in.
//
// GET  /forge/projects                 what's saved (bin=1: what was deleted)
// GET  /forge/projects/<id>            the newest save: its list (head) and the versions that are kept
// POST /forge/parts                    a part of a save (bytes). Parts never change; the app decides what's in them
// GET  /forge/parts/<id>               its bytes
// POST /forge/projects/<id>            {base, head, parts, title, ...}: makes a save out of uploaded parts
// POST /forge/projects/<id>/(delete|restore|purge)
//
// - A save says which one it's made from (base). If another computer saved in between, it's refused (409) and nothing is overwritten.
// - A save counts only once every part of it has arrived, so a dropped connection can't leave half a project.
// - The last KEEP saves stay; parts nothing uses are removed after a day. A deleted project stays in the bin for 30 days.
// - It counts towards the creator's room (limits.js).
import { json, err, rand, clean } from './util.js';
import { noRoom } from './limits.js';

const PID = /^[a-z0-9]{6,40}$/i, PART = /^[a-z2-9]{20}$/, MAX_PART = 9e6, MAX_PROJECTS = 200, MAX_PARTS = 3000, KEEP = 5, DAY = 864e5, BIN = 30 * DAY;
const obj = id => 'forge/' + id, num = (v, max) => Number.isFinite(Number(v)) ? Math.max(0, Math.min(max, Math.round(Number(v)))) : 0;

export async function forge({ env, req, p, M, me, url, ctx, h, creator }) {
  const { one, all, run, audit, body } = h, now = Date.now(); let m;
  const show = r => ({ id: r.id, title: r.title, mode: r.mode, w: r.w, h: r.h, pages: r.pages, thumb: r.thumb, rev: r.rev, device: r.device, created: r.created, updated: r.updated, deleted: r.deleted_at || undefined });
  const get = id => one(env, 'SELECT * FROM forge_projects WHERE owner = ? AND id = ?', me.id, id);

  if (p === '/forge/projects' && M === 'GET') {
    const bin = url.searchParams.get('bin') === '1';
    ctx.waitUntil(tidy({ env, h, owner: me.id, now }));
    const rows = await all(env, `SELECT * FROM forge_projects WHERE owner = ? AND deleted_at IS ${bin ? 'NOT ' : ''}NULL ORDER BY updated DESC LIMIT 300`, me.id);
    return json({ projects: rows.map(show) }, 200, { 'Cache-Control': 'private, no-store' });
  }
  if (p === '/forge/parts' && M === 'POST') {
    await creator();
    if (Number(req.headers.get('Content-Length')) > MAX_PART) return err(413, 'That part is too big.');
    const buf = await req.arrayBuffer(); if (!buf.byteLength || buf.byteLength > MAX_PART) return err(413, 'That part is too big.');
    const no = await noRoom(env, me.id, buf.byteLength, now); if (no) return no;
    const id = rand(20); await env.MEDIA.put(obj(id), buf, { httpMetadata: { contentType: 'application/octet-stream' } });
    await run(env, 'INSERT INTO forge_parts (id, owner, size, at) VALUES (?, ?, ?, ?)', id, me.id, buf.byteLength, now);
    return json({ id, size: buf.byteLength });
  }
  if ((m = p.match(/^\/forge\/parts\/([a-z2-9]{20})$/)) && M === 'GET') {
    if (!await one(env, 'SELECT 1 AS x FROM forge_parts WHERE id = ? AND owner = ?', m[1], me.id)) return err(404, 'Not found');
    const o = await env.MEDIA.get(obj(m[1])); if (!o) return err(404, 'Not found');
    return new Response(o.body, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' } });
  }
  if (!(m = p.match(/^\/forge\/projects\/([A-Za-z0-9]{6,40})(?:\/(delete|restore|purge))?$/)) || !PID.test(m[1])) return null;
  const id = m[1], what = m[2];
  if (M === 'GET' && !what) {
    const r = await get(id); if (!r || r.deleted_at) return err(404, 'Not found');
    return json({ project: show(r), head: r.head, revs: await all(env, 'SELECT rev, head, device, at FROM forge_revs WHERE owner = ? AND project = ? ORDER BY rev DESC', me.id, id) }, 200, { 'Cache-Control': 'private, no-store' });
  }
  if (M !== 'POST') return null;
  if (what) {
    const r = await get(id); if (!r) return err(404, 'Not found');
    if (what === 'delete') await run(env, 'UPDATE forge_projects SET deleted_at = ? WHERE owner = ? AND id = ? AND deleted_at IS NULL', now, me.id, id);
    else if (!r.deleted_at) return err(409, 'It isn\'t in the bin.');
    else if (what === 'restore') await run(env, 'UPDATE forge_projects SET deleted_at = NULL WHERE owner = ? AND id = ?', me.id, id);
    else { await drop(env, me.id, id); ctx.waitUntil(tidy({ env, h, owner: me.id, now, all: true })); }
    ctx.waitUntil(audit(env, me.id, 'studio.forge.' + what, id)); return json({ ok: true });
  }
  // ---- a save ----
  await creator();
  const b = await body(req), base = num(b.base, 1e9), parts = [...new Set(Array.isArray(b.parts) ? b.parts : [])], head = String(b.head || '');
  if (!PART.test(head) || !parts.includes(head) || parts.length > MAX_PARTS || parts.some(x => typeof x !== 'string' || !PART.test(x))) return err(400, 'Bad request');
  const thumb = typeof b.thumb === 'string' && b.thumb.length <= 90000 && /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(b.thumb) ? b.thumb : null;
  const title = clean(b.title || 'Untitled', 120).trim() || 'Untitled', mode = b.mode === 'scroll' ? 'scroll' : 'pages', device = clean(b.device || '', 60).trim();
  const have = (await one(env, 'SELECT COUNT(*) AS n FROM forge_parts WHERE owner = ? AND id IN (SELECT value FROM json_each(?))', me.id, JSON.stringify(parts))).n;
  if (have !== parts.length) return err(410, 'Some parts of this save are missing. They have to be sent again.');
  const old = await get(id);
  if (old?.deleted_at) return json({ error: 'It was deleted.', gone: true }, 409);
  if ((old?.rev || 0) !== base) return old ? json({ error: 'Another computer saved this project in the meantime.', rev: old.rev, head: old.head, device: old.device, updated: old.updated }, 409) : json({ error: 'It isn\'t in the cloud any more.', gone: true }, 409);
  if (!old && (await one(env, 'SELECT COUNT(*) AS n FROM forge_projects WHERE owner = ?', me.id)).n >= MAX_PROJECTS) return err(429, `You can keep ${MAX_PROJECTS} projects in the cloud.`);
  const rev = base + 1, put = old
    ? env.DB.prepare('UPDATE forge_projects SET title = ?, mode = ?, w = ?, h = ?, pages = ?, thumb = COALESCE(?, thumb), rev = ?, head = ?, device = ?, updated = ? WHERE owner = ? AND id = ? AND rev = ? AND deleted_at IS NULL').bind(title, mode, num(b.w, 1e5), num(b.h, 1e6), num(b.pages, 1e4), thumb, rev, head, device, now, me.id, id, base)
    : env.DB.prepare('INSERT OR IGNORE INTO forge_projects (owner, id, title, mode, w, h, pages, thumb, rev, head, device, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)').bind(me.id, id, title, mode, num(b.w, 1e5), num(b.h, 1e6), num(b.pages, 1e4), thumb, head, device, now, now);
  // the save is listed only if it's the one that went through (two at once: one wins)
  const r = await env.DB.batch([put, env.DB.prepare('INSERT INTO forge_revs (owner, project, rev, head, parts, device, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE EXISTS (SELECT 1 FROM forge_projects WHERE owner = ?1 AND id = ?2 AND rev = ?3 AND head = ?4) ON CONFLICT DO NOTHING').bind(me.id, id, rev, head, JSON.stringify(parts), device, now),
    env.DB.prepare('DELETE FROM forge_revs WHERE owner = ?1 AND project = ?2 AND rev <= (SELECT rev FROM forge_projects WHERE owner = ?1 AND id = ?2) - ?3').bind(me.id, id, KEEP)]);
  if (!r[0].meta.changes) { const n = await get(id); return json({ error: 'Another computer saved this project in the meantime.', rev: n?.rev, head: n?.head, device: n?.device, updated: n?.updated, gone: n ? undefined : true }, 409); }
  ctx.waitUntil(tidy({ env, h, owner: me.id, now }));
  return json({ ok: true, rev });
}

const drop = (env, owner, id) => env.DB.batch([env.DB.prepare('DELETE FROM forge_revs WHERE owner = ? AND project = ?').bind(owner, id), env.DB.prepare('DELETE FROM forge_projects WHERE owner = ? AND id = ?').bind(owner, id)]);
// what has been in the bin for 30 days, and parts no kept save uses (a day old, so an upload that's still going isn't touched)
async function tidy({ env, h, owner, now, all: at_once = false }) {
  for (const x of await h.all(env, 'SELECT id FROM forge_projects WHERE owner = ? AND deleted_at < ?', owner, now - BIN)) await drop(env, owner, x.id);
  const idle = await h.all(env, 'SELECT id FROM forge_parts WHERE owner = ?1 AND at < ?2 AND id NOT IN (SELECT j.value FROM forge_revs r, json_each(r.parts) j WHERE r.owner = ?1) LIMIT 400', owner, at_once ? now - 3600e3 : now - DAY);
  if (!idle.length) return; const ids = idle.map(x => x.id);
  await env.DB.prepare('DELETE FROM forge_parts WHERE owner = ? AND id IN (SELECT value FROM json_each(?))').bind(owner, JSON.stringify(ids)).run(); await env.MEDIA.delete(ids.map(obj));
}
// everything of these people (test accounts being deleted)
export async function dropForge(env, h, who) {
  const ids = (await h.all(env, 'SELECT id FROM forge_parts WHERE owner IN (SELECT value FROM json_each(?))', who)).map(x => obj(x.id));
  await env.DB.batch(['forge_revs', 'forge_projects', 'forge_parts'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE owner IN (SELECT value FROM json_each(?))`).bind(who)));
  return ids;
}
