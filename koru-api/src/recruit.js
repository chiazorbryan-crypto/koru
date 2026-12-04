// Joining the Koru team.
//  - The form (/v1/recruit/...) answers only with RECRUIT=1. It's off everywhere until the privacy notice, the terms and the
//    safeguarding rules are ready.
//  - Applications are for recruiters and leads. Applicants get a private code to see their status; they never see notes or scores.
//  - Nothing is decided by a score. People decide, and every decision is written down.
//  - Access never comes from a form or an email address. A lead makes a Team ID with the profile name, position and roles filled in, gives it
//    to the person privately, and the account that signs in with it is the one that joins (ids.js). They start on trial.
//  - Unpaid. Nothing here has to do with money.
import { json, err, clean, sha256, rand, person, prof, network } from './util.js';
import { leftTeam } from './workspace.js';

export const POSITIONS = {
  community: 'Community Administrator', reviewer: 'Content Reviewer', publishing: 'Publishing Assistant', creators: 'Creator Relations Assistant',
  moderation: 'Moderation Assistant', support: 'Technical Support Assistant', social: 'Social Media Manager', rights: 'Rights and Documentation Assistant'
};
export const RUBRIC = { reliability: 'Reliability', communication: 'Communication', skills: 'Relevant skills', availability: 'Availability', conduct: 'Professional conduct', confidentiality: 'Confidentiality', tasks: 'Finishing what they\'re given', stage: 'Understanding how early Koru is' };
export const CHECKLIST = { guidelines: 'Read the team guidelines', role: 'Read the role description', confidential: 'Agreed to keep private things private', access: 'Signed in and opened the Team Workspace', supervisor: 'Talked with the supervisor', task: 'Finished a first small task' };
// member = the Team Workspace and nothing else. A position never brings roles by itself: a lead picks them
export const ROLES = ['member', 'reviewer', 'rights', 'legal', 'publisher', 'recruiter'];
const ON_TRIAL = ['member', 'reviewer'];
export const TERMS = '2026-12-02';   // the terms people agree to; change it when they change
const OPEN = ['submitted', 'under_review', 'assessment', 'interview', 'waitlisted'], STATUSES = [...OPEN, 'accepted', 'rejected', 'withdrawn'];
const NEXT = { submitted: ['under_review', 'rejected'], under_review: ['assessment', 'interview', 'accepted', 'waitlisted', 'rejected'], assessment: ['under_review', 'interview', 'accepted', 'waitlisted', 'rejected'], interview: ['under_review', 'assessment', 'accepted', 'waitlisted', 'rejected'], waitlisted: ['under_review', 'interview', 'accepted', 'rejected'], accepted: ['waitlisted', 'rejected'], rejected: ['under_review'], withdrawn: [] };
const DAY = 864e5, KEEP = 180 * DAY, TRIAL = 30, PER_DAY = 5, WEEK = 7 * DAY, MAX_BODY = 24000;
const A = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const code = n => { const out = []; while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) if (b < 240 && out.length < n) out.push(A[b % 30]); return out.join(''); };
const groups = s => s.match(/.{4}/g).join('-');
const parse = (t, d) => { try { return JSON.parse(t) ?? d; } catch { return d; } };
const noStore = { 'Cache-Control': 'private, no-store' };
const one = (env, s, ...a) => env.DB.prepare(s).bind(...a).first(), all = async (env, s, ...a) => (await env.DB.prepare(s).bind(...a).all()).results, run = (env, s, ...a) => env.DB.prepare(s).bind(...a).run();
const event = (env, id, kind, actor, text, shown, at) => env.DB.prepare('INSERT INTO application_events (application, kind, actor, text, shown, at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, kind, actor, text, shown ? 1 : 0, at);
const line = (v, n) => typeof v === 'string' ? clean(v, n).replace(/\s+/g, ' ').trim() : '', text = (v, n) => typeof v === 'string' ? clean(v, n).trim() : '';

// what's kept no longer: 180 days after a "no" or a withdrawal, what they wrote is emptied
const tidy = (env, now) => env.DB.batch([
  env.DB.prepare(`DELETE FROM application_events WHERE application IN (SELECT id FROM applications WHERE status IN ('rejected', 'withdrawn') AND cleared IS NULL AND updated < ?)`).bind(now - KEEP),
  env.DB.prepare(`DELETE FROM application_scores WHERE application IN (SELECT id FROM applications WHERE status IN ('rejected', 'withdrawn') AND cleared IS NULL AND updated < ?)`).bind(now - KEEP),
  env.DB.prepare(`UPDATE applications SET data = '{}', email_hash = id, cleared = ?1 WHERE status IN ('rejected', 'withdrawn') AND cleared IS NULL AND updated < ?2`).bind(now, now - KEEP)
]);

// ---------- the public form ----------
export async function recruitPublic({ env, req, path, M }) {
  const on = env.RECRUIT === '1', now = Date.now();
  if (path === '/recruit' && M === 'GET') return json({ open: on, positions: POSITIONS, terms: TERMS });
  if (M !== 'POST') return err(404, 'Not found');
  if (!on) return err(403, 'Applications aren\'t open.');
  if (Number(req.headers.get('Content-Length')) > MAX_BODY) return err(413, 'That\'s too long.');
  const raw = await req.text(); if (raw.length > MAX_BODY) return err(413, 'That\'s too long.');
  const b = parse(raw, {}) || {};
  // wrong codes and new applications share one small daily allowance per network
  const day = Math.floor(now / DAY), net = (await sha256(['recruit', day, env.TICKET_SECRET || '', network(req.headers.get('CF-Connecting-IP'))].join('|'))).slice(0, 24);
  const used = (await one(env, 'SELECT n FROM recruit_tries WHERE net = ? AND day = ?', net, day))?.n || 0;
  const count = () => env.DB.batch([env.DB.prepare('INSERT INTO recruit_tries (net, day, n) VALUES (?, ?, 1) ON CONFLICT (net, day) DO UPDATE SET n = n + 1').bind(net, day), env.DB.prepare('DELETE FROM recruit_tries WHERE day < ?').bind(day)]);
  const max = Math.max(1, Number(env.RECRUIT_PER_DAY) || PER_DAY);

  if (path === '/recruit/apply') {
    if (used >= max) return err(429, 'Too many tries today. Try again tomorrow.');
    const d = { name: line(b.name, 100), display: line(b.display, 32), email: line(b.email, 120), country: line(b.country, 60), experience: text(b.experience, 2000), skills: text(b.skills, 1000), why: text(b.why, 2000), hours: Math.floor(Number(b.hours)), schedule: line(b.schedule, 200), samples: text(b.samples, 600), koruId: line(b.koruId, 20).toUpperCase(), github: line(b.github, 40).replace(/^@/, '') };
    const need = { name: 'Type your full name.', display: 'Type the name you\'d like us to use.', country: 'Type your country.', experience: 'Tell us about your experience. "None yet" is fine.', skills: 'Tell us what you\'re good at.', why: 'Tell us why you\'d like to join.', schedule: 'Tell us when you\'re usually free.' };
    for (const [k, m] of Object.entries(need)) if (d[k].length < 2) return err(400, m);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) return err(400, 'That email address doesn\'t look right.');
    if (!(d.hours >= 1 && d.hours <= 60)) return err(400, 'Hours a week must be 1 to 60.');
    if (!Object.hasOwn(POSITIONS, b.position)) return err(400, 'Pick a position.');
    if (d.koruId && !/^KR-[2-9A-Z]{4}-[2-9A-Z]{4}$/.test(d.koruId)) return err(400, 'That Koru ID doesn\'t look right. Leave it empty if you don\'t have one.');
    if (d.github && !/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/.test(d.github)) return err(400, 'That GitHub username doesn\'t look right.');
    if (b.adult !== true) return err(400, 'You need to be 18 or over.');
    if (b.unpaid !== true) return err(400, 'Please confirm you understand it\'s unpaid.');
    if (b.privacy !== true) return err(400, 'Please agree to the privacy notice.');
    if (b.terms !== TERMS) return err(409, 'The terms have changed. Reload the page and read them first.');
    if (Object.values(d).some(v => /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,})/.test(String(v)))) return err(400, 'That looks like a GitHub token. Never send one to anybody. Take it out, and delete it on GitHub.');
    await count();
    const id = rand(12), secret = code(16), hash = await sha256('koru-apply-mail|' + d.email.toLowerCase());
    try {
      await env.DB.batch([
        env.DB.prepare('INSERT INTO applications (id, code, status, data, email_hash, position, terms, agreed, created, updated) VALUES (?, ?, \'submitted\', ?, ?, ?, ?, ?, ?, ?)').bind(id, await sha256('koru-apply|' + secret), JSON.stringify(d), hash, b.position, TERMS, now, now, now),
        event(env, id, 'status', null, 'submitted', true, now)
      ]);
    } catch (e) { if (/UNIQUE/i.test(String(e))) return err(409, 'There\'s already an open application with that email address.'); throw e; }
    return json({ id, code: groups(secret) }, 200, { 'Cache-Control': 'no-store' });   // the only time the code is shown
  }
  // the applicant's own view: id + code
  if (/^\/recruit\/(status|answer|withdraw)$/.test(path)) {
    if (used >= max * 4) return err(429, 'Too many tries today. Try again tomorrow.');
    const s = line(b.code, 40).toUpperCase().replace(/[^0-9A-Z]/g, ''), a = /^[a-z2-9]{12}$/.test(b.id || '') && s.length === 16 ? await one(env, 'SELECT * FROM applications WHERE id = ? AND code = ?', b.id, await sha256('koru-apply|' + s)) : null;
    if (!a) { await count(); return err(404, 'That application and code don\'t match.'); }
    if (path === '/recruit/withdraw') {
      if (!OPEN.includes(a.status) && a.status !== 'accepted') return err(409, 'This application is closed already.');
      if (a.user_id) return err(409, 'You\'ve joined already. Talk to your supervisor, or leave the team in Studio.');
      const r = await run(env, 'UPDATE applications SET status = \'withdrawn\', updated = ? WHERE id = ? AND status = ?', now, a.id, a.status);
      if (!r.meta.changes) return err(409, 'It just changed. Try again.');
      await env.DB.batch([event(env, a.id, 'status', null, 'withdrawn', true, now), env.DB.prepare('UPDATE team_ids SET revoked_at = ? WHERE user_id IS NULL AND revoked_at IS NULL AND key IN (SELECT key FROM team_presets WHERE json_extract(data, \'$.application\') = ?)').bind(now, a.id)]);
    }
    if (path === '/recruit/answer') {
      if (!OPEN.includes(a.status)) return err(409, 'This application is closed.');
      const t = text(b.text, 3000); if (t.length < 2) return err(400, 'Write something first.');
      const open = await one(env, 'SELECT (SELECT COUNT(*) FROM application_events WHERE application = ?1 AND kind IN (\'question\', \'assessment\')) AS asked, (SELECT COUNT(*) FROM application_events WHERE application = ?1 AND kind = \'answer\') AS said', a.id);
      if (!open.asked) return err(409, 'We haven\'t asked you anything yet.');
      if (open.said >= open.asked * 3) return err(429, 'That\'s enough for now. We\'ll get back to you.');
      await event(env, a.id, 'answer', null, t, true, now).run(); await run(env, 'UPDATE applications SET updated = ? WHERE id = ?', now, a.id);
    }
    const f = await one(env, 'SELECT status, position, given, created, updated FROM applications WHERE id = ?', a.id);
    const ev = await all(env, 'SELECT kind, text, at FROM application_events WHERE application = ? AND shown = 1 ORDER BY id', a.id);   // never who wrote it
    return json({ ...f, position: POSITIONS[f.position], given: f.given && POSITIONS[f.given], events: ev }, 200, noStore);
  }
  return err(404, 'Not found');
}

