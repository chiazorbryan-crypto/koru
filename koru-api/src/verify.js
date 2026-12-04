// Verified creators ✓ (Koru-plans/12-creator-verification.md). Free; it means "this person is real and the work is theirs".
//
// GET  /v1/studio/verification              the creator: verified or not, the checklist the server worked out, their last request
// POST /v1/studio/verification/request      the creator, once every check passes: asks the team
// GET  /v1/studio/staff/verification        reviewers and leads: waiting requests, with the checks
// POST /v1/studio/staff/verification/<id>   {decision: 'approve'|'refuse', note}   (refusing needs a reason; they can ask again in 30 days)
// POST /v1/studio/staff/creators/<user id>/unverify {note}   takes the ✓ away, with a reason
//
// Checks, all worked out here: the account is 30+ days old, two-step sign-in is on, at least one published work, a creator page the
// team approved, no strikes (a work taken down, a report the team acted on, a suspension), 20+ readers of their works (counted the way
// Koru counts readers, without knowing who) and 25+ subscribers. Koru keeps no email address, so there's no email check.
// Nobody decides on their own request (a lead may, and it's logged). Every decision is in the audit log.
import { json, err, clean } from './util.js';
import { LIVE } from './catalogue.js';
import { twofaOn } from './twofa.js';

const DAY = 864e5, NEED = { days: 30, readers: 20, subscribers: 25 }, AGAIN = 30 * DAY;
const works = uid => `SELECT p.series_id FROM publications p JOIN series s ON s.id = p.series_id WHERE ${LIVE.replace(/status|publish_at|rights_until/g, 'p.$&')} AND s.owner = ${uid}`;

