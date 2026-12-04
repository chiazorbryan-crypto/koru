// Koru IDs and Team IDs.
//  - Koru ID (KR-XXXX-XXXX): every account's number. Public: friends use it. On its own it opens nothing; with the account's password it
//    signs in (password.js).
//  - Team ID (TEAM-XXXX-XXXX-XXXX-XXXX): a sign-in of its own for the Koru team, no GitHub or Google needed. The first time it's used it makes
//    that person's Koru account (or joins the account they're signed in to); after that it opens that one account in Reader and Studio, on
//    any of their devices. Made by a team lead, must first be used within 7 days, and can be taken back, which also signs those devices out.
//    Only a one-way hash is kept. The member can change it, so the lead who made it no longer knows it.
import { json, err, clean, sha256, rand, network } from './util.js';
import { joined } from './recruit.js';
import { leftTeam } from './workspace.js';

export const TEAM_ROLES = ['reviewer', 'rights', 'legal', 'publisher', 'recruiter', 'finance', 'member'];   // finance: card payments, refunds, Koin corrections (finance.js)
const A = '23456789ABCDEFGHJKMNPQRSTVWXYZ', WEEK = 7 * 864e5, TRIES = 8, WINDOW = 3600e3;   // no 0/O, 1/I/L, U
const code = n => { const out = []; while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) { if (b < 240 && out.length < n) out.push(A[b % 30]); } return out.join(''); };
const groups = s => s.match(/.{4}/g).join('-');
export const normal = t => { const s = clean(t, 60).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^TEAM/, ''); return /^[2-9A-HJKMNP-TV-Z]{16}$/.test(s) ? s : ''; };
export const hashOf = s => sha256('koru-team-id|' + s);

// an account's Koru ID, made the first time it's asked for. Everyone has one since Koru ID sign-in (password.js), 3 December 2026
export async function koruId(env, me) {
  if (me.koru_id) return me.koru_id;
  for (let i = 0; i < 5; i++) {
    try { await env.DB.prepare('UPDATE users SET koru_id = ? WHERE id = ? AND koru_id IS NULL').bind('KR-' + groups(code(8)), me.id).run(); } catch { continue; }   // taken: try another
    const r = await env.DB.prepare('SELECT koru_id FROM users WHERE id = ?').bind(me.id).first('koru_id');
    if (r) return r;
  }
  return null;
}
export const TEAM_ID_BASE = 900000000000;   // Team ID accounts have numbers from here up; GitHub's are far below, Google's are 100 to 900 billion (google.js)
// has a sign-in of its own (GitHub or Google)
export const onGitHub = u => u.id < TEAM_ID_BASE;
const PER_HOUR = 20;   // wrong Team IDs from one network

// signing in with a Team ID, signed out. Gives the account, or an error
export async function teamLogin({ env, req, ctx, h }) {
  const { one, run, audit, notify, body } = h, now = Date.now(), hour = Math.floor(now / WINDOW);
  const net = (await sha256([hour, env.TICKET_SECRET || '', network(req.headers.get('CF-Connecting-IP'))].join('|'))).slice(0, 24);
  if (((await one(env, 'SELECT n FROM team_tries WHERE net = ? AND hour = ?', net, hour))?.n || 0) >= PER_HOUR) return { error: err(429, 'Too many tries. Wait an hour, then try again.') };
  const b = await body(req), s = normal(b.id), hash = s ? await hashOf(s) : '';
  let t = s ? await one(env, 'SELECT * FROM team_ids WHERE hash = ?', hash) : null;
  if (!t || t.revoked_at || (!t.user_id && t.expires < now)) {
    await env.DB.batch([env.DB.prepare('INSERT INTO team_tries (net, hour, n) VALUES (?, ?, 1) ON CONFLICT (net, hour) DO UPDATE SET n = n + 1').bind(net, hour), env.DB.prepare('DELETE FROM team_tries WHERE hour < ?').bind(hour)]);
    return { error: err(400, 'That Team ID doesn\'t work. Check it, or ask a team lead for a new one.') };
  }
  if (!t.user_id) {
    // first use: make the account. If two devices do it at once, one makes it and both open it
    const id = TEAM_ID_BASE + crypto.getRandomValues(new Uint32Array(1))[0], free = 'EXISTS (SELECT 1 FROM team_ids WHERE hash = ? AND user_id IS NULL AND revoked_at IS NULL)';
    const r = await env.DB.batch([
      env.DB.prepare(`INSERT INTO users (id, login, name, roles, joined, updated) SELECT ?, ?, 'Koru team', roles, ?, ? FROM team_ids WHERE hash = ? AND ${free}`).bind(id, 'koru_' + code(8).toLowerCase(), now, now, hash, hash),
      env.DB.prepare(`UPDATE team_ids SET user_id = ?, used_at = ? WHERE hash = ? AND user_id IS NULL AND revoked_at IS NULL`).bind(id, now, hash)
    ]);
    t = await one(env, 'SELECT * FROM team_ids WHERE hash = ?', hash);
    if (!t?.user_id || t.revoked_at) return { error: err(400, 'That Team ID doesn\'t work. Check it, or ask a team lead for a new one.') };
    if (r[1].meta.changes) ctx.waitUntil(Promise.all([audit(env, id, 'studio.team.join', t.tail, { roles: t.roles, made: true }), t.created_by ? notify(env, t.created_by, 'studio', { team: t.note || 'Someone' }) : null]));
  }
  await joined(env, t.key, t.user_id, now);   // the profile name, position and trial that were filled in when the ID was made
  return { user: await one(env, 'SELECT * FROM users WHERE id = ?', t.user_id), label: clean(b.label || '', 60) };
}

