// Koru Studio routes: /v1/studio/... Same sign-in, people and database as the Reader (see ARCHITECTURE.md).
//
// Who can do what is decided here, never in the page:
//  - anyone signed in can make a creator profile (18 or over; ages 15-17 wait for the guardian system)
//  - a creator only ever sees and changes their own works, and contract drafts shared with them
//  - a work that hasn't been submitted is its creator's alone: the team can't open it (teamView in workspace.js)
//  - staff roles live in users.roles: reviewer (submissions), rights (rights records), legal (contract drafts),
//    publisher (the catalogue), admin (all)
// A Reader's library, history and chats are not reachable from any of these routes.
// Nothing here signs a contract or moves money. Studio and publishing are on where the server says so (studioOn in util.js).
import { json, err, fail, rand, clean, person, IMAGE_TYPES, MAX_MEDIA, card } from './util.js';
import { LABELS } from './catalogue.js';
import { dashboard } from './stats.js';
import { team } from './team.js';
import { cleanup, isTest } from './cleanup.js';
import { profileShown, setShown, unused, dropPics } from './profile.js';
import { noRoom, used, creatorMax } from './limits.js';
import { staffReports } from './reports.js';
import { marketStudio } from './market.js';
import { forge } from './forge.js';
import { ids, koruId, teamOf, onGitHub, hashOf } from './ids.js';
import { recruitStaff } from './recruit.js';
import { activeStaff } from './active.js';
import { hasPassword } from './password.js';
import { twofaState } from './twofa.js';
import { commentsStaff } from './comments.js';
import { verification } from './verify.js';
import { workspaces, setWorkspace, teamView, SHARED } from './workspace.js';

export const RIGHTS = ['ownership', 'publishing', 'distribution', 'hosting', 'display', 'offline', 'translation', 'commercial', 'adaptation', 'merchandise', 'promotion'];
// what has to be documented before a work can be accepted (accepting still isn't publishing)
export const NEEDED = ['ownership', 'publishing', 'distribution', 'hosting', 'display'];
const ownFormat = f => { const n = f.startsWith('own:') ? clean(f.slice(4), 30).replace(/\s+/g, ' ').trim() : ''; return n ? 'own:' + n : ''; };   // a format someone named themselves
const readsOf = (layout, base) => (Object.hasOwn(FORMATS, layout) ? FORMATS[layout] : base === 'manhwa' ? 's' : 'p') === 's' ? 'scroll' : 'pages';
const formatsOf = t => { try { const j = JSON.parse(t || '[]'); return Array.isArray(j) ? j : []; } catch { return String(t).split(' ').filter(Boolean); } };   // older profiles: words with spaces between
const FLOW = {   // from -> to, for reviewers
  submitted: ['in_review', 'declined'],
  in_review: ['changes', 'accepted', 'declined'],
  changes: ['in_review', 'declined']
};
const MAX_SERIES = 50, MAX_CHAPTERS = 500, MAX_PAGES = 300, MAX_FILE = 10 * 1024 * 1024;
const ID = '([a-z2-9]{12})';
// Contract fields by kind: irrelevant ones are refused, so a draft never carries terms that don't belong to it.
const COMMON = ['parties', 'rights_granted', 'ownership', 'exclusivity', 'territory', 'language', 'duration', 'effective_date', 'renewal', 'termination', 'post_termination', 'disputes', 'governing_law', 'notes'];
const MONEY = ['compensation', 'revenue_basis', 'deductions', 'payment_schedule', 'reporting', 'expenses'];
export const CONTRACT_FIELDS = {
  independent: [...COMMON, 'creator_share', 'koru_share', 'share_exception', 'revenue_basis', 'deductions', 'reporting', 'offline_access', 'removal'],
  originals: [...COMMON, ...MONEY, 'milestones', 'revisions', 'approvals'],
  commission: [...COMMON, ...MONEY, 'milestones', 'revisions', 'approvals', 'budget_approval'],
  collaboration: [...COMMON, 'responsibilities', 'credit', 'compensation'],
  licensing: [...COMMON, ...MONEY, 'licensed_works', 'permitted_uses', 'sublicensing'],
  distribution: [...COMMON, ...MONEY, 'channels'],
  translation: [...COMMON, 'compensation', 'milestones', 'revisions', 'credit'],
  contributor: [...COMMON, 'responsibilities', 'credit', 'compensation']
};
const DRAFT_NOTICE = 'DRAFT. Not a binding agreement. Must be reviewed by a qualified lawyer before anyone signs or relies on it.';

// the named formats, and how each one is read (p = pages, s = one long scroll)
export const FORMATS = { manga: 'p', pages: 'p', dynamic: 'p', splash: 'p', strip: 'p', manhwa: 's', cinema: 's', mixed: 's' };

