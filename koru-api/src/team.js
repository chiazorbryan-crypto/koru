// The Koru team's overview (/v1/studio/staff/...): what's waiting, how the catalogue and each creator are doing, and who's on the team.
// Team members see a creator's submitted and published works, submissions and totals. Of an unsubmitted draft, only how far it is. Never a Reader's library, history, chats or who read what.
// Opening one creator is written in the audit log. Only a lead (or admin) changes who's on the team, and nobody gives out
// 'admin' or 'lead' here, or changes their own roles.
import { profileShown } from './profile.js';
import { json, err, clean, person } from './util.js';
import { dashboard, dayOf } from './stats.js';
import { isTest } from './cleanup.js';
import { SHARED, leftTeam } from './workspace.js';

export const TEAM_ROLES = ['reviewer', 'rights', 'legal', 'publisher', 'recruiter', 'finance', 'member'];   // finance: card payments, refunds, Koin corrections (finance.js)
const DAY = 864e5, PER = 30;
const LIVE_NOW = 'p.status = \'published\' AND p.publish_at <= ';

export async function team({ env, req, p, M, me, url, ctx, h, staff }) {
  const { one, all, run, audit, body } = h, now = Date.now(), since = dayOf(now - 27 * DAY);
  let m;
  if (p === '/staff/overview' && M === 'GET') {
    const [subs, pubs, rights, drafts, creators, works, recent, reports, store] = await Promise.all([
      all(env, 'SELECT status, COUNT(*) AS n, MIN(updated) AS oldest FROM submissions GROUP BY status'),
      all(env, `SELECT CASE WHEN status = 'published' AND publish_at > ? THEN 'scheduled' ELSE status END AS status, COUNT(*) AS n FROM publications GROUP BY 1`, now),
      one(env, 'SELECT SUM(status = \'claimed\') AS claimed, SUM(status = \'disputed\') AS disputed FROM rights_records'),
      one(env, 'SELECT COUNT(*) AS n FROM contracts WHERE status != \'archived\''),
      one(env, 'SELECT COUNT(*) AS n, SUM(created > ?) AS fresh FROM creator_profiles', now - 28 * DAY),
      one(env, 'SELECT COUNT(*) AS n FROM series'),
      all(env, `SELECT e.to_status AS status, e.at, s.title, s.id AS series, COALESCE(u.nick, u.name, u.login) AS by FROM submission_events e JOIN submissions b ON b.id = e.submission_id JOIN series s ON s.id = b.series_id LEFT JOIN users u ON u.id = e.actor WHERE ${SHARED} ORDER BY e.at DESC LIMIT 12`),
      one(env, 'SELECT COUNT(*) AS n, MIN(at) AS oldest FROM work_reports WHERE status = \'open\''),
      one(env, 'SELECT bytes FROM storage WHERE owner = 0')
    ]);
    return json({ submissions: subs, publications: pubs, rights: { claimed: rights.claimed || 0, disputed: rights.disputed || 0 }, drafts: drafts.n, creators: { n: creators.n, fresh: creators.fresh || 0 }, works: works.n, recent, reports, store: { used: store?.bytes || 0, max: (Number(env.STORE_MB) || 2000) * 1e6 } }, 200, { 'Cache-Control': 'private, no-store' });
  }
  if (p === '/staff/dashboard' && M === 'GET') return dashboard({ env, url, h, owner: null });   // the whole catalogue
  if (p === '/staff/creators' && M === 'GET') {
    const q = clean(url.searchParams.get('q') || '', 60).trim(), like = '%' + q.replace(/[%_\\]/g, '\\$&') + '%', page = Math.max(1, Math.min(200, Math.floor(Number(url.searchParams.get('page')) || 1)));
    const by = { views: 'views DESC, c.updated DESC', new: 'c.created DESC', active: 'active DESC' }[url.searchParams.get('sort')] || 'active DESC';
    const rows = await all(env, `SELECT c.user_id AS id, c.pen_name, c.status, c.created, u.login, c.asked, (SELECT COUNT(*) FROM fans f WHERE f.kind = 'sub' AND f.target = c.pub_id) AS subs,
        (SELECT COUNT(*) FROM series s WHERE s.owner = c.user_id) AS works,
        (SELECT COUNT(*) FROM series s JOIN publications p ON p.series_id = s.id WHERE s.owner = c.user_id AND ${LIVE_NOW}?1) AS live,
        (SELECT COUNT(*) FROM series s JOIN submissions b ON b.series_id = s.id WHERE s.owner = c.user_id AND b.status IN ('submitted', 'in_review', 'changes')) AS open,
        (SELECT COALESCE(SUM(d.views), 0) FROM series s JOIN stats_daily d ON d.series_id = s.id WHERE s.owner = c.user_id AND d.day >= ?2) AS views,
        MAX(c.updated, COALESCE((SELECT MAX(s.updated) FROM series s WHERE s.owner = c.user_id), 0)) AS active
      FROM creator_profiles c JOIN users u ON u.id = c.user_id WHERE ?3 = '' OR c.pen_name LIKE ?4 ESCAPE '\\' OR u.login LIKE ?4 ESCAPE '\\' ORDER BY ${by}, c.user_id LIMIT ${PER + 1} OFFSET ?5`, now, since, q, like, (page - 1) * PER);
    return json({ creators: rows.slice(0, PER).map(c => ({ ...c, test: isTest(c) })), hasMore: rows.length > PER }, 200, { 'Cache-Control': 'private, no-store' });
  }
  if ((m = p.match(/^\/staff\/creators\/(\d{1,12})(\/dashboard)?$/)) && M === 'GET') {
    const id = Number(m[1]), c = await one(env, 'SELECT u.login, u.name, u.nick, u.avatar AS face, u.profile, c.* FROM creator_profiles c JOIN users u ON u.id = c.user_id WHERE c.user_id = ?', id);
    if (!c) return err(404, 'Not found');
    if (m[2]) return dashboard({ env, url, h, owner: id, team: id !== me.id });
    if (id !== me.id) ctx.waitUntil(audit(env, me.id, 'studio.team.creator', id));
    const [works, subs] = await Promise.all([
      all(env, `SELECT s.id, s.title, COALESCE(NULLIF(s.layout, ''), s.format) AS format, s.updated, (SELECT COUNT(*) FROM chapters x WHERE x.series_id = s.id) AS chapters, (SELECT COUNT(*) FROM studio_files f WHERE f.series_id = s.id AND f.role = 'page' AND f.pos >= 0) AS pages,
          (SELECT f.id FROM studio_files f WHERE f.series_id = s.id AND f.role = 'cover' AND f.pos >= 0) AS cover, (s.synopsis != '') AS synopsis, s.rating,
          (SELECT COUNT(DISTINCT r.right_kind) FROM rights_records r WHERE r.series_id = s.id AND r.status = 'documented') AS documented,
          (SELECT b.status FROM submissions b WHERE b.series_id = s.id ORDER BY b.created DESC LIMIT 1) AS submission, (SELECT CASE WHEN p.status = 'published' AND p.publish_at > ? THEN 'scheduled' ELSE p.status END FROM publications p WHERE p.series_id = s.id) AS publication
        , ${SHARED} AS shared FROM series s WHERE s.owner = ? ORDER BY s.updated DESC`, now, id),
      all(env, 'SELECT b.id, b.series_id, s.title, b.status, b.track, b.created, b.updated FROM submissions b JOIN series s ON s.id = b.series_id WHERE s.owner = ? AND ' + SHARED + ' ORDER BY b.created DESC LIMIT 40', id)
    ]);
    const shown = works.map(({ shared, ...w }) => shared || id === me.id ? w : { private: true, chapters: w.chapters, pages: w.pages, cover: !!w.cover, synopsis: w.synopsis, rating: !!w.rating, documented: w.documented, updated: w.updated });
    let formats = []; try { formats = JSON.parse(c.formats || '[]'); } catch { formats = String(c.formats).split(' ').filter(Boolean); }
    let links = []; try { links = JSON.parse(c.links || '[]'); } catch {}
    return json({ creator: { ...person({ ...c, id, avatar: c.face }), pen_name: c.pen_name, bio: c.bio, links, languages: c.languages, formats, status: c.status, created: c.created, updated: c.updated, picture: c.avatar || null, banner: c.banner || null, shown: profileShown(c), pub: JSON.parse(c.pub || 'null') }, works: shown, submissions: subs }, 200, { 'Cache-Control': 'private, no-store' });
  }
  // ---- who's on the team ----
  if (p === '/staff/team' && M === 'GET') {
    const rows = await all(env, 'SELECT * FROM users WHERE roles IS NOT NULL AND TRIM(roles) != \'\' ORDER BY login LIMIT 200');
    return json({ members: rows.map(u => ({ ...person(u), roles: u.roles.split(' ').filter(Boolean), me: u.id === me.id, test: isTest(u) })), roles: TEAM_ROLES, canChange: staff.lead });
  }
  if (p === '/staff/team' && M === 'POST') {
    if (!staff.lead) return err(403, 'Only a team lead can change the team.');
    const b = await body(req), want = [...new Set(Array.isArray(b.roles) ? b.roles : [])];
    if (want.some(r => !TEAM_ROLES.includes(r))) return err(400, 'That role can\'t be given here.');
    const u = await one(env, 'SELECT * FROM users WHERE login = ? COLLATE NOCASE', clean(b.login, 40).trim().replace(/^@/, ''));
    if (!u) return err(404, 'Nobody with that username has signed in to Koru.');
    if (u.id === me.id) return err(403, 'You can\'t change your own roles.');
    const had = (u.roles || '').split(' ').filter(Boolean);
    if (had.includes('admin') || had.includes('lead')) return err(403, 'A lead\'s or admin\'s roles can\'t be changed here.');
    await run(env, 'UPDATE users SET roles = ? WHERE id = ?', want.join(' '), u.id);
    if (!want.length) await leftTeam(env, u.id).run();
    if (want.length) await run(env, 'UPDATE team_ids SET roles = ? WHERE user_id = ? AND revoked_at IS NULL', want.join(' '), u.id);
    else { await run(env, 'UPDATE team_ids SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', now, u.id); await run(env, 'DELETE FROM sessions WHERE user_id = ? AND via = \'team\'', u.id); }   // off the team: their Team ID stops too
    ctx.waitUntil(audit(env, me.id, 'studio.team.roles', u.id, { from: had, to: want }));
    return json({ ok: true, roles: want });
  }
  return null;
}