export const teamOf = me => (me.roles || '').split(' ').filter(r => [...TEAM_ROLES, 'lead', 'admin'].includes(r));

export async function ids({ env, req, p, M, me, ctx, h, staff }) {
  const { one, all, run, audit, notify, body } = h, now = Date.now();
  let m;
  // ---- typing a Team ID ----
  if (p === '/team/join' && M === 'POST') {
    const since = await one(env, 'SELECT COUNT(*) AS n FROM audit_log WHERE actor = ? AND action = \'studio.team.wrong_id\' AND at > ?', me.id, now - WINDOW);
    if (since.n >= TRIES) return err(429, 'Too many tries. Wait an hour, then try again.');
    const s = normal((await body(req)).id), hash = s && await hashOf(s), t = s && await one(env, 'SELECT * FROM team_ids WHERE hash = ?', hash);
    // the same answer for wrong, used, expired and taken-back ones
    const no = async () => { await audit(env, me.id, 'studio.team.wrong_id', ''); return err(400, 'That Team ID doesn\'t work. Check it, or ask a team lead for a new one.'); };
    if (!t || t.revoked_at) return no();
    if (t.user_id === me.id) return json({ ok: true, roles: teamOf(me) });   // their own, again
    if (t.user_id || t.expires < now) return no();
    if (await one(env, 'SELECT 1 AS x FROM team_ids WHERE user_id = ? AND revoked_at IS NULL', me.id)) return err(409, 'Your account already has a Team ID.');
    const had = (me.roles || '').split(' ').filter(Boolean), roles = [...new Set([...had, ...t.roles.split(' ').filter(Boolean)])];
    // one account wins if two use it at once: the roles are written only for the account the ID now belongs to
    const r = await env.DB.batch([
      env.DB.prepare('UPDATE team_ids SET user_id = ?, used_at = ? WHERE hash = ? AND user_id IS NULL AND revoked_at IS NULL AND expires >= ?').bind(me.id, now, hash, now),
      env.DB.prepare('UPDATE users SET roles = ? WHERE id = ? AND EXISTS (SELECT 1 FROM team_ids WHERE hash = ? AND user_id = ? AND revoked_at IS NULL)').bind(roles.join(' '), me.id, hash, me.id)
    ]);
    if (!r[0].meta.changes) return no();
    await joined(env, t.key, me.id, now);
    ctx.waitUntil(Promise.all([audit(env, me.id, 'studio.team.join', t.tail, { roles: t.roles }), t.created_by ? notify(env, t.created_by, 'studio', { team: me.login }) : null]));
    return json({ ok: true, roles: roles.filter(x => [...TEAM_ROLES, 'lead'].includes(x)) });
  }
  // ---- a member changes their own: the old one stops, other devices that used it are signed out ----
  if (p === '/team/change' && M === 'POST') {
    const t = await one(env, 'SELECT * FROM team_ids WHERE user_id = ? AND revoked_at IS NULL', me.id);
    if (!t) return err(404, 'Your account has no Team ID.');
    const s = code(16);
    await env.DB.batch([
      env.DB.prepare('UPDATE team_ids SET hash = ?, tail = ? WHERE hash = ?').bind(await hashOf(s), s.slice(-4), t.hash),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND via = \'team\' AND hash != ?').bind(me.id, me.s_hash)
    ]);
    ctx.waitUntil(audit(env, me.id, 'studio.team.change', s.slice(-4)));
    return json({ id: 'TEAM-' + groups(s) }, 200, { 'Cache-Control': 'no-store' });
  }
  // ---- a lead's list ----
  if (p === '/staff/team/ids' && M === 'GET') {
    if (!staff.lead) return err(403, 'Only a team lead can see Team IDs.');
    const rows = await all(env, 'SELECT t.tail, t.roles, t.note, t.created, t.expires, t.used_at, t.revoked_at, t.key, u.id AS uid, u.roles AS uroles, u.login, u.nick, u.name, u.koru_id FROM team_ids t LEFT JOIN users u ON u.id = t.user_id ORDER BY t.created DESC LIMIT 200');
    return json({ ids: rows.map(r => ({ key: r.key, tail: r.tail, roles: r.roles.split(' ').filter(Boolean), note: r.note, created: r.created, expires: r.expires, used: r.used_at, revoked: r.revoked_at, who: r.login ? { github: r.uid < TEAM_ID_BASE, lead: /\b(lead|admin)\b/.test(r.uroles || ''), login: r.login, name: r.nick || r.name || r.login, koruId: r.koru_id } : null, state: r.revoked_at ? 'revoked' : r.used_at ? 'active' : r.expires < now ? 'expired' : 'waiting' })) }, 200, { 'Cache-Control': 'private, no-store' });
  }
  if (p === '/staff/team/ids' && M === 'POST') {
    if (!staff.lead) return err(403, 'Only a team lead can make a Team ID.');
    const b = await body(req), roles = [...new Set(Array.isArray(b.roles) ? b.roles : [])];
    if (!roles.length || roles.some(r => !TEAM_ROLES.includes(r))) return err(400, 'Pick what they can do.');
    if ((await one(env, 'SELECT COUNT(*) AS n FROM team_ids WHERE user_id IS NULL AND revoked_at IS NULL AND expires > ?', now)).n >= 30) return err(429, 'There are too many unused Team IDs. Take some back first.');
    const s = code(16), tail = s.slice(-4);
    await run(env, 'INSERT INTO team_ids (hash, key, tail, roles, note, created_by, created, expires) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', await hashOf(s), rand(12), tail, roles.join(' '), clean(b.note, 80).trim(), me.id, now, now + WEEK);
    ctx.waitUntil(audit(env, me.id, 'studio.team.id', tail, { roles }));
    return json({ id: 'TEAM-' + groups(s), expires: now + WEEK }, 200, { 'Cache-Control': 'no-store' });   // the only time it's ever shown
  }
  if ((m = p.match(/^\/staff\/team\/ids\/([a-z2-9]{12})\/revoke$/)) && M === 'POST') {
    if (!staff.lead) return err(403, 'Only a team lead can take a Team ID back.');
    const t = await one(env, 'SELECT * FROM team_ids WHERE key = ?', m[1]);
    if (!t || t.revoked_at) return err(404, 'Not found');
    if (t.user_id === me.id) return err(403, 'You can\'t take back your own.');
    const u = t.user_id && await one(env, 'SELECT id, roles FROM users WHERE id = ?', t.user_id);
    if (u && /\b(admin|lead)\b/.test(u.roles || '')) return err(403, 'A lead\'s or admin\'s Team ID can\'t be taken back here.');
    await env.DB.batch([
      env.DB.prepare('UPDATE team_ids SET revoked_at = ? WHERE key = ?').bind(now, m[1]),
      ...(u ? [env.DB.prepare('UPDATE users SET roles = ? WHERE id = ?').bind((u.roles || '').split(' ').filter(r => r && !TEAM_ROLES.includes(r)).join(' '), u.id), leftTeam(env, u.id), env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND via = \'team\'').bind(u.id)] : [])
    ]);
    ctx.waitUntil(audit(env, me.id, 'studio.team.revoke', t.tail, { user: t.user_id }));
    return json({ ok: true });
  }
  // ---- a new ID for the same person (lost it, or coming back): same account, everything kept; their devices are signed out ----
  if ((m = p.match(/^\/staff\/team\/ids\/([a-z2-9]{12})\/replace$/)) && M === 'POST') {
    if (!staff.lead) return err(403, 'Only a team lead can make a Team ID.');
    const t = await one(env, 'SELECT * FROM team_ids WHERE key = ?', m[1]), u = t?.user_id && await one(env, 'SELECT * FROM users WHERE id = ?', t.user_id);
    if (!u) return err(404, 'Not found');
    if (u.id === me.id) return err(403, 'Change your own in Settings.');
    if (onGitHub(u)) return err(403, 'They have their own sign-in. Make them a new Team ID instead.');
    if (/\b(admin|lead)\b/.test(u.roles || '')) return err(403, 'A lead\'s or admin\'s Team ID can\'t be replaced here.');
    if (t.revoked_at && await one(env, 'SELECT 1 AS x FROM team_ids WHERE user_id = ? AND revoked_at IS NULL', u.id)) return err(409, 'They already have a Team ID.');
    const s = code(16), want = t.revoked_at ? t.roles : u.roles;
    await env.DB.batch([
      env.DB.prepare('UPDATE team_ids SET hash = ?, tail = ?, revoked_at = NULL WHERE key = ?').bind(await hashOf(s), s.slice(-4), m[1]),
      env.DB.prepare('UPDATE users SET roles = ? WHERE id = ?').bind(want, u.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND via = \'team\'').bind(u.id)
    ]);
    ctx.waitUntil(Promise.all([audit(env, me.id, 'studio.team.replace', s.slice(-4), { user: u.id }), notify(env, u.id, 'studio', { teamIdChanged: true })]));
    return json({ id: 'TEAM-' + groups(s) }, 200, { 'Cache-Control': 'no-store' });
  }
  return null;
}
