// Comments on Koru's own published works (not other sources' series): on each chapter, and on the work itself.
// The work's own comments use chapter "work" in place of a chapter id (same table, reports, blocks, limits and team checks).
//
// GET    /v1/comments/<work>/<chapter|work>?before=<id>   anyone: the newest 30 (signed in: without people you blocked or who blocked you)
// POST   /v1/comments {work, chapter|"work", body, replyTo}  signed in, with a name: a new comment (1 to 1000 characters)
// POST   /v1/comments/<id>/edit {body}               the writer, within 15 minutes
// DELETE /v1/comments/<id>                           the writer, the work's creator, or the team (reviewers, leads)
// POST   /v1/comments/<id>/report {reason}           signed in: tells the team. 3 reports hide it until the team looks.
// GET    /v1/studio/staff/comments                    the team: reported comments, most reported first
// POST   /v1/studio/staff/comments/<id> {action: 'remove'|'keep'}   the team decides (in the audit log)
//
// Limits: 6 comments a minute and 60 a day per account. Removed comments are never shown again.
import { json, err, clean, person } from './util.js';
import { LIVE } from './catalogue.js';

const PER = 30, MAX = 1000, EDIT_MS = 15 * 60e3, HIDE_AT = 3, PER_MIN = 6, PER_DAY = 60, ID = /^[a-z2-9]{12}$/;
export const WORK = 'work';   // the work's own comments (not a chapter's)
const parse = t => { try { return JSON.parse(t); } catch { return {}; } };
const chapterOf = async (env, work, chapter) => {
  const r = await env.DB.prepare(`SELECT p.data, s.owner FROM publications p JOIN series s ON s.id = p.series_id WHERE ${LIVE.replace(/status|publish_at|rights_until/g, 'p.$&')} AND p.series_id = ?2`).bind(Date.now(), work).first();
  return r && (chapter === WORK || parse(r.data).chapters?.some(c => c.id === chapter)) ? { owner: r.owner } : null;
};
const ownerOf = async (env, work) => (await env.DB.prepare('SELECT owner FROM series WHERE id = ?').bind(work).first())?.owner ?? null;
const teamCan = (env, u, isAdmin) => isAdmin(env, u) || /(^| )(reviewer|lead)( |$)/.test(u.roles || '');
const view = (r, user, viewer, owner, canMod) => ({
  id: r.id, user: person(user), body: r.body, at: r.created, edited: r.edited || null, replyTo: r.reply_to || null, creator: r.user_id === owner,
  ...(viewer ? { mine: r.user_id === viewer.id, canRemove: r.user_id === viewer.id || viewer.id === owner || canMod, canEdit: r.user_id === viewer.id && Date.now() - r.created < EDIT_MS } : {})
});

export async function commentList({ env, url, work, chapter, viewer, h }) {
  const ch = await chapterOf(env, work, chapter); if (!ch) return err(404, 'Not found');
  const before = Math.floor(Number(url.searchParams.get('before'))) || 0;
  const rows = (await env.DB.prepare(`SELECT c.*, u.id AS uid, u.login, u.name, u.nick, u.avatar, u.profile AS uprofile FROM comments c JOIN users u ON u.id = c.user_id
    WHERE c.chapter_id = ?1 AND c.series_id = ?2 AND c.removed_at IS NULL AND c.hidden_at IS NULL AND (?3 = 0 OR c.id < ?3)
      AND (?4 = 0 OR NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.user_id = ?4 AND k.blocked_id = c.user_id) OR (k.user_id = c.user_id AND k.blocked_id = ?4)))
    ORDER BY c.id DESC LIMIT ${PER + 1}`).bind(chapter, work, before, viewer?.id || 0).all()).results;
  const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE chapter_id = ? AND series_id = ? AND removed_at IS NULL AND hidden_at IS NULL').bind(chapter, work).first())?.n || 0;
  const canMod = viewer ? teamCan(env, viewer, h.isAdmin) : false;
  return json({ comments: rows.slice(0, PER).map(r => view(r, { id: r.uid, login: r.login, name: r.name, nick: r.nick, avatar: r.avatar, profile: r.uprofile }, viewer, ch.owner, canMod)), more: rows.length > PER, total, signedIn: !!viewer }, 200, { 'Cache-Control': 'private, no-store' });
}