// ---------- a Team ID with a preset was used: the account joins, on trial (called from ids.js, also if two devices do it at once) ----------
export async function joined(env, key, uid, now = Date.now()) {
  const row = await one(env, 'SELECT data FROM team_presets WHERE key = ?', key); if (!row) return;
  const d = parse(row.data, {}), u = await one(env, 'SELECT * FROM users WHERE id = ?', uid); if (!u) return;
  const p = { ...prof(u), ...(d.bio && !prof(u).bio ? { bio: d.bio } : {}), ...(d.pronouns && !prof(u).pronouns ? { pronouns: d.pronouns } : {}) };
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET nick = COALESCE(nick, ?), profile = ? WHERE id = ? AND EXISTS (SELECT 1 FROM team_presets WHERE key = ?)').bind(d.name || null, JSON.stringify(p), uid, key),   // a name they already have stays
    env.DB.prepare('INSERT INTO team_members (user_id, state, position, supervisor, application, joined, trial_until, checklist, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?6) ON CONFLICT (user_id) DO UPDATE SET state = ?2, position = ?3, supervisor = ?4, application = ?5, joined = ?6, trial_until = ?7, checklist = ?8, confirmed = NULL, held = \'\', was = NULL, updated = ?6').bind(uid, d.trial ? 'probation' : 'active', d.position, d.supervisor ?? null, d.application ?? null, now, d.trial ? now + d.trial * DAY : null, JSON.stringify({ access: now })),
    ...(d.application ? [env.DB.prepare('UPDATE applications SET user_id = ?, updated = ? WHERE id = ?').bind(uid, now, d.application), event(env, d.application, 'invite', uid, 'joined', false, now)] : []),
    env.DB.prepare('INSERT INTO notifications (user_id, kind, data, created) VALUES (?, \'studio\', ?, ?)').bind(uid, JSON.stringify({ welcome: POSITIONS[d.position] || 'the Koru team' }), now),
    env.DB.prepare('INSERT INTO audit_log (actor, action, target, data, at) VALUES (?, \'recruit.joined\', ?, ?, ?)').bind(uid, String(uid), JSON.stringify({ position: d.position, application: d.application || null }), now),
    env.DB.prepare('DELETE FROM team_presets WHERE key = ?').bind(key)
  ]);
}