export async function studio({ env, req, path, M, me, url, ctx, h }) {
  const { one, all, run, audit, notify, body, isAdmin } = h;
  const has = role => isAdmin(env, me) || (me.roles || '').split(' ').includes(role);
  const staff = { reviewer: has('reviewer'), rights: has('rights'), legal: has('legal'), publisher: has('publisher'), recruiter: has('recruiter'), finance: has('finance'), member: has('member'), lead: has('lead'), admin: isAdmin(env, me) };
  const anyStaff = staff.reviewer || staff.rights || staff.legal || staff.publisher || staff.lead;
  const onTeam = anyStaff || staff.recruiter || staff.finance || staff.member;   // has the Team Workspace; recruiters and plain members see none of the creators' works there
  const need = role => { if (!staff[role]) fail(403, 'Not allowed'); };
  // on your own work: only a lead may (the owner's choice, 1 December 2026), and it's in the audit log as that
  const onOwn = (owner, what, target) => { if (owner !== me.id) return; if (!staff.lead) fail(403, `You can't ${what} your own work. Ask someone else on the team.`.replace('check rights', 'check rights on')); ctx.waitUntil(audit(env, me.id, 'studio.own.' + what.split(' ')[0], target)); };
  const now = Date.now();
  const str = (v, max) => clean(v, max).trim();
  const p = path.slice('/studio'.length) || '/';
  let m;

  const profileOf = id => one(env, 'SELECT * FROM creator_profiles WHERE user_id = ?', id);
  async function creator() {
    const c = await profileOf(me.id);
    if (!c) fail(403, 'Make your creator profile first.');
    if (c.status !== 'active') fail(403, 'Your creator profile is suspended.');
    return c;
  }
  // a work this person may see: their own, or for the team one that was submitted or published. 404 for everyone else, so ids can't be guessed at.
  // record: its title, details and rights are enough (a rights checker's or the contracts role's view of an unsubmitted work)
  async function workFor(id, write = false, record = false) {
    const s = await one(env, 'SELECT * FROM series WHERE id = ?', id);
    if (!s) fail(404, 'Not found');
    if (s.owner !== me.id) { const v = write ? null : await teamView(env, staff, id); if (v !== 'all' && !(record && v)) fail(404, 'Not found'); s.view = v; }
    if (write) await creator();
    return s;
  }
  const locked = async id => !!(await one(env, 'SELECT 1 AS x FROM submissions WHERE series_id = ? AND status IN (\'submitted\', \'in_review\')', id));
  async function editable(id) { const s = await workFor(id, true); if (await locked(id)) fail(409, 'This work is with the reviewers. Withdraw the submission to change it.'); return s; }
  const expired = r => !!(r.ends && r.ends < now);
  const rightsOf = async id => (await all(env, 'SELECT * FROM rights_records WHERE series_id = ? ORDER BY right_kind, created', id)).map(r => ({ ...r, state: r.status === 'documented' && expired(r) ? 'expired' : r.status }));
  const missingRights = rows => NEEDED.filter(k => !rows.some(r => r.right_kind === k && r.state === 'documented' && (!r.starts || r.starts <= now)) || rows.some(r => r.right_kind === k && r.state === 'disputed'));
  const parse = (t, d) => { try { return JSON.parse(t); } catch { return d; } };
  const liveOf = d => { const x = typeof d?.data === 'string' ? parse(d.data, {}) : d; return Object.fromEntries((x?.chapters || []).map(c => [c.id, c.at || 0])); };
  const showSeries = ({ layout, view, ...s }) => ({ ...s, format: layout || s.format, reads: readsOf(layout || s.format, s.format), contributors: parse(s.contributors, []) });

  const showProfile = ({ pub, pub_id, asked, chat, ...c }) => ({ ...c, chat: parse(chat, null), formats: formatsOf(c.formats), links: parse(c.links, []), shown: profileShown({ ...c, pub, asked }), page: pub_id });
  // ---- who am I in Studio ----
  if (p === '/me' && M === 'GET') {
    const c = await profileOf(me.id);
    const k = card(me); return json({ user: { ...person(me), named: !!me.nick }, card: { id: k.id, login: k.login, name: k.name, bio: k.bio, avatar: k.avatar, banner: k.banner }, profile: c ? showProfile(c) : null, staff, workspaces: await workspaces(env, me, onTeam), room: { used: await used(env, me.id), max: creatorMax(env) }, required: NEEDED, rights: RIGHTS, contractFields: staff.legal ? CONTRACT_FIELDS : undefined });
  }
  if (p.startsWith('/forge/')) { const r = await forge({ env, req, p, M, me, url, ctx, h, creator }); if (r) return r; }
  if (p === '/market' || p.startsWith('/market/') || p === '/staff/market' || p.startsWith('/staff/market/')) { const r = await marketStudio({ env, req, p, M, me, url, ctx, creator, staff, audit, notify }); if (r) return r; }   // Koru Market (market.js)
  if (p === '/workspace' && M === 'POST') return setWorkspace({ env, req, me, ctx, h, onTeam });
  // the profile picture and the banner (GIFs and other moving pictures too). Readers see them once the team has checked them
  if ((m = p.match(/^\/profile\/(avatar|banner)(\/remove)?$/)) && M === 'POST') {
    const what = m[1], c = await creator(); let id = null;
    if (!m[2]) {
      const type = (req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase(), big = 'That picture is too big (14 MB at most).';
      if (!IMAGE_TYPES.includes(type)) return err(415, 'Use a PNG, JPEG, WebP or GIF picture.');
      if (Number(req.headers.get('Content-Length')) > MAX_MEDIA) return err(413, big);
      const buf = await req.arrayBuffer(); if (!buf.byteLength || buf.byteLength > MAX_MEDIA) return err(413, big);
      if (!h.sniff(new Uint8Array(buf, 0, Math.min(16, buf.byteLength)), type)) return err(415, 'That file isn\'t really a picture.');
      const no = await noRoom(env, me.id, buf.byteLength, now); if (no) return no;
      id = rand(20); await env.MEDIA.put('studio/' + id, buf, { httpMetadata: { contentType: type } }); await run(env, 'INSERT INTO profile_files (id, owner, size) VALUES (?, ?, ?)', id, me.id, buf.byteLength);
    }
    await run(env, `UPDATE creator_profiles SET ${what} = ?, updated = ? WHERE user_id = ?`, id, now, me.id);
    const next = await profileOf(me.id), gone = unused(c, next); if (gone.length) ctx.waitUntil(dropPics(env, gone));
    return json({ profile: showProfile(next) });
  }
  // the creator page follows their chat profile: the name, bio and pictures come from there, and wait for the team like any change.
  // Studio on their computer reads the chat profile and sends it; this server never signs in to the chat for them.
  if (p === '/profile/chat' && M === 'POST') {
    const c = await creator(), b = await body(req);
    if (b.on === false) { await run(env, 'UPDATE creator_profiles SET chat = NULL WHERE user_id = ?', me.id); return json({ profile: showProfile(await profileOf(me.id)) }); }
    const f = b.from || {}, url = u => typeof u === 'string' && /^https?:\/\//.test(u) ? u.slice(0, 300) : null, pen = str(b.name, 60) || c.pen_name, bio = str(b.bio, 1500);
    if (!/^\d{1,12}$/.test(String(f.id ?? ''))) return err(400, 'There\'s no chat profile to follow.');
    const link = JSON.stringify({ id: Number(f.id), login: str(f.login, 60), server: str(f.server, 100), avatar: url(b.avatar), banner: url(b.banner) });
    const moved = pen !== c.pen_name || bio !== c.bio;
    if (moved) await run(env, 'UPDATE creator_profiles SET pen_name = ?, bio = ?, updated = ? WHERE user_id = ?', pen, bio, now, me.id);
    if (link !== c.chat) await run(env, 'UPDATE creator_profiles SET chat = ? WHERE user_id = ?', link, me.id);
    let next = await profileOf(me.id);   // a page readers can see already: the team is asked again by itself
    if (next.pub && profileShown({ ...next, asked: null }) === 'changed' && !next.asked) { await run(env, 'UPDATE creator_profiles SET asked = ? WHERE user_id = ?', now, me.id); next = await profileOf(me.id); }
    return json({ profile: showProfile(next) });
  }
  if ((m = p.match(/^\/avatars\/([a-z2-9]{20})$/)) && M === 'GET') {
    const c = await one(env, 'SELECT user_id FROM creator_profiles WHERE avatar = ?1 OR banner = ?1 OR json_extract(pub, \'$.avatar\') = ?1 OR json_extract(pub, \'$.banner\') = ?1', m[1]);
    if (!c || (c.user_id !== me.id && !anyStaff)) return err(404, 'Not found');
    const o = await env.MEDIA.get('studio/' + m[1]); if (!o) return err(404, 'Not found');
    return new Response(o.body, { headers: { 'Content-Type': o.httpMetadata?.contentType || 'application/octet-stream', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' } });
  }
  if (p === '/profile/show' && M === 'POST') {   // ask for it to be shown to readers, or take it back
    const c = await creator(), b = await body(req);
    if (b.on === false) { await run(env, 'UPDATE creator_profiles SET asked = NULL, pub = NULL, pub_at = NULL WHERE user_id = ?', me.id); ctx.waitUntil(audit(env, me.id, 'studio.profile.hide', me.id)); const gone = unused(c, { ...c, pub: null }); if (gone.length) ctx.waitUntil(dropPics(env, gone)); }
    else if (profileShown(c) !== 'shown') await run(env, 'UPDATE creator_profiles SET asked = ? WHERE user_id = ?', now, me.id);
    return json({ profile: showProfile(await profileOf(me.id)) });
  }
  if ((m = p.match(/^\/staff\/creators\/(\d{1,12})\/profile$/)) && M === 'POST') {   // the team checks it
    if (!staff.reviewer && !staff.lead) return err(403, 'Not allowed');
    const c = await profileOf(Number(m[1])), b = await body(req); if (!c) return err(404, 'Not found');
    if (c.user_id === me.id) { if (!staff.lead) return err(403, 'You can\'t check your own profile. Ask someone else on the team.'); ctx.waitUntil(audit(env, me.id, 'studio.own.profile', me.id)); }
    if (b.ok === true) { if (b.updated !== c.updated) return err(409, 'They changed it meanwhile. Open it again and look first.'); if (c.status !== 'active') return err(409, 'This profile is suspended.'); }
    if (b.hide === true) {   // taken down after a report: readers see only the name until the team shows it again
      if (str(b.note, 300).length < 3) return err(400, 'Write down why.');
      await run(env, 'UPDATE creator_profiles SET asked = NULL, pub = NULL, pub_at = NULL WHERE user_id = ?', c.user_id); const gone = unused(c, { ...c, pub: null }); if (gone.length) ctx.waitUntil(dropPics(env, gone));
      ctx.waitUntil(Promise.all([audit(env, me.id, 'studio.profile.takedown', c.user_id, { note: str(b.note, 300) }), c.user_id !== me.id ? notify(env, c.user_id, 'studio', { profile: 'hidden', note: str(b.note, 300) }) : null]));
      return json({ ok: true, shown: 'no' });
    }
    await setShown({ env, run, ctx, c, on: b.ok === true, now });
    ctx.waitUntil(Promise.all([audit(env, me.id, b.ok === true ? 'studio.profile.approve' : 'studio.profile.refuse', c.user_id, { note: str(b.note, 300) }), c.user_id !== me.id ? notify(env, c.user_id, 'studio', { profile: b.ok === true ? 'shown' : 'refused', note: str(b.note, 300) }) : null]));
    return json({ ok: true, shown: profileShown(await profileOf(c.user_id)) });
  }
  if (p === '/profile' && M === 'POST') {
    const b = await body(req), old = await profileOf(me.id);
    if (old && old.status !== 'active') return err(403, 'Your creator profile is suspended.');
    const pen = str(b.pen_name, 60);
    if (!pen) return err(400, 'Type a pen name.');
    if (!old && b.adult !== true) return err(403, 'Studio is open to creators aged 18 or over for now. The guardian system for ages 15 to 17 isn\'t open yet.');
    const links = (Array.isArray(b.links) ? b.links : []).map(x => str(x, 200)).filter(x => /^https:\/\/[^\s<>"']+\.[^\s<>"']+$/.test(x)).slice(0, 6);
    // named formats, and any they typed themselves
    const formats = JSON.stringify([...new Set((Array.isArray(b.formats) ? b.formats : []).filter(f => typeof f === 'string').map(f => Object.hasOwn(FORMATS, f) ? f : ownFormat(f)).filter(Boolean))].slice(0, 16));
    await run(env, `INSERT INTO creator_profiles (user_id, pen_name, bio, links, languages, formats, adult_at, created, updated, pub_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET pen_name = excluded.pen_name, bio = excluded.bio, links = excluded.links, languages = excluded.languages, formats = excluded.formats, updated = excluded.updated`,
      me.id, pen, str(b.bio, 1500), JSON.stringify(links), str(b.languages, 100), formats, now, now, now, rand(12));
    if (!old) ctx.waitUntil(audit(env, me.id, 'studio.profile.create', me.id));
    const c = await profileOf(me.id);
    return json({ profile: showProfile(c) });
  }

  // ---- the linked account: which devices save to it, and what kinds of things, never what's inside them ----
  if (p === '/account' && M === 'GET') {
    const v = h.vault(env, me.id), at = Object.fromEntries((await v.times()).map(x => [x.device, x.at]));
    const any = o => !!o && typeof o === 'object' && Object.keys(o).length > 0;
    const devices = (await v.list()).filter(f => f?.device).map(f => ({
      device: String(f.device).slice(0, 40), name: clean(f.name || 'Device', 60), studio: f.device === 'koru-studio', at: at[f.device] || 0,
      has: { look: any(f.prefs?.look), library: ['library', 'liked', 'bookmarks', 'history', 'read', 'notes', 'shelves'].some(k => any(f.data?.[k])), streaks: any(f.stats?.days), sources: any(f.prefs?.sources) }
    })).sort((a, b) => b.at - a.at);
    return json({ user: { ...person(me), named: !!me.nick }, koruId: await koruId(env, me), team: teamOf(me), github: onGitHub(me), teamId: (await one(env, 'SELECT tail FROM team_ids WHERE user_id = ? AND revoked_at IS NULL', me.id))?.tail || null, joined: me.joined || null, devices, password: await hasPassword(env, me), twofa: await twofaState(env, me.id) }, 200, { 'Cache-Control': 'private, no-store' });
  }

  // ---- look sync: only the look part of a person's own sync files, never their library or history ----
  if (p === '/look' && M === 'GET') return json({ looks: (await h.vault(env, me.id).list()).map(f => f?.prefs?.look).filter(l => l && typeof l === 'object').slice(0, 30) });
  if (p === '/look' && M === 'POST') {
    const { look } = await body(req);
    if (!look || typeof look !== 'object' || Array.isArray(look) || JSON.stringify(look).length > 120000) return err(400, 'Bad look');
    const { at = 0, theme = {}, looks = [], looksGone = {} } = look;
    if (typeof at !== 'number' || !Array.isArray(looks) || typeof theme !== 'object' || typeof looksGone !== 'object') return err(400, 'Bad look');
    const file = { v: 1, device: 'koru-studio', name: 'Koru Studio', data: {}, removed: {}, prefs: { look: { at: Math.min(at, now + 60000), theme, looks: looks.slice(0, 30), looksGone } } };
    await h.vault(env, me.id).put('koru-studio', JSON.stringify(file));
    return json({ ok: true });
  }

  if (p === '/dashboard' && M === 'GET') return dashboard({ env, url, h, owner: me.id });   // how their own published works are doing

  // ---- works ----
  if (p === '/series' && M === 'GET') {
    const rows = await all(env, 'SELECT s.*, (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id) AS chapters, (SELECT f.id FROM studio_files f WHERE f.series_id = s.id AND f.role = \'cover\' AND f.pos >= 0) AS cover, (SELECT status FROM submissions b WHERE b.series_id = s.id ORDER BY b.created DESC LIMIT 1) AS submission, (SELECT CASE WHEN p.status = \'published\' AND p.publish_at > ' + now + ' THEN \'scheduled\' ELSE p.status END FROM publications p WHERE p.series_id = s.id) AS publication FROM series s WHERE s.owner = ? ORDER BY s.updated DESC', me.id);
    return json({ series: rows.map(showSeries) });
  }
  const seriesFields = b => {
    const title = str(b.title, 120); if (!title) fail(400, 'Type a title.');
    const fmt = typeof b.format !== 'string' ? '' : Object.hasOwn(FORMATS, b.format) ? b.format : ownFormat(b.format);
    if (!fmt) fail(400, 'Pick a format, or type your own.');
    const people = (Array.isArray(b.contributors) ? b.contributors : []).slice(0, 20).map(x => ({ name: str(x?.name, 60), role: str(x?.role, 40) })).filter(x => x.name);
    const rating = ['everyone', 'teen', 'mature'].includes(b.rating) ? b.rating : '';
    return [title, (FORMATS[fmt] || (b.reads === 'scroll' ? 's' : 'p')) === 's' ? 'manhwa' : 'manga', fmt, str(b.synopsis, 3000), str(b.genres, 150), str(b.language, 20) || 'en', JSON.stringify(people), rating];
  };
  if (p === '/series' && M === 'POST') {
    await creator();
    const f = seriesFields(await body(req));
    if ((await one(env, 'SELECT COUNT(*) AS n FROM series WHERE owner = ?', me.id)).n >= MAX_SERIES) return err(429, `You can have ${MAX_SERIES} works.`);
    const id = rand(12);
    await run(env, 'INSERT INTO series (id, owner, title, format, layout, synopsis, genres, language, contributors, rating, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, me.id, ...f, now, now);
    return json({ series: showSeries(await one(env, 'SELECT * FROM series WHERE id = ?', id)) });
  }
  if ((m = p.match(new RegExp(`^/series/${ID}$`)))) {
    if (M === 'GET') {
      const s = await workFor(m[1], false, true), rights = await rightsOf(s.id);
      if (s.view === 'record') return json({ series: showSeries(s), mine: false, record: true, rights, missingRights: missingRights(rights), chapters: [], files: [], submissions: [], publication: null });
      return json({
        series: showSeries(s), mine: s.owner === me.id, rights, missingRights: missingRights(rights),
        chapters: await all(env, 'SELECT c.*, (SELECT COUNT(*) FROM studio_files f WHERE f.chapter_id = c.id) AS pages FROM chapters c WHERE c.series_id = ? ORDER BY c.number', s.id),
        files: await all(env, 'SELECT id, chapter_id, role, pos, type, size FROM studio_files WHERE series_id = ? AND pos >= 0 ORDER BY chapter_id, pos', s.id),
        submissions: (await all(env, 'SELECT * FROM submissions WHERE series_id = ? ORDER BY created DESC', s.id)).map(({ snapshot, ...x }) => x),
        publication: await one(env, 'SELECT status, label, publish_at, first_at, updated, reason FROM publications WHERE series_id = ?', s.id),
        live: liveOf(await one(env, 'SELECT data FROM publications WHERE series_id = ?', s.id))   // chapter id -> when it's out for readers
      });
    }
    if (M === 'POST') {
      await editable(m[1]);
      await run(env, 'UPDATE series SET title = ?, format = ?, layout = ?, synopsis = ?, genres = ?, language = ?, contributors = ?, rating = ?, updated = ? WHERE id = ?', ...seriesFields(await body(req)), now, m[1]);
      return json({ series: showSeries(await one(env, 'SELECT * FROM series WHERE id = ?', m[1])) });
    }
  }
  if ((m = p.match(new RegExp(`^/series/${ID}/chapters$`))) && M === 'POST') {
    await editable(m[1]);
    const b = await body(req), n = Number(b.number);
    if (!Number.isFinite(n) || n < 0 || n > 100000) return err(400, 'Type a chapter number.');
    if ((await one(env, 'SELECT COUNT(*) AS n FROM chapters WHERE series_id = ?', m[1])).n >= MAX_CHAPTERS) return err(429, 'That\'s the most chapters a work can have.');
    if (await one(env, 'SELECT 1 AS x FROM chapters WHERE series_id = ? AND number = ?', m[1], n)) return err(409, `There's already a chapter ${n}.`);
    const id = rand(12);
    await run(env, 'INSERT INTO chapters (id, series_id, number, title, notes, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)', id, m[1], n, str(b.title, 120), str(b.notes, 2000), now, now);
    return json({ chapter: await one(env, 'SELECT * FROM chapters WHERE id = ?', id) });
  }

  // ---- private files (pages and covers) ----
  if ((m = p.match(new RegExp(`^/series/${ID}/files$`))) && M === 'POST') {
    await editable(m[1]);
    const role = url.searchParams.get('role') === 'cover' ? 'cover' : 'page', chapter = url.searchParams.get('chapter') || null;
    const type = (req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (!IMAGE_TYPES.includes(type)) return err(415, 'Upload a PNG, JPEG, GIF or WebP picture.');
    if (Number(req.headers.get('Content-Length')) > MAX_FILE) return err(413, 'Pictures can be 10 MB.');
    if (role === 'page') {
      if (!chapter || !(await one(env, 'SELECT 1 AS x FROM chapters WHERE id = ? AND series_id = ?', chapter, m[1]))) return err(400, 'Pick a chapter of this work.');
      if ((await one(env, 'SELECT COUNT(*) AS n FROM studio_files WHERE chapter_id = ?', chapter)).n >= MAX_PAGES) return err(429, 'That\'s the most pages a chapter can have.');
    }
    const buf = await req.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > MAX_FILE) return err(413, 'Pictures can be 10 MB.');
    if (!h.sniff(new Uint8Array(buf), type)) return err(415, 'That file isn\'t really a picture.');
    const no = await noRoom(env, me.id, buf.byteLength, now); if (no) return no;
    const id = rand(20), pos = role === 'page' ? (await one(env, 'SELECT COALESCE(MAX(pos), 0) + 1 AS n FROM studio_files WHERE chapter_id = ?', chapter)).n : 0;
    await env.MEDIA.put('studio/' + id, buf, { httpMetadata: { contentType: type } });
    if (role === 'cover') {
      const old = await one(env, 'SELECT id FROM studio_files WHERE series_id = ? AND role = \'cover\' AND pos >= 0', m[1]);
      // a cover that was part of an accepted submission is kept (readers may be seeing it), just no longer the current one
      if (old && await one(env, 'SELECT 1 AS x FROM submissions WHERE series_id = ? AND snapshot IS NOT NULL', m[1])) await run(env, 'UPDATE studio_files SET pos = -1 WHERE id = ?', old.id);
      else if (old) { await run(env, 'DELETE FROM studio_files WHERE id = ?', old.id); ctx.waitUntil(env.MEDIA.delete('studio/' + old.id)); }
    }
    await run(env, 'INSERT INTO studio_files (id, series_id, chapter_id, role, pos, type, size, owner, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, m[1], role === 'page' ? chapter : null, role, pos, type, buf.byteLength, me.id, now);
    return json({ file: { id, role, pos, type, size: buf.byteLength, chapter_id: role === 'page' ? chapter : null } });
  }
  // take pages out, or move one. A page that was part of an accepted submission is kept (readers may be seeing it), just no longer in the draft.
  async function takeOut(series, ids) {
    if (!ids.length) return;
    const keep = await one(env, 'SELECT 1 AS x FROM submissions WHERE series_id = ? AND snapshot IS NOT NULL', series);
    await env.DB.batch(ids.map(id => keep ? env.DB.prepare('UPDATE studio_files SET pos = -1, chapter_id = NULL WHERE id = ?').bind(id) : env.DB.prepare('DELETE FROM studio_files WHERE id = ?').bind(id)));
    if (!keep) ctx.waitUntil(env.MEDIA.delete(ids.map(id => 'studio/' + id)));
  }
  if ((m = p.match(new RegExp(`^/series/${ID}/files/([a-z2-9]{20})/(remove|move)$`))) && M === 'POST') {
    await editable(m[1]);
    const f = await one(env, 'SELECT * FROM studio_files WHERE id = ? AND series_id = ? AND role = \'page\' AND pos >= 0', m[2], m[1]);
    if (!f) return err(404, 'Not found');
    if (m[3] === 'remove') await takeOut(m[1], [f.id]);
    else {
      const b = await body(req), other = b.by === -1 ? await one(env, 'SELECT id, pos FROM studio_files WHERE chapter_id = ? AND pos >= 0 AND pos < ? ORDER BY pos DESC LIMIT 1', f.chapter_id, f.pos) : b.by === 1 ? await one(env, 'SELECT id, pos FROM studio_files WHERE chapter_id = ? AND pos > ? ORDER BY pos LIMIT 1', f.chapter_id, f.pos) : fail(400, 'Bad request');
      if (other) await env.DB.batch([env.DB.prepare('UPDATE studio_files SET pos = ? WHERE id = ?').bind(other.pos, f.id), env.DB.prepare('UPDATE studio_files SET pos = ? WHERE id = ?').bind(f.pos, other.id)]);
    }
    await run(env, 'UPDATE series SET updated = ? WHERE id = ?', now, m[1]);
    return json({ ok: true });
  }
  if ((m = p.match(new RegExp(`^/series/${ID}/chapters/${ID}/clear$`))) && M === 'POST') {
    await editable(m[1]);
    const ids = (await all(env, 'SELECT id FROM studio_files WHERE series_id = ? AND chapter_id = ? AND role = \'page\'', m[1], m[2])).map(f => f.id);
    await takeOut(m[1], ids);
    return json({ removed: ids.length });
  }
  if ((m = p.match(/^\/files\/([a-z2-9]{20})$/)) && M === 'GET') {
    const f = await one(env, 'SELECT * FROM studio_files WHERE id = ?', m[1]);
    if (!f) return err(404, 'Not found');
    await workFor(f.series_id);
    const o = await env.MEDIA.get('studio/' + f.id);
    if (!o) return err(404, 'Not found');
    return new Response(o.body, { headers: { 'Content-Type': f.type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' } });
  }

  // ---- submissions ----
  if ((m = p.match(new RegExp(`^/series/${ID}/submit$`))) && M === 'POST') {
    const s = await editable(m[1]), b = await body(req);
    if (b.track && b.track !== 'independent') return err(400, 'Koru Originals isn\'t open.');
    if (!(await one(env, 'SELECT 1 AS x FROM chapters WHERE series_id = ?', s.id))) return err(400, 'Add at least one chapter first.');
    if (!(await one(env, 'SELECT 1 AS x FROM rights_records WHERE series_id = ? AND right_kind = \'ownership\' AND status != \'revoked\'', s.id))) return err(400, 'Say who owns this work first (Rights).');
    const open = await one(env, 'SELECT * FROM submissions WHERE series_id = ? AND status = \'changes\'', s.id);
    const id = open?.id || rand(12);
    const st = open
      ? [env.DB.prepare('UPDATE submissions SET status = \'submitted\', track = ?, pitch = ?, updated = ? WHERE id = ?').bind('independent', str(b.pitch, 4000), now, id)]
      : [env.DB.prepare('INSERT INTO submissions (id, series_id, track, pitch, created_by, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, s.id, 'independent', str(b.pitch, 4000), me.id, now, now)];
    st.push(env.DB.prepare('INSERT INTO submission_events (submission_id, actor, from_status, to_status, note, at) VALUES (?, ?, ?, \'submitted\', \'\', ?)').bind(id, me.id, open ? 'changes' : null, now));
    await env.DB.batch(st);
    return json({ submission: await one(env, 'SELECT * FROM submissions WHERE id = ?', id) });
  }
  if ((m = p.match(new RegExp(`^/submissions/${ID}$`))) && M === 'GET') {
    const sub = await one(env, 'SELECT * FROM submissions WHERE id = ?', m[1]);
    if (!sub) return err(404, 'Not found');
    await workFor(sub.series_id);
    return json({ submission: sub, events: await all(env, 'SELECT e.*, COALESCE(u.nick, u.name, u.login) AS who FROM submission_events e JOIN users u ON u.id = e.actor WHERE e.submission_id = ? ORDER BY e.id', sub.id) });
  }
  if ((m = p.match(new RegExp(`^/submissions/${ID}/withdraw$`))) && M === 'POST') {
    const sub = await one(env, 'SELECT * FROM submissions WHERE id = ?', m[1]);
    if (!sub) return err(404, 'Not found');
    await workFor(sub.series_id, true);
    return moveTo(sub, 'withdrawn', '', ['submitted', 'in_review', 'changes']);
  }
  async function moveTo(sub, to, note, from) {
    if (!from.includes(sub.status)) return err(409, 'That isn\'t possible from here.');
    // only if it hasn't moved meanwhile, so two reviewers can't both decide
    const r = await run(env, 'UPDATE submissions SET status = ?, reviewer = CASE WHEN ? THEN ? ELSE reviewer END, updated = ? WHERE id = ? AND status = ?', to, to !== 'withdrawn' ? 1 : 0, me.id, now, sub.id, sub.status);
    if (!r.meta.changes) return err(409, 'Someone else just changed this. Open it again.');
    if (to === 'accepted') await run(env, 'UPDATE submissions SET snapshot = ? WHERE id = ?', JSON.stringify(await snapshot(sub.series_id)), sub.id);
    await run(env, 'INSERT INTO submission_events (submission_id, actor, from_status, to_status, note, at) VALUES (?, ?, ?, ?, ?, ?)', sub.id, me.id, sub.status, to, note, now);
    ctx.waitUntil(Promise.all([audit(env, me.id, 'studio.submission.' + to, sub.id), to !== 'withdrawn' ? notify(env, sub.created_by, 'studio', { submission: sub.id, status: to }) : null]));
    return json({ submission: await one(env, 'SELECT id, series_id, track, status, updated FROM submissions WHERE id = ?', sub.id) });
  }
  // exactly what was accepted (the work can't change while it's being reviewed)
  // ---- chapters of a published work: out now or on a date, without review (the owner's choice, 4 December 2026: "like Tapas") ----
  // The work was approved once; after that its creator puts chapters out themselves. Readers can report, and the team can still
  // pause or remove the whole work. A chapter already out can be updated (its pages as they are now) or taken down.
  if ((m = p.match(new RegExp(`^/series/${ID}/chapters/${ID}/(release|unrelease)$`))) && M === 'POST') {
    const s = await workFor(m[1], true);
    if (s.owner !== me.id) return err(404, 'Not found');
    const pub = await one(env, 'SELECT * FROM publications WHERE series_id = ?', s.id);
    if (!pub) return err(409, 'The work has to be approved and published once first. After that, new chapters go out without review.');
    if (pub.status !== 'published') return err(409, 'The team paused this work, so chapters can\'t go out right now.');
    const c = await one(env, 'SELECT id, number, title FROM chapters WHERE id = ? AND series_id = ?', m[2], s.id);
    if (!c) return err(404, 'Not found');
    const data = parse(pub.data, { chapters: [] }), list = data.chapters || [], had = list.find(x => x.id === c.id), release = m[3] === 'release';
    let next, at = null;
    if (release) {
      const pages = (await all(env, 'SELECT id FROM studio_files WHERE series_id = ? AND chapter_id = ? AND pos >= 0 ORDER BY pos', s.id, c.id)).map(f => f.id);
      if (!pages.length) return err(400, 'Add its pages first.');
      const b = await body(req), want = b.at == null ? now : Number(b.at);
      if (!Number.isFinite(want) || want > now + 366 * 864e5) return err(400, 'Pick a date within a year.');
      at = had && had.at <= now ? had.at : Math.max(want, now);   // one already out keeps its date; this updates its pages
      next = [...list.filter(x => x.id !== c.id), { id: c.id, number: c.number, title: c.title, pages, at }].sort((a, b) => a.number - b.number);
    } else {
      if (!had) return err(409, 'That chapter isn\'t out.');
      next = list.filter(x => x.id !== c.id);
      if (!next.some(x => x.at <= now)) return err(409, 'Readers would have no chapters left. Put another one out first, or ask the team to take the work down.');
    }
    const nd = { ...data, chapters: next }, ids = [nd.cover, ...next.flatMap(x => x.pages)].filter(Boolean);
    await env.DB.batch([
      env.DB.prepare("UPDATE publications SET data = ?, updated = ? WHERE series_id = ? AND status = 'published'").bind(JSON.stringify(nd), release && at <= now ? now : pub.updated, s.id),
      env.DB.prepare('DELETE FROM publication_files WHERE series_id = ?').bind(s.id),
      env.DB.prepare('INSERT OR IGNORE INTO publication_files (file_id, series_id) SELECT value, ? FROM json_each(?)').bind(s.id, JSON.stringify(ids))
    ]);
    ctx.waitUntil(audit(env, me.id, 'studio.chapter.' + (release ? (had ? (had.at <= now ? 'update' : 'reschedule') : at > now ? 'schedule' : 'release') : 'unrelease'), s.id, { chapter: c.id, at }));
    return json({ ok: true, at, live: liveOf(nd) });
  }
  async function snapshot(id) {
    const s = await one(env, 'SELECT s.*, c.pen_name FROM series s LEFT JOIN creator_profiles c ON c.user_id = s.owner WHERE s.id = ?', id);
    const files = await all(env, 'SELECT id, chapter_id, role, pos FROM studio_files WHERE series_id = ? AND pos >= 0 ORDER BY pos', id);
    const chapters = await all(env, 'SELECT id, number, title FROM chapters WHERE series_id = ? ORDER BY number', id);
    return { title: s.title, synopsis: s.synopsis, creator: s.pen_name || '', contributors: parse(s.contributors, []), genres: s.genres, language: s.language, format: s.layout || s.format, reads: readsOf(s.layout || s.format, s.format), rating: s.rating,
      cover: files.find(f => f.role === 'cover')?.id || null, chapters: chapters.map(c => ({ ...c, pages: files.filter(f => f.chapter_id === c.id).map(f => f.id) })) };
  }
  // a right was disputed, withdrawn or revoked: the work leaves the catalogue until it's sorted out
  async function holdIfNeeded(id, why) {
    if (!missingRights(await rightsOf(id)).length) return;
    const r = await run(env, 'UPDATE publications SET status = \'paused\', reason = ?, updated = ? WHERE series_id = ? AND status = \'published\'', why, now, id);
    if (r.meta.changes) ctx.waitUntil(audit(env, me.id, 'studio.publication.hold', id, { why }));
  }

  // ---- rights records ----
  if ((m = p.match(new RegExp(`^/series/${ID}/rights$`))) && M === 'POST') {
    const s = await workFor(m[1], true), b = await body(req);
    if (!RIGHTS.includes(b.right_kind)) return err(400, 'Pick which right this is.');
    const holder = str(b.holder, 120); if (!holder) return err(400, 'Say who holds this right.');
    const time = v => v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : fail(400, 'Bad date');
    const starts = time(b.starts), ends = time(b.ends);
    if (starts && ends && ends <= starts) return err(400, 'It ends before it starts.');
    if ((await one(env, 'SELECT COUNT(*) AS n FROM rights_records WHERE series_id = ?', s.id)).n >= 100) return err(429, 'That\'s a lot of rights records for one work.');
    const id = rand(12);
    await run(env, 'INSERT INTO rights_records (id, series_id, right_kind, holder, basis, territory, language, exclusive, starts, ends, created_by, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, s.id, b.right_kind, holder, str(b.basis, 1000), str(b.territory, 120) || 'worldwide', str(b.language, 60) || 'all', b.exclusive ? 1 : 0, starts, ends, me.id, now, now);
    return json({ rights: await rightsOf(s.id) });
  }
  if ((m = p.match(new RegExp(`^/rights/${ID}/withdraw$`))) && M === 'POST') {
    const r = await one(env, 'SELECT * FROM rights_records WHERE id = ?', m[1]);
    if (!r) return err(404, 'Not found');
    await workFor(r.series_id, true);
    await run(env, 'UPDATE rights_records SET status = \'revoked\', updated = ? WHERE id = ?', now, r.id);
    ctx.waitUntil(audit(env, me.id, 'studio.rights.withdrawn', r.id));
    await holdIfNeeded(r.series_id, 'A right it needs was withdrawn');
    return json({ rights: await rightsOf(r.series_id) });
  }

  // ---- contract drafts shared with me ----
  // mine=1: only what's shared with me, also for someone with the contracts role (their Creator Workspace)
  const asParty = url.searchParams.get('mine') === '1', legal = staff.legal && !asParty;
  if (p === '/contracts' && M === 'GET') {
    const rows = legal ? await all(env, 'SELECT c.*, s.title AS series, COALESCE(u.nick, u.name, u.login) AS party_name FROM contracts c LEFT JOIN series s ON s.id = c.series_id LEFT JOIN users u ON u.id = c.party ORDER BY c.updated DESC LIMIT 200')
      : await all(env, 'SELECT c.*, s.title AS series FROM contracts c LEFT JOIN series s ON s.id = c.series_id WHERE c.party = ? AND c.status = \'shared\' ORDER BY c.updated DESC', me.id);
    return json({ contracts: rows, notice: DRAFT_NOTICE });
  }
  if ((m = p.match(new RegExp(`^/contracts/${ID}$`))) && M === 'GET') {
    const c = await one(env, 'SELECT * FROM contracts WHERE id = ?', m[1]);
    if (!c || !(legal || (c.party === me.id && c.status === 'shared'))) return err(404, 'Not found');
    const versions = (await all(env, 'SELECT * FROM contract_versions WHERE contract_id = ? ORDER BY version DESC', c.id)).map(v => ({ ...v, fields: parse(v.fields, {}) }));
    // the other side sees the shared version, not the team's notes and earlier drafts
    return json({ contract: c, notice: DRAFT_NOTICE, versions: legal ? versions : versions.slice(0, 1).map(({ note, ...v }) => v) });
  }

  // ---- staff ----
  if (p === '/team/mine' || /^\/staff\/recruit(\/|$)/.test(p)) { const r = await recruitStaff({ env, req, p, M, me, url, ctx, h, staff, hashOf }); return r || err(404, 'Not found'); }
  if (p === '/team/join' || p === '/team/change' || p.startsWith('/staff/team/ids')) { const r = await ids({ env, req, p, M, me, ctx, h, staff }); if (r) return r; }
  if (M === 'POST' && (/^\/staff\/(works|creators)\/[^/]+\/delete$/.test(p) || p === '/staff/test/clear')) { const r = await cleanup({ env, p, M, me, ctx, h, staff }); if (r) return r; }
  if (p === '/staff/active' && M === 'GET') return activeStaff({ env, me, h, staff });   // how many people use Koru: leads only
  if (p === '/verification' || p === '/verification/request' || p.startsWith('/staff/verification') || /^\/staff\/creators\/\d+\/unverify$/.test(p)) { const r = await verification({ env, req, p, M, me, staff, ctx, h }); if (r) return r; }   // the creator's ✓ (verify.js)
  if (p.startsWith('/staff/comments')) { const r = await commentsStaff({ env, req, p, M, me, staff, ctx, h }); if (r) return r; }   // reported comments (comments.js)
  if (/^\/staff\/reports(\/|$)/.test(p)) { const r = await staffReports({ env, req, p, M, me, url, ctx, h, staff }); if (r) return r; }
  if (/^\/staff\/(overview|dashboard|creators|team)(\/|$)/.test(p)) {
    if (!anyStaff) fail(403, 'Not allowed');
    const r = await team({ env, req, p, M, me, url, ctx, h, staff });
    if (r) return r;
  }
  if (p === '/staff/submissions' && M === 'GET') {
    need('reviewer');
    const st = url.searchParams.get('status') || 'submitted';
    return json({ submissions: await all(env, 'SELECT b.*, s.title, COALESCE(NULLIF(s.layout, \'\'), s.format) AS format, c.pen_name FROM submissions b JOIN series s ON s.id = b.series_id LEFT JOIN creator_profiles c ON c.user_id = s.owner WHERE b.status = ? AND ' + SHARED + ' ORDER BY b.updated LIMIT 100', st) });
  }
  if ((m = p.match(new RegExp(`^/staff/submissions/${ID}$`))) && M === 'POST') {
    need('reviewer');
    const sub = await one(env, 'SELECT b.*, s.owner FROM submissions b JOIN series s ON s.id = b.series_id WHERE b.id = ?', m[1]);
    if (!sub) return err(404, 'Not found');
    onOwn(sub.owner, 'review', sub.id);
    const b = await body(req), to = b.status, note = str(b.note, 2000);
    if (!(FLOW[sub.status] || []).includes(to)) return err(409, 'That isn\'t possible from here.');
    if (['changes', 'declined'].includes(to) && !note) return err(400, 'Tell the creator why.');
    if (to === 'accepted') {
      const miss = missingRights(await rightsOf(sub.series_id));
      if (miss.length) return err(409, 'Not approved: these rights aren\'t checked yet: ' + miss.join(', ') + '. The creator adds them in the work\'s Rights tab, then the team checks them in Team, Rights.');
    }
    return moveTo(sub, to, note, [sub.status]);
  }
  // ---- the catalogue (Koru Reader reads it at /v1/catalogue) ----
  if (p === '/staff/publications' && M === 'GET') {
    need('publisher');
    const ready = await all(env, `SELECT b.id AS submission, b.series_id, b.track, s.title, COALESCE(NULLIF(s.layout, ''), s.format) AS format, b.updated FROM submissions b JOIN series s ON s.id = b.series_id LEFT JOIN publications p ON p.series_id = b.series_id
      WHERE b.status = 'accepted' AND b.snapshot IS NOT NULL AND (p.series_id IS NULL OR p.submission != b.id) AND b.created = (SELECT MAX(x.created) FROM submissions x WHERE x.series_id = b.series_id AND x.status = 'accepted') ORDER BY b.updated LIMIT 100`);
    return json({ open: true, test: env.ENVIRONMENT === 'dev', labels: LABELS, ready, publications: (await all(env, 'SELECT p.series_id, p.title, p.status, p.label, p.publish_at, p.first_at, p.updated, p.reason, s.owner, u.login FROM publications p JOIN series s ON s.id = p.series_id JOIN users u ON u.id = s.owner ORDER BY (p.status = \'published\') DESC, p.updated DESC LIMIT 200')).map(({ owner, login, ...x }) => ({ ...x, test: isTest({ id: owner, login }), mine: owner === me.id })) });
  }
  if ((m = p.match(new RegExp(`^/staff/publish/${ID}$`))) && M === 'POST') {
    need('publisher');
    const s = await one(env, 'SELECT * FROM series WHERE id = ?', m[1]);
    if (!s) return err(404, 'Not found');
    onOwn(s.owner, 'publish', s.id);
    const b = await body(req), label = b.label || 'independent';
    if (!LABELS[label]) return err(400, 'Pick how it\'s published.');
    if (label !== 'independent') return err(409, `"${LABELS[label]}" needs a signed agreement, and signing isn't available yet.`);
    const sub = await one(env, 'SELECT * FROM submissions WHERE series_id = ? AND status = \'accepted\' AND snapshot IS NOT NULL ORDER BY created DESC LIMIT 1', s.id);
    if (!sub) return err(409, 'It hasn\'t been approved by a reviewer.');
    const snap = parse(sub.snapshot, null), rights = await rightsOf(s.id), miss = missingRights(rights), lacks = [!snap.cover && 'a cover', !snap.synopsis && 'a synopsis', !snap.rating && 'an audience rating', (!snap.chapters.length || snap.chapters.some(c => !c.pages.length)) && 'pages in every chapter', !snap.creator && 'a creator name'].filter(Boolean);
    if (miss.length) return err(409, 'These rights aren\'t checked: ' + miss.join(', ') + '.');
    if (lacks.length) return err(409, 'It still needs: ' + lacks.join(', ') + '.');
    const at = b.publish_at ? Number(b.publish_at) : now;
    if (!Number.isFinite(at) || at > now + 366 * 864e5) return err(400, 'Pick a date within a year.');
    const old = await one(env, 'SELECT * FROM publications WHERE series_id = ?', s.id), before = new Map(old ? parse(old.data, { chapters: [] }).chapters.map(c => [c.id, c.at]) : []);
    if (old && old.status === 'published' && at > now) return err(409, 'It\'s already public. Pause it first to schedule it.');
    const start = Math.max(at, now);
    // chapters the creator put out themselves (no review, see /release below) stay when the team publishes a newer approval
    const direct = old ? (parse(old.data, { chapters: [] }).chapters || []).filter(c => !snap.chapters.some(x => x.id === c.id)) : [];
    const data = { ...snap, chapters: [...snap.chapters.map(c => ({ ...c, at: Math.min(before.get(c.id) || start, start) })), ...direct].sort((a, b) => a.number - b.number) };
    // the earliest end among the rights it needs (the latest-ending record counts for each right)
    const ends = NEEDED.map(k => { const rs = rights.filter(r => r.right_kind === k && r.state === 'documented'); return rs.some(r => !r.ends) ? Infinity : Math.max(...rs.map(r => r.ends)); });
    const until = Math.min(...ends), ids = [snap.cover, ...data.chapters.flatMap(c => c.pages)];
    const st = [
      env.DB.prepare(`INSERT INTO publications (series_id, submission, status, label, title, data, publish_at, rights_until, first_at, updated, published_by, reason) VALUES (?, ?, 'published', ?, ?, ?, ?, ?, ?, ?, ?, '')
        ON CONFLICT(series_id) DO UPDATE SET submission = excluded.submission, status = 'published', label = excluded.label, title = excluded.title, data = excluded.data, publish_at = excluded.publish_at, rights_until = excluded.rights_until, updated = excluded.updated, published_by = excluded.published_by, reason = ''`)
        .bind(s.id, sub.id, label, snap.title, JSON.stringify(data), start, Number.isFinite(until) ? until : null, start, now, me.id),
      env.DB.prepare('DELETE FROM publication_files WHERE series_id = ?').bind(s.id),
      env.DB.prepare('INSERT INTO publication_files (file_id, series_id) SELECT value, ? FROM json_each(?)').bind(s.id, JSON.stringify(ids))
    ];
    await env.DB.batch(st);   // all of it or none of it
    ctx.waitUntil(Promise.all([audit(env, me.id, old ? 'studio.publication.update' : 'studio.publication.publish', s.id, { label, at: start }), notify(env, s.owner, 'studio', { series: s.id, status: start > now ? 'scheduled' : old && old.status === 'published' && old.publish_at <= now ? 'updated' : 'published' })]));
    return json({ ok: true, publish_at: start, chapters: data.chapters.length });
  }
  if ((m = p.match(new RegExp(`^/staff/publications/${ID}/status$`))) && M === 'POST') {
    need('publisher');
    const b = await body(req), why = str(b.reason, 500);
    if (!['paused', 'removed'].includes(b.status)) return err(400, 'Use publish to put it back.');
    if (!why) return err(400, 'Write down why.');
    const r = await run(env, 'UPDATE publications SET status = ?, reason = ?, updated = ? WHERE series_id = ?', b.status, why, now, m[1]);
    if (!r.meta.changes) return err(404, 'Not found');
    const s = await one(env, 'SELECT owner FROM series WHERE id = ?', m[1]);
    ctx.waitUntil(Promise.all([audit(env, me.id, 'studio.publication.' + b.status, m[1], { why }), notify(env, s.owner, 'studio', { series: m[1], status: b.status })]));
    return json({ ok: true });
  }
  if (p === '/staff/rights' && M === 'GET') {
    need('rights');
    return json({ rights: await all(env, 'SELECT r.*, s.title, c.pen_name FROM rights_records r JOIN series s ON s.id = r.series_id LEFT JOIN creator_profiles c ON c.user_id = s.owner WHERE r.status IN (\'claimed\', \'disputed\') ORDER BY r.updated LIMIT 200') });
  }
  if ((m = p.match(new RegExp(`^/staff/rights/${ID}$`))) && M === 'POST') {
    need('rights');
    const r = await one(env, 'SELECT r.*, s.owner FROM rights_records r JOIN series s ON s.id = r.series_id WHERE r.id = ?', m[1]);
    if (!r) return err(404, 'Not found');
    onOwn(r.owner, 'check rights', r.id);
    const b = await body(req), ev = str(b.evidence, 2000);
    if (!['documented', 'disputed', 'revoked', 'claimed'].includes(b.status)) return err(400, 'Bad status');
    if (!ev) return err(400, 'Write down what you checked.');
    await run(env, 'UPDATE rights_records SET status = ?, evidence = ?, checked_by = ?, checked_at = ?, updated = ? WHERE id = ?', b.status, ev, me.id, now, now, r.id);
    ctx.waitUntil(audit(env, me.id, 'studio.rights.' + b.status, r.id, { from: r.status }));
    await holdIfNeeded(r.series_id, 'A right it needs is ' + b.status);
    return json({ rights: await rightsOf(r.series_id) });
  }
  if (p === '/staff/contracts' && M === 'POST') {
    need('legal');
    const b = await body(req);
    if (!CONTRACT_FIELDS[b.kind]) return err(400, 'Pick the kind of agreement.');
    const title = str(b.title, 160); if (!title) return err(400, 'Type a title.');
    let party = null, series = null;
    if (b.series_id) { series = await one(env, 'SELECT * FROM series WHERE id = ?', String(b.series_id)); if (!series || (series.owner !== me.id && !(await teamView(env, staff, series.id)))) return err(400, 'No such work.'); }
    if (b.party_login) { party = await one(env, 'SELECT id FROM users WHERE login = ? COLLATE NOCASE', str(b.party_login, 40)); if (!party) return err(400, 'Nobody with that username has signed in to Koru.'); }
    const fields = contractFields(b.kind, b.fields || {});
    const id = rand(12);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO contracts (id, kind, title, series_id, party, created_by, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, b.kind, title, series?.id || null, party?.id || null, me.id, now, now),
      env.DB.prepare('INSERT INTO contract_versions (contract_id, version, fields, note, created_by, created) VALUES (?, 1, ?, ?, ?, ?)').bind(id, JSON.stringify(fields), str(b.note, 500), me.id, now)
    ]);
    ctx.waitUntil(audit(env, me.id, 'studio.contract.create', id, { kind: b.kind }));
    return json({ id });
  }
  if ((m = p.match(new RegExp(`^/staff/contracts/${ID}/version$`))) && M === 'POST') {
    need('legal');
    const c = await one(env, 'SELECT * FROM contracts WHERE id = ?', m[1]);
    if (!c) return err(404, 'Not found');
    if (c.status === 'archived') return err(409, 'This draft is archived.');
    const b = await body(req), v = c.version + 1;
    if (Number(b.base) !== c.version) return err(409, 'Someone saved a newer version. Open it again.');
    const fields = contractFields(c.kind, b.fields || {});
    await env.DB.batch([   // both or neither; the version number is the key, so two saves at once can't both land
      env.DB.prepare('INSERT INTO contract_versions (contract_id, version, fields, note, created_by, created) VALUES (?, ?, ?, ?, ?, ?)').bind(c.id, v, JSON.stringify(fields), str(b.note, 500), me.id, now),
      env.DB.prepare('UPDATE contracts SET version = ?, status = \'draft\', updated = ? WHERE id = ?').bind(v, now, c.id)   // changed terms have to be shared again
    ]);
    ctx.waitUntil(audit(env, me.id, 'studio.contract.version', c.id, { version: v }));
    return json({ version: v });
  }
  if ((m = p.match(new RegExp(`^/staff/contracts/${ID}/status$`))) && M === 'POST') {
    need('legal');
    const c = await one(env, 'SELECT * FROM contracts WHERE id = ?', m[1]);
    if (!c) return err(404, 'Not found');
    const to = (await body(req)).status;
    if (!['draft', 'shared', 'archived'].includes(to)) return err(400, 'Drafts can only be draft, shared or archived. Signing isn\'t available.');
    if (to === 'shared' && !c.party) return err(400, 'Pick the other party first.');
    await run(env, 'UPDATE contracts SET status = ?, updated = ? WHERE id = ?', to, now, c.id);
    ctx.waitUntil(Promise.all([audit(env, me.id, 'studio.contract.' + to, c.id), to === 'shared' ? notify(env, c.party, 'studio', { contract: c.id, status: 'shared' }) : null]));
    return json({ ok: true, status: to });
  }
  function contractFields(kind, f) {
    const out = {};
    for (const [k, v] of Object.entries(f)) {
      if (!CONTRACT_FIELDS[kind].includes(k)) fail(400, `"${k}" isn't part of a ${kind} agreement.`);
      const t = str(v, 4000); if (t) out[k] = t;
    }
    if (kind === 'independent') {
      out.creator_share ||= '60'; out.koru_share ||= '40';
      const a = Number(out.creator_share), b = Number(out.koru_share);
      if (!(a >= 0 && b >= 0 && a + b === 100)) fail(400, 'The shares have to add up to 100.');
      if ((a !== 60) && !out.share_exception) fail(400, 'A split other than 60/40 needs the exception written down: who authorised it, why, and from when.');
    }
    return out;
  }
  return null;
}