export async function checksFor(env, uid) {
  const now = Date.now();
  const [u, c, pubs, readers, strikes] = await Promise.all([
    env.DB.prepare('SELECT joined FROM users WHERE id = ?').bind(uid).first(),
    env.DB.prepare('SELECT status, pub, pub_id, verified_at FROM creator_profiles WHERE user_id = ?').bind(uid).first(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM (${works('?2')})`).bind(now, uid).first('n'),
    env.DB.prepare(`SELECT COALESCE(SUM(readers), 0) AS n FROM stats_daily WHERE chapter_id = '' AND series_id IN (${works('?2')})`).bind(now, uid).first('n'),
    env.DB.prepare(`SELECT (SELECT COUNT(*) FROM publications p JOIN series s ON s.id = p.series_id WHERE s.owner = ?1 AND p.status = 'removed')
      + (SELECT COUNT(*) FROM work_reports r WHERE r.status = 'done' AND ((r.what = 'work' AND r.target IN (SELECT id FROM series WHERE owner = ?1)) OR (r.what = 'creator' AND r.target = (SELECT pub_id FROM creator_profiles WHERE user_id = ?1)))) AS n`).bind(uid).first('n')
  ]);
  const subs = c?.pub_id ? await env.DB.prepare('SELECT COUNT(*) AS n FROM fans WHERE kind = \'sub\' AND target = ?').bind(c.pub_id).first('n') : 0;
  const days = u ? Math.floor((now - u.joined) / DAY) : 0, tfa = await twofaOn(env, uid);
  const list = [
    { key: 'age', ok: days >= NEED.days, label: 'Account at least 30 days old', have: days, need: NEED.days },
    { key: 'twofa', ok: tfa, label: 'Two-step sign-in on (Your Koru account)' },
    { key: 'work', ok: pubs >= 1, label: 'At least one published work', have: pubs, need: 1 },
    { key: 'page', ok: !!c && c.status === 'active' && !!c.pub, label: 'A creator page the team approved' },
    { key: 'clean', ok: !!c && c.status === 'active' && !strikes, label: 'No strikes, takedowns or suspensions' },
    { key: 'readers', ok: readers >= NEED.readers, label: 'At least 20 readers of your works', have: readers, need: NEED.readers },
    { key: 'subscribers', ok: subs >= NEED.subscribers, label: 'At least 25 subscribers', have: subs, need: NEED.subscribers }
  ];
  return { list, all: list.every(x => x.ok), verified: !!c?.verified_at, creator: !!c };
}

export async function verification({ env, req, p, M, me, staff, ctx, h }) {
  const now = Date.now(); let m;
  const last = uid => env.DB.prepare('SELECT * FROM verification_requests WHERE user_id = ? ORDER BY id DESC LIMIT 1').bind(uid).first();
  const shown = r => r && { status: r.status, at: r.created, decided: r.decided || null, note: r.note || null, again: r.status === 'refused' ? r.decided + AGAIN : null };
  if (p === '/verification' && M === 'GET') {
    const c = await checksFor(env, me.id), r = await last(me.id);
    const waiting = r?.status === 'waiting', wait = r?.status === 'refused' && now < r.decided + AGAIN;
    return json({ verified: c.verified, checks: c.list, request: shown(r), canAsk: c.creator && c.all && !c.verified && !waiting && !wait }, 200, { 'Cache-Control': 'private, no-store' });
  }
  if (p === '/verification/request' && M === 'POST') {
    const c = await checksFor(env, me.id); if (!c.creator) return err(403, 'Make your creator profile first.');
    if (c.verified) return err(409, 'You\'re verified already.');
    if (!c.all) return err(403, 'Not every check passes yet: ' + c.list.filter(x => !x.ok).map(x => x.label.toLowerCase()).join(', ') + '.');
    const r = await last(me.id);
    if (r?.status === 'waiting') return err(409, 'Your request is waiting for the team.');
    if (r?.status === 'refused' && now < r.decided + AGAIN) return err(429, 'You can ask again on ' + new Date(r.decided + AGAIN).toISOString().slice(0, 10) + '.');
    await env.DB.prepare('INSERT INTO verification_requests (user_id, status, checks, created) VALUES (?, \'waiting\', ?, ?)').bind(me.id, JSON.stringify(c.list), now).run();
    return json({ ok: true });
  }
  if (!p.startsWith('/staff/')) return null;
  if (!staff.reviewer && !staff.lead) return err(403, 'Not allowed');
  if (p === '/staff/verification' && M === 'GET') {
    const rows = (await env.DB.prepare(`SELECT v.*, c.pen_name, c.pub, c.pub_id, u.login FROM verification_requests v JOIN users u ON u.id = v.user_id LEFT JOIN creator_profiles c ON c.user_id = v.user_id WHERE v.status = 'waiting' ORDER BY v.id LIMIT 100`).all()).results;
    const out = []; for (const r of rows) { const pub = (() => { try { return JSON.parse(r.pub || '{}'); } catch { return {}; } })(); out.push({ id: r.id, user: r.user_id, login: r.login, name: pub.pen_name || r.pen_name, pubId: r.pub_id, asked: r.created, checks: (await checksFor(env, r.user_id)).list, own: r.user_id === me.id }); }
    return json({ requests: out }, 200, { 'Cache-Control': 'private, no-store' });
  }
  if ((m = p.match(/^\/staff\/verification\/(\d{1,12})$/)) && M === 'POST') {
    const b = await h.body(req), note = clean(b.note, 500).trim(), r = await env.DB.prepare('SELECT * FROM verification_requests WHERE id = ? AND status = \'waiting\'').bind(Number(m[1])).first();
    if (!r) return err(404, 'That request isn\'t waiting any more.');
    if (!['approve', 'refuse'].includes(b.decision)) return err(400, 'Bad request');
    if (r.user_id === me.id && !staff.lead) return err(403, 'You can\'t decide on your own request. Ask someone else on the team.');
    if (b.decision === 'refuse' && note.length < 5) return err(400, 'Say why, so they know what to fix.');
    if (b.decision === 'approve' && !(await checksFor(env, r.user_id)).all) return err(409, 'Not every check passes any more. Refuse it with the reason, or wait.');
    await env.DB.batch([
      env.DB.prepare('UPDATE verification_requests SET status = ?, note = ?, decided = ?, decided_by = ? WHERE id = ?').bind(b.decision === 'approve' ? 'approved' : 'refused', note || null, now, me.id, r.id),
      ...(b.decision === 'approve' ? [env.DB.prepare('UPDATE creator_profiles SET verified_at = ?, verified_by = ? WHERE user_id = ?').bind(now, me.id, r.user_id)] : [])
    ]);
    ctx.waitUntil(h.audit(env, me.id, (r.user_id === me.id ? 'verify.own.' : 'verify.') + b.decision, String(r.user_id)));
    return json({ ok: true });
  }
  if ((m = p.match(/^\/staff\/creators\/(\d{1,15})\/unverify$/)) && M === 'POST') {
    const note = clean((await h.body(req)).note, 500).trim(); if (note.length < 5) return err(400, 'Say why. They\'re told, and can appeal.');
    const r = await env.DB.prepare('UPDATE creator_profiles SET verified_at = NULL, verified_by = NULL WHERE user_id = ? AND verified_at IS NOT NULL').bind(Number(m[1])).run();
    if (!r.meta.changes) return err(404, 'They aren\'t verified.');
    await env.DB.prepare('INSERT INTO verification_requests (user_id, status, checks, note, created, decided, decided_by) VALUES (?, \'removed\', \'{}\', ?, ?, ?, ?)').bind(Number(m[1]), note, now, now, me.id).run();
    ctx.waitUntil(h.audit(env, me.id, 'verify.remove', m[1]));
    return json({ ok: true });
  }
  return null;
}