async function tooMany(env, uid) {
  const now = Date.now(), min = Math.floor(now / 60e3), day = Math.floor(now / 864e5);
  const r = await env.DB.prepare('SELECT k, n FROM pass_tries WHERE (k = ?1 AND slot = ?2) OR (k = ?3 AND slot = ?4)').bind('cm:' + uid, min, 'cd:' + uid, day).all();
  const n = Object.fromEntries(r.results.map(x => [x.k, x.n]));
  if ((n['cm:' + uid] || 0) >= PER_MIN) return 'You\'re commenting very fast. Wait a minute.';
  if ((n['cd:' + uid] || 0) >= PER_DAY) return 'That\'s a lot of comments today. Try again tomorrow.';
  await env.DB.batch([env.DB.prepare('INSERT INTO pass_tries (k, slot, n) VALUES (?, ?, 1) ON CONFLICT (k, slot) DO UPDATE SET n = n + 1').bind('cm:' + uid, min), env.DB.prepare('INSERT INTO pass_tries (k, slot, n) VALUES (?, ?, 1) ON CONFLICT (k, slot) DO UPDATE SET n = n + 1').bind('cd:' + uid, day)]);
  return '';
}
const text = v => clean(v, MAX + 1).replace(/\s+$/g, '').replace(/^\s+/g, '').replace(/\n{3,}/g, '\n\n');

export async function comments({ env, req, path, M, me, ctx, h }) {
  const { body, audit, isAdmin } = h, now = Date.now(); let m;
  if (path === '/comments' && M === 'POST') {
    const b = await body(req);
    if (b.chapter == null) b.chapter = WORK;
    if (!ID.test(b.work || '') || !(ID.test(b.chapter || '') || b.chapter === WORK)) return err(400, 'Bad request');
    if (!me.nick) return err(403, 'Pick your name first (Settings → Your Koru account).');
    const t = text(b.body); if (!t) return err(400, 'Write something first.'); if (t.length > MAX) return err(400, `Keep it under ${MAX} characters.`);
    const ch = await chapterOf(env, b.work, b.chapter); if (!ch) return err(404, b.chapter === WORK ? 'That work isn\'t here any more.' : 'That chapter isn\'t here any more.');
    let reply = null;
    if (b.replyTo != null) { const p = await env.DB.prepare('SELECT id FROM comments WHERE id = ? AND chapter_id = ? AND series_id = ? AND removed_at IS NULL').bind(Math.floor(Number(b.replyTo)) || 0, b.chapter, b.work).first(); if (!p) return err(404, 'That comment isn\'t here any more.'); reply = p.id; }
    const slow = await tooMany(env, me.id); if (slow) return err(429, slow);
    const r = await env.DB.prepare('INSERT INTO comments (series_id, chapter_id, user_id, body, reply_to, created) VALUES (?, ?, ?, ?, ?, ?) RETURNING *').bind(b.work, b.chapter, me.id, t, reply, now).first();
    return json({ comment: view(r, me, me, ch.owner, teamCan(env, me, isAdmin)) });
  }
  if ((m = path.match(/^\/comments\/(\d{1,12})(\/edit|\/report)?$/))) {
    const c = await env.DB.prepare('SELECT * FROM comments WHERE id = ? AND removed_at IS NULL').bind(Number(m[1])).first();
    if (!c) return err(404, 'That comment isn\'t here any more.');
    if (m[2] === '/edit' && M === 'POST') {
      if (c.user_id !== me.id) return err(403, 'You can only edit your own comments.');
      if (now - c.created > EDIT_MS) return err(403, 'Comments can be edited for 15 minutes. Delete it and write a new one.');
      const t = text((await body(req)).body); if (!t) return err(400, 'Write something first.'); if (t.length > MAX) return err(400, `Keep it under ${MAX} characters.`);
      await env.DB.prepare('UPDATE comments SET body = ?, edited = ? WHERE id = ?').bind(t, now, c.id).run();
      return json({ ok: true, body: t, edited: now });
    }
    if (m[2] === '/report' && M === 'POST') {
      if (c.user_id === me.id) return err(400, 'That\'s your own comment.');
      const reason = clean((await body(req)).reason, 300).trim(); if (reason.length < 3) return err(400, 'Say what\'s wrong in a few words.');
      if ((await env.DB.prepare('SELECT COUNT(*) AS n FROM comment_reports WHERE user_id = ? AND created > ?').bind(me.id, now - 864e5).first()).n >= 20) return err(429, 'You\'ve reported a lot today. The team will look at them.');
      const r = await env.DB.prepare('INSERT OR IGNORE INTO comment_reports (comment_id, user_id, reason, created) VALUES (?, ?, ?, ?)').bind(c.id, me.id, reason, now).run();
      // every report reaches the team; only accounts older than 3 days count toward hiding it (new accounts are cheap to make)
      if (r.meta.changes) await env.DB.prepare(`UPDATE comments SET reports = reports + 1, hidden_at = CASE WHEN kept = 0 AND (SELECT COUNT(*) FROM comment_reports cr JOIN users u ON u.id = cr.user_id WHERE cr.comment_id = ?1 AND u.joined < ?3) >= ${HIDE_AT} THEN ?2 ELSE hidden_at END WHERE id = ?1`).bind(c.id, now, now - 3 * 864e5).run();
      return json({ ok: true });
    }
    if (!m[2] && M === 'DELETE') {
      const owner = await ownerOf(env, c.series_id), team = teamCan(env, me, isAdmin);
      if (c.user_id !== me.id && me.id !== owner && !team) return err(403, 'Not allowed');
      await env.DB.prepare('UPDATE comments SET removed_at = ?, removed_by = ? WHERE id = ?').bind(now, me.id, c.id).run();
      if (c.user_id !== me.id) ctx.waitUntil(audit(env, me.id, me.id === owner ? 'comment.remove.creator' : 'comment.remove.team', String(c.id)));
      return json({ ok: true });
    }
  }
  return err(404, 'Not found');
}

