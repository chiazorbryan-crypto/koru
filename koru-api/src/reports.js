// Reports about published works and creator pages, from Koru Reader, and the team's list of them.
//
// POST /v1/catalogue/report   {target, kind, text, contact?, reader}     no sign-in
// GET  /v1/studio/staff/reports?status=open                              reviewers, publishers and leads
// POST /v1/studio/staff/reports/<id>   {status: done | dismissed, note}
// - target is a work's id or a creator's public id, and has to be one readers can see.
// - reader is the Reader's random code, as for likes: one report per device about the same thing. One network can send 10 a day.
// - contact is only what the person typed (for rights holders). It's cleared when the report is closed, and only the team sees it.
// - A report never takes anything down by itself: someone on the team looks first.
import { json, err, clean, sha256 } from './util.js';
import { LIVE } from './catalogue.js';
import { dayCode, dayOf } from './stats.js';

export const KINDS = { stolen: 'Stolen art or story', illegal: 'Illegal content', rating: 'Wrong age rating', abuse: 'Hate or harassment', other: 'Something else' };
const ID = /^[a-z0-9]{12}$/, READER = /^[0-9a-f]{32}$/, A_DAY = 10;

export async function report({ req, env }) {
  const raw = await req.text(); if (raw.length > 4000) return err(400, 'Bad request');
  let b; try { b = JSON.parse(raw) || {}; } catch { return err(400, 'Bad request'); }
  if (!ID.test(b.target || '') || !READER.test(b.reader || '')) return err(400, 'Bad request');
  if (!Object.hasOwn(KINDS, b.kind)) return err(400, 'Pick what\'s wrong.');
  const text = clean(b.text || '', 1000).trim(), contact = clean(b.contact || '', 120).trim(), now = Date.now();
  if (text.length < 5) return err(400, 'Say what\'s wrong in a few words.');
  const work = await env.DB.prepare(`SELECT title FROM publications WHERE ${LIVE} AND series_id = ?2`).bind(now, b.target).first('title');
  const name = work == null ? await env.DB.prepare('SELECT pen_name FROM creator_profiles WHERE pub_id = ? AND status = \'active\'').bind(b.target).first('pen_name') : null;
  if (work == null && name == null) return err(404, 'Not found');
  const who = (await sha256('fan|' + b.reader)).slice(0, 32), day = dayOf(now), { net } = await dayCode(req, env, day), from = 'w' + net.slice(1);
  if (await env.DB.prepare('SELECT 1 AS x FROM work_reports WHERE target = ? AND who = ?').bind(b.target, who).first()) return json({ ok: true, again: true });
  if ((await env.DB.prepare('SELECT COUNT(*) AS n FROM view_seen WHERE day = ? AND who = ? AND chapter_id >= \'w:\' AND chapter_id < \'w:~\'').bind(day, from).first('n')) >= A_DAY) return err(429, 'That\'s a lot of reports from one network today. Try again tomorrow.');
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO view_seen (day, who, series_id, chapter_id) VALUES (?, ?, \'\', ?)').bind(day, from, `w:${b.target}:${who}`),
    env.DB.prepare('INSERT OR IGNORE INTO work_reports (target, what, title, kind, text, contact, who, status, at) VALUES (?, ?, ?, ?, ?, ?, ?, \'open\', ?)').bind(b.target, work == null ? 'creator' : 'work', work ?? name, b.kind, text, contact || null, who, now)
  ]);
  return json({ ok: true });
}

export async function staffReports({ env, req, p, M, me, url, ctx, h, staff }) {
  const { one, all, run, audit, body } = h, may = staff.reviewer || staff.publisher || staff.lead; let m;
  if (p === '/staff/reports' && M === 'GET') {
    if (!may) return err(403, 'Not allowed');
    const status = ['open', 'done', 'dismissed'].includes(url.searchParams.get('status')) ? url.searchParams.get('status') : 'open';
    const rows = await all(env, `SELECT r.id, r.target, r.what, r.title, r.kind, r.text, r.contact, r.status, r.note, r.at, r.closed_at, (SELECT COALESCE(u.nick, u.name, u.login) FROM users u WHERE u.id = r.closed_by) AS closed_by,
      (SELECT COUNT(*) FROM work_reports x WHERE x.target = r.target AND x.status = 'open') AS same, p.status AS publication, c.user_id AS creator, (c.pub IS NOT NULL) AS shown
      FROM work_reports r LEFT JOIN publications p ON r.what = 'work' AND p.series_id = r.target LEFT JOIN creator_profiles c ON r.what = 'creator' AND c.pub_id = r.target WHERE r.status = ? ORDER BY r.id ${status === 'open' ? '' : 'DESC'} LIMIT 100`, status);
    // reports about people in chat: leads only
    const chat = staff.lead && status === 'open' ? await all(env, 'SELECT r.id, r.reason, r.snapshot, r.created, r.target_user, COALESCE(t.nick, t.name, t.login) AS about, COALESCE(f.nick, f.name, f.login) AS by FROM reports r LEFT JOIN users t ON t.id = r.target_user LEFT JOIN users f ON f.id = r.reporter WHERE r.status = \'open\' ORDER BY r.id LIMIT 100') : [];
    return json({ kinds: KINDS, reports: rows, chat: chat.map(c => { let s = null; try { s = JSON.parse(c.snapshot); } catch {} return { ...c, snapshot: undefined, message: typeof s?.text === 'string' ? s.text.slice(0, 500) : null }; }) }, 200, { 'Cache-Control': 'private, no-store' });
  }
  if ((m = p.match(/^\/staff\/reports\/(chat\/)?(\d{1,12})$/)) && M === 'POST') {
    const b = await body(req), note = clean(b.note || '', 500).trim(), id = Number(m[2]); if (!['done', 'dismissed'].includes(b.status)) return err(400, 'Bad status');
    if (m[1]) {
      if (!staff.lead) return err(403, 'Not allowed');
      const r = await run(env, 'UPDATE reports SET status = ? WHERE id = ? AND status = \'open\'', b.status === 'done' ? 'actioned' : 'dismissed', id); if (!r.meta.changes) return err(409, 'Someone already closed it.');
      ctx.waitUntil(audit(env, me.id, 'report.chat.' + b.status, id)); return json({ ok: true });
    }
    if (!may) return err(403, 'Not allowed'); if (b.status === 'done' && !note) return err(400, 'Write down what you did.');
    const r = await one(env, 'SELECT r.target, s.owner, c.user_id FROM work_reports r LEFT JOIN series s ON s.id = r.target LEFT JOIN creator_profiles c ON c.pub_id = r.target WHERE r.id = ?', id); if (!r) return err(404, 'Not found');
    if ((r.owner ?? r.user_id) === me.id && !staff.lead) return err(403, 'It\'s about your own work. Someone else on the team has to close it.');
    const done = await run(env, 'UPDATE work_reports SET status = ?, note = ?, closed_by = ?, closed_at = ?, contact = NULL WHERE id = ? AND status = \'open\'', b.status, note, me.id, Date.now(), id); if (!done.meta.changes) return err(409, 'Someone already closed it.');
    ctx.waitUntil(audit(env, me.id, 'studio.report.' + b.status, r.target, { report: id, note })); return json({ ok: true });
  }
  return null;
}