// ---------- Studio: the private recruitment pages, and a member's own onboarding ----------
export async function recruitStaff({ env, req, p, M, me, url, ctx, h, staff, hashOf }) {
  const { audit, notify, body } = h, now = Date.now(); let m;
  const log = (what, target, data) => ctx.waitUntil(audit(env, me.id, 'recruit.' + what, target, data));
  const names = async ids => { const l = [...new Set(ids.filter(Boolean))].slice(0, 90); if (!l.length) return {}; return Object.fromEntries((await all(env, `SELECT * FROM users WHERE id IN (${l.map(() => '?').join()})`, ...l)).map(u => [u.id, person(u).name])); };
  const rolesOf = u => (u?.roles || '').split(' ').filter(Boolean), top = u => rolesOf(u).some(r => ['lead', 'admin'].includes(r));

  // ---- my own onboarding ----
  if (p === '/team/mine' && M === 'GET') {
    const t = await one(env, 'SELECT * FROM team_members WHERE user_id = ?', me.id); if (!t) return json({ member: null });
    return json({ member: { state: t.state, position: POSITIONS[t.position] || t.position, positionKey: t.position, joined: t.joined, trialUntil: t.trial_until, supervisor: (await names([t.supervisor]))[t.supervisor] || null, checklist: parse(t.checklist, {}) }, items: CHECKLIST }, 200, noStore);
  }
  if (p === '/team/mine' && M === 'POST') {   // ticking off their own list (the last two are for the supervisor), or leaving
    const b = await body(req), t = await one(env, 'SELECT * FROM team_members WHERE user_id = ? AND state IN (\'probation\', \'active\')', me.id); if (!t) return err(404, 'Not found');
    if (b.leave === true) { if (top(me)) return err(403, 'A lead can\'t leave here.'); await off(env, me.id, now); log('left', me.id); return json({ ok: true }); }
    if (!['guidelines', 'role', 'confidential'].includes(b.item)) return err(400, 'That one is ticked by your supervisor.');
    const c = { ...parse(t.checklist, {}), [b.item]: now }; await run(env, 'UPDATE team_members SET checklist = ?, updated = ? WHERE user_id = ?', JSON.stringify(c), now, me.id); log('checklist', me.id, { item: b.item }); return json({ checklist: c });
  }

  if (!p.startsWith('/staff/recruit')) return null;
  if (!staff.recruiter && !staff.lead) return err(403, 'Only recruiters and team leads can open this.');
  const lead = () => staff.lead ? null : err(403, 'Only a team lead can do this.');
  ctx.waitUntil(tidy(env, now).catch(() => {}));

  if (p === '/staff/recruit' && M === 'GET') {
    const [counts, members, invites] = await Promise.all([all(env, 'SELECT status, COUNT(*) AS n FROM applications GROUP BY status'), all(env, 'SELECT state, COUNT(*) AS n FROM team_members GROUP BY state'), one(env, 'SELECT COUNT(*) AS n FROM team_ids t JOIN team_presets x ON x.key = t.key WHERE t.user_id IS NULL AND t.revoked_at IS NULL AND t.expires > ?', now)]);
    return json({ open: env.RECRUIT === '1', counts, members, invites: invites.n, positions: POSITIONS, rubric: RUBRIC, checklist: CHECKLIST, roles: ROLES, onTrial: ON_TRIAL, next: NEXT, canManage: staff.lead }, 200, noStore);
  }
  // ---- applications ----
  if (p === '/staff/recruit/applications' && M === 'GET') {
    const st = url.searchParams.get('status') || 'submitted'; if (st !== 'all' && !STATUSES.includes(st)) return err(400, 'Unknown status');
    const rows = await all(env, `SELECT a.id, a.status, a.position, a.given, a.data, a.created, a.updated, a.user_id, a.cleared, (SELECT COUNT(*) FROM application_scores s WHERE s.application = a.id) AS sheets FROM applications a WHERE ?1 = 'all' OR a.status = ?1 ORDER BY a.updated DESC LIMIT 100`, st);
    return json({ applications: rows.map(({ data, ...r }) => { const d = parse(data, {}); return { ...r, name: d.display || '(cleared)', country: d.country || '', hours: d.hours || null }; }) }, 200, noStore);
  }
  if ((m = p.match(/^\/staff\/recruit\/applications\/([a-z2-9]{12})(\/[a-z]+)?$/))) {
    const a = await one(env, 'SELECT * FROM applications WHERE id = ?', m[1]); if (!a) return err(404, 'Not found');
    const what = m[2]?.slice(1);
    if (!what && M === 'GET') {
      const [ev, sc, inv] = await Promise.all([all(env, 'SELECT * FROM application_events WHERE application = ? ORDER BY id', a.id), all(env, 'SELECT * FROM application_scores WHERE application = ?', a.id), one(env, 'SELECT t.tail, t.expires FROM team_ids t JOIN team_presets x ON x.key = t.key WHERE json_extract(x.data, \'$.application\') = ? AND t.user_id IS NULL AND t.revoked_at IS NULL AND t.expires > ?', a.id, now)]);
      const who = await names([...ev.map(e => e.actor), ...sc.map(s => s.reviewer), a.user_id]);
      log('open', a.id);   // who looked at someone's personal information
      const { code: _c, email_hash: _e, data, ...rest } = a;
      return json({ application: { ...rest, data: parse(data, {}), member: a.user_id ? who[a.user_id] || null : null }, events: ev.map(e => ({ kind: e.kind, text: e.text, shown: !!e.shown, at: e.at, by: e.actor ? who[e.actor] || 'Someone' : 'Applicant' })), sheets: sc.map(s => ({ by: who[s.reviewer] || 'Someone', mine: s.reviewer === me.id, scores: parse(s.scores, {}), comment: s.comment, at: s.at })), invite: inv || null }, 200, noStore);
    }
    if (M !== 'POST') return err(404, 'Not found');
    const b = await body(req);
    if (a.user_id === me.id) return err(403, 'This one is your own. Someone else has to look at it.');
    if (what === 'note' || what === 'question' || what === 'assessment') {
      const t = text(b.text, 3000); if (t.length < 2) return err(400, 'Write something first.');
      if (what !== 'note' && !OPEN.includes(a.status)) return err(409, 'This application is closed.');
      if (what === 'assessment' && a.status === 'submitted') return err(409, 'Move it to Under review first.');
      const to = what === 'assessment' ? 'assessment' : a.status;
      await env.DB.batch([event(env, a.id, what, me.id, t, what !== 'note', now), env.DB.prepare('UPDATE applications SET status = ?, updated = ? WHERE id = ?').bind(to, now, a.id), ...(to !== a.status ? [event(env, a.id, 'status', me.id, to, true, now)] : [])]);
      log(what, a.id); return json({ ok: true, status: to });
    }
    if (what === 'score') {
      if (!OPEN.includes(a.status)) return err(409, 'This application is closed.');
      const s = {}; for (const k of Object.keys(RUBRIC)) { const v = Number(b.scores?.[k]); if (!(Number.isInteger(v) && v >= 1 && v <= 5)) return err(400, 'Give every line a score from 1 to 5.'); s[k] = v; }
      await run(env, 'INSERT INTO application_scores (application, reviewer, scores, comment, at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (application, reviewer) DO UPDATE SET scores = ?3, comment = ?4, at = ?5', a.id, me.id, JSON.stringify(s), text(b.comment, 1500), now);
      log('score', a.id); return json({ ok: true });   // a sheet never changes the status
    }
    if (what === 'status') {
      const to = String(b.status || ''), reason = text(b.reason, 1500);
      if (!NEXT[a.status].includes(to)) return err(409, 'It can\'t go from ' + a.status + ' to ' + to + '.');
      if (a.user_id) return err(409, 'They\'ve joined already. Change their membership instead.');
      if (['accepted', 'rejected', 'waitlisted'].includes(to) && reason.length < 3) return err(400, 'Write down why first. Applicants don\'t see it.');
      if (to === 'accepted' && !Object.hasOwn(POSITIONS, b.position)) return err(400, 'Pick the position they\'re accepted for.');
      const when = to === 'accepted' ? (Number(b.acceptedAt) > 0 && Number(b.acceptedAt) <= now + 90 * DAY ? Number(b.acceptedAt) : now) : null;
      const r = await run(env, 'UPDATE applications SET status = ?, given = ?, accepted_at = ?, updated = ? WHERE id = ? AND status = ?', to, to === 'accepted' ? b.position : null, when, now, a.id, a.status);
      if (!r.meta.changes) return err(409, 'Someone else just changed it. Reload first.');
      await env.DB.batch([event(env, a.id, 'status', me.id, to, true, now), ...(reason ? [event(env, a.id, 'note', me.id, to + ': ' + reason, false, now)] : []), ...(to !== 'accepted' ? [env.DB.prepare('UPDATE team_ids SET revoked_at = ? WHERE user_id IS NULL AND revoked_at IS NULL AND key IN (SELECT key FROM team_presets WHERE json_extract(data, \'$.application\') = ?)').bind(now, a.id)] : [])]);
      log('status', a.id, { from: a.status, to }); return json({ ok: true, status: to });
    }
    if (what === 'invite') {
      const no = lead(); if (no) return no;
      if (a.status !== 'accepted') return err(409, 'Accept the application first.');
      if (a.user_id) return err(409, 'They\'ve joined already.');
      const d = parse(a.data, {});
      await run(env, 'UPDATE team_ids SET revoked_at = ? WHERE user_id IS NULL AND revoked_at IS NULL AND key IN (SELECT key FROM team_presets WHERE json_extract(data, \'$.application\') = ?)', now, a.id);   // the newest one is the only one
      const r = await invite({ ...b, name: b.name || d.display, position: a.given, trial: b.trial || TRIAL, application: a.id }); if (r.error) return r.error;
      await event(env, a.id, 'invite', me.id, 'Team ID ending ' + r.tail, false, now).run(); return json({ id: r.id, expires: r.expires }, 200, noStore);
    }
    return err(404, 'Not found');
  }
  // a Team ID with everything filled in
  async function invite(b) {
    const name = line(b.name, 32), roles = [...new Set(['member', ...(Array.isArray(b.roles) ? b.roles : [])])], trial = b.trial === false || b.trial === 0 ? 0 : Math.floor(Number(b.trial ?? TRIAL));
    if (name.length < 2) return { error: err(400, 'Type their profile name.') };
    if (!Object.hasOwn(POSITIONS, b.position)) return { error: err(400, 'Pick a position.') };
    if (roles.some(r => !ROLES.includes(r))) return { error: err(400, 'That role can\'t be given here.') };
    if (trial && !(trial >= 7 && trial <= 90)) return { error: err(400, 'A trial is 7 to 90 days.') };
    if (trial && roles.some(r => !ON_TRIAL.includes(r))) return { error: err(400, 'During the trial only these can be given: Team member, Reviewer. Add more once they\'re confirmed.') };
    let sup = me.id; if (b.supervisor) { const u = await one(env, 'SELECT * FROM users WHERE login = ? COLLATE NOCASE', line(b.supervisor, 40).replace(/^@/, '')); if (!u || !rolesOf(u).length) return { error: err(400, 'The supervisor has to be on the team.') }; sup = u.id; }
    if ((await one(env, 'SELECT COUNT(*) AS n FROM team_ids WHERE user_id IS NULL AND revoked_at IS NULL AND expires > ?', now)).n >= 30) return { error: err(429, 'There are too many unused Team IDs. Take some back first.') };
    const s = code(16), tail = s.slice(-4), key = rand(12), data = { name, position: b.position, supervisor: sup, trial, application: b.application || null, bio: text(b.bio, 300), pronouns: line(b.pronouns, 30) };
    await env.DB.batch([
      env.DB.prepare('INSERT INTO team_ids (hash, key, tail, roles, note, created_by, created, expires) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(await hashOf(s), key, tail, roles.join(' '), name + ', ' + POSITIONS[b.position], me.id, now, now + WEEK),
      env.DB.prepare('INSERT INTO team_presets (key, data) VALUES (?, ?)').bind(key, JSON.stringify(data))
    ]);
    log('invite', tail, { name, position: b.position, roles, application: b.application || null });
    return { id: 'TEAM-' + groups(s), tail, key, expires: now + WEEK };
  }
  // ---- the owner types a profile and gets a Team ID, with or without an application ----
  if (p === '/staff/recruit/members' && M === 'POST') { const no = lead(); if (no) return no; const r = await invite({ ...(await body(req)), application: null }); return r.error || json({ id: r.id, expires: r.expires }, 200, noStore); }
  if (p === '/staff/recruit/invites' && M === 'GET') {
    const no = lead(); if (no) return no;
    const rows = await all(env, 'SELECT t.key, t.tail, t.roles, t.created, t.expires, x.data FROM team_ids t JOIN team_presets x ON x.key = t.key WHERE t.user_id IS NULL AND t.revoked_at IS NULL ORDER BY t.created DESC LIMIT 60');
    return json({ invites: rows.map(r => { const d = parse(r.data, {}); return { key: r.key, tail: r.tail, name: d.name, position: POSITIONS[d.position], roles: r.roles.split(' '), trial: d.trial, created: r.created, expires: r.expires, expired: r.expires < now }; }) }, 200, noStore);
  }
  if (p === '/staff/recruit/members' && M === 'GET') {
    const rows = await all(env, 'SELECT t.*, u.login, u.name, u.nick, u.avatar, u.profile, u.roles, u.koru_id FROM team_members t JOIN users u ON u.id = t.user_id ORDER BY t.state, t.joined DESC LIMIT 200'), who = await names(rows.map(r => r.supervisor));
    return json({ members: rows.map(r => ({ ...person({ ...r, id: r.user_id }), state: r.state, position: r.position, supervisor: who[r.supervisor] || null, joined: r.joined, trialUntil: r.trial_until, confirmed: r.confirmed, checklist: parse(r.checklist, {}), roles: rolesOf(r), held: r.held, koruId: r.koru_id, application: r.application, me: r.user_id === me.id, lead: top(r) })) }, 200, noStore);
  }
  if ((m = p.match(/^\/staff\/recruit\/members\/(\d{1,12})$/)) && M === 'POST') {
    const no = lead(); if (no) return no;
    const uid = Number(m[1]), t = await one(env, 'SELECT * FROM team_members WHERE user_id = ?', uid), u = t && await one(env, 'SELECT * FROM users WHERE id = ?', uid), b = await body(req);
    if (!t) return err(404, 'Not found');
    if (uid === me.id) return err(403, 'You can\'t change your own membership.');
    if (top(u)) return err(403, 'A lead\'s or admin\'s membership can\'t be changed here.');
    const set = (sql, ...v) => env.DB.prepare(`UPDATE team_members SET ${sql}, updated = ? WHERE user_id = ?`).bind(...v, now, uid), roles = r => env.DB.prepare('UPDATE users SET roles = ? WHERE id = ?').bind(r, uid), tid = r => env.DB.prepare('UPDATE team_ids SET roles = ? WHERE user_id = ? AND revoked_at IS NULL').bind(r, uid), out = env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND via = \'team\'').bind(uid);
    const tell = d => ctx.waitUntil(notify(env, uid, 'studio', d));
    if (b.do === 'roles') {
      if (!['probation', 'active'].includes(t.state)) return err(409, 'They aren\'t on the team right now.');
      const want = [...new Set(['member', ...(Array.isArray(b.roles) ? b.roles : [])])]; if (want.some(r => !ROLES.includes(r))) return err(400, 'That role can\'t be given here.');
      if (t.state === 'probation' && want.some(r => !ON_TRIAL.includes(r))) return err(400, 'They\'re on trial. Confirm them first, then add more.');
      await env.DB.batch([roles(want.join(' ')), tid(want.join(' '))]); log('roles', uid, { from: rolesOf(u), to: want }); tell({ membership: 'roles' }); return json({ ok: true, roles: want });
    }
    if (b.do === 'position') {
      if (!Object.hasOwn(POSITIONS, b.position)) return err(400, 'Pick a position.'); let sup = t.supervisor;
      if (b.supervisor) { const s = await one(env, 'SELECT * FROM users WHERE login = ? COLLATE NOCASE', line(b.supervisor, 40).replace(/^@/, '')); if (!s || !rolesOf(s).length) return err(400, 'The supervisor has to be on the team.'); sup = s.id; }
      await set('position = ?, supervisor = ?', b.position, sup).run(); log('position', uid, { from: t.position, to: b.position, supervisor: sup }); return json({ ok: true });
    }
    if (b.do === 'check') { if (!Object.hasOwn(CHECKLIST, b.item)) return err(400, 'Unknown'); const c = parse(t.checklist, {}); if (b.on === false) delete c[b.item]; else c[b.item] = now; await set('checklist = ?', JSON.stringify(c)).run(); log('checklist', uid, { item: b.item, on: b.on !== false }); return json({ checklist: c }); }
    if (b.do === 'extend') { if (t.state !== 'probation') return err(409, 'They aren\'t on trial.'); const n = Math.floor(Number(b.days)); if (!(n >= 1 && n <= 60)) return err(400, '1 to 60 days.'); const until = Math.max(now, t.trial_until || 0) + n * DAY; await set('trial_until = ?', until).run(); log('extend', uid, { days: n }); tell({ membership: 'extended' }); return json({ ok: true, trialUntil: until }); }
    if (b.do === 'confirm') {
      if (t.state !== 'probation') return err(409, 'They aren\'t on trial.');
      const c = parse(t.checklist, {}), left = Object.keys(CHECKLIST).filter(k => !c[k]); if (left.length) return err(409, 'Not done yet: ' + left.map(k => CHECKLIST[k].toLowerCase()).join(', ') + '.');
      await set('state = \'active\', confirmed = ?', now).run(); log('confirm', uid); tell({ membership: 'confirmed' }); return json({ ok: true });
    }
    if (b.do === 'suspend') {
      if (!['probation', 'active'].includes(t.state)) return err(409, 'They aren\'t on the team right now.');
      await env.DB.batch([set('was = state, state = \'suspended\', held = ?', rolesOf(u).join(' ')), roles(''), tid(''), out]); log('suspend', uid, { held: rolesOf(u), reason: text(b.reason, 500) }); tell({ membership: 'suspended' }); return json({ ok: true });
    }
    if (b.do === 'restore') {
      if (t.state !== 'suspended') return err(409, 'They aren\'t suspended.');
      const r = t.held.split(' ').filter(x => ROLES.includes(x)).join(' ') || 'member';
      await env.DB.batch([set('state = COALESCE(was, \'probation\'), was = NULL, held = \'\''), roles(r), tid(r)]); log('restore', uid, { roles: r }); tell({ membership: 'restored' }); return json({ ok: true });
    }
    if (b.do === 'remove') { if (t.state === 'removed') return err(409, 'They\'re off the team already.'); await off(env, uid, now); log('remove', uid, { reason: text(b.reason, 500) }); tell({ membership: 'removed' }); return json({ ok: true }); }
    return err(400, 'Unknown');
  }
  if (p === '/staff/recruit/audit' && M === 'GET') {
    const no = lead(); if (no) return no;
    const rows = await all(env, 'SELECT * FROM audit_log WHERE action LIKE \'recruit.%\' OR action LIKE \'studio.team.%\' ORDER BY at DESC LIMIT 150'), who = await names([...rows.map(r => r.actor), ...rows.map(r => /^\d+$/.test(r.target) ? Number(r.target) : null)]);
    return json({ audit: rows.map(r => ({ by: who[r.actor] || 'Someone', action: r.action, target: /^\d+$/.test(r.target) ? who[Number(r.target)] || r.target : r.target, data: parse(r.data, null), at: r.at })) }, 200, noStore);
  }
  return null;
}
// off the team at once: no roles, no Team ID, signed out wherever they used it
const off = (env, uid, now) => env.DB.batch([
  env.DB.prepare('UPDATE team_members SET state = \'removed\', held = \'\', was = NULL, updated = ? WHERE user_id = ?').bind(now, uid),
  env.DB.prepare('UPDATE users SET roles = \'\' WHERE id = ?').bind(uid), leftTeam(env, uid),
  env.DB.prepare('UPDATE team_ids SET revoked_at = ?, roles = \'\' WHERE user_id = ? AND revoked_at IS NULL').bind(now, uid),
  env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND via = \'team\'').bind(uid)
]);