// the team's queue in Studio
export async function commentsStaff({ env, req, p, M, me, staff, ctx, h }) {
  if (!staff.reviewer && !staff.lead) return err(403, 'Not allowed');
  const now = Date.now(); let m;
  if (p === '/staff/comments' && M === 'GET') {
    const rows = (await env.DB.prepare(`SELECT c.*, u.login, u.name, u.nick, u.avatar, (SELECT title FROM publications WHERE series_id = c.series_id) AS work_title,
        (SELECT json_group_array(reason) FROM (SELECT reason FROM comment_reports WHERE comment_id = c.id ORDER BY created DESC LIMIT 5)) AS reasons
      FROM comments c JOIN users u ON u.id = c.user_id WHERE c.reports > 0 AND c.removed_at IS NULL AND c.kept = 0 ORDER BY c.hidden_at IS NULL, c.reports DESC, c.id DESC LIMIT 100`).all()).results;
    return json({ comments: rows.map(r => ({ id: r.id, user: person({ id: r.user_id, login: r.login, name: r.name, nick: r.nick, avatar: r.avatar }), body: r.body, at: r.created, work: r.series_id, workTitle: r.work_title || '', chapter: r.chapter_id, reports: r.reports, hidden: !!r.hidden_at, reasons: parse(r.reasons) || [] })) }, 200, { 'Cache-Control': 'private, no-store' });
  }
  if ((m = p.match(/^\/staff\/comments\/(\d{1,12})$/)) && M === 'POST') {
    const action = (await h.body(req)).action, id = Number(m[1]);
    if (!['remove', 'keep'].includes(action)) return err(400, 'Bad request');
    const r = action === 'remove'
      ? await env.DB.prepare('UPDATE comments SET removed_at = ?, removed_by = ? WHERE id = ? AND removed_at IS NULL').bind(now, me.id, id).run()
      : await env.DB.prepare('UPDATE comments SET hidden_at = NULL, kept = 1 WHERE id = ? AND removed_at IS NULL').bind(id).run();
    if (!r.meta.changes) return err(404, 'That comment isn\'t here any more.');
    ctx.waitUntil(h.audit(env, me.id, 'comment.' + action, String(id)));
    return json({ ok: true });
  }
  return null;
}
