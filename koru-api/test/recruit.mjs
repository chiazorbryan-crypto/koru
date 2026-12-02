// Tests for joining the Koru team, with made-up applications on a throwaway server on this computer.   node test/recruit.mjs
import { TERMS } from '../src/recruit.js';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = 8811, API = `http://127.0.0.1:${PORT}`, KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 500)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(t, p, body, headers = {}) { const r = await fetch(API + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({})); return Object.assign(j, { http: r.status }); }
let n = 0; const signIn = async roles => { const r = await api(null, '/v1/test/login', { login: 'tester' + (820000 + ++n), ...(roles ? { roles } : {}) }, { 'X-Test-Key': KEY }); r.login = 'tester' + (820000 + n); return r; };
const S = (u, p, b) => api(u.token, '/v1/studio' + p, b), R = (p, b) => api(null, '/v1/recruit' + p, b);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-recruit-'));
const sql = s => { const dir = path.join(tmp, 'v3/d1/miniflare-D1DatabaseObject'), f = fs.readdirSync(dir).filter(x => x.endsWith('.sqlite') && !x.startsWith('metadata')).map(x => path.join(dir, x)), db = f.map(x => new DatabaseSync(x)).find(d => d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'applications'").get()); try { return /^(SELECT)/.test(s) ? db.prepare(s).all() : db.exec(s); } finally { db.close(); } };
let server = null;
async function start(open) {
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', String(PORT), '--inspector-port', '9251', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', ...(open ? ['--var', 'RECRUIT:1', '--var', 'RECRUIT_PER_DAY:40'] : ['--var', 'RECRUIT:0']), '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) return; await sleep(500); } throw new Error('the server did not start');
}
const stop = async () => { spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); for (let i = 0; i < 40; i++) { if (!(await fetch(API + '/health').then(() => true, () => false))) return; await sleep(250); } };
const form = (x = {}) => ({ name: 'Made Up', display: 'Ada', email: `made.up.${++n}@example.com`, country: 'Nowhere', position: 'reviewer', experience: 'None yet', skills: 'Reading', why: 'I like comics', hours: 6, schedule: 'Evenings', samples: '', koruId: '', github: '', adult: true, unpaid: true, privacy: true, terms: TERMS, ...x });

async function tests() {
  await start(false);
  { const x = [await R(''), await R('/apply', form()), sql('SELECT COUNT(*) AS n FROM applications')[0].n]; ok('closed by default: the form says so and takes nothing', x[0].open === false && x[1].http === 403 && x[2] === 0, x); }
  await stop(); await start(true);
  const lead = await signIn(['lead']), rec = await signIn(['recruiter']), rev = await signIn(['reviewer']), any = await signIn();
  const info = await R(''); ok('open: eight positions', info.open && Object.keys(info.positions).length === 8, info);

  // the form
  for (const [what, x] of [['no name', { name: '' }], ['a bad email', { email: 'nope' }], ['no position', { position: 'boss' }], ['a position from Object', { position: 'constructor' }], ['under 18', { adult: false }], ['not told it\'s unpaid', { unpaid: false }], ['no privacy', { privacy: 'yes' }], ['0 hours', { hours: 0 }], ['a bad Koru ID', { koruId: 'KR-1' }], ['not text', { why: { a: 1 } }]]) { const r = await R('/apply', form(x)); ok('refused: ' + what, r.http === 400, r); }
  ok('refused: old terms', (await R('/apply', form({ terms: 'old' }))).http === 409);
  ok('refused: a GitHub token in a box', (await R('/apply', form({ samples: 'ghp_' + 'a'.repeat(36) }))).http === 400);
  ok('refused: too long', (await R('/apply', form({ why: 'x'.repeat(30000) }))).http === 413);
  const f = form({ email: 'Ada@Example.com', koruId: 'kr-abcd-2345', password: 'nope', roles: ['lead'] }), a = await R('/apply', f); ok('an application is taken, with a private code', a.http === 200 && /^[a-z2-9]{12}$/.test(a.id) && /^(\w{4}-){3}\w{4}$/.test(a.code), a);
  ok('the code isn\'t kept, and nothing extra is', (() => { const t = JSON.stringify(sql('SELECT * FROM applications')); return !t.includes(a.code) && !t.includes(a.code.replace(/-/g, '')) && !/password|"roles/.test(t); })());
  ok('one open application per address', (await R('/apply', form({ email: 'ada@example.com' }))).http === 409);
  const two = await Promise.all([R('/apply', form({ email: 'same@example.com' })), R('/apply', form({ email: 'SAME@example.com' }))]); ok('also if it\'s sent twice at once', two.filter(x => x.http === 200).length === 1, two);
  const b2 = two.find(x => x.http === 200);
  // who sees it
  ok('signed out: nothing', (await api(null, '/v1/studio/staff/recruit/applications')).http === 401);
  for (const [w, u] of [['an ordinary person', any], ['a reviewer', rev]]) ok(w + ' sees no applications', (await S(u, '/staff/recruit')).http === 403 && (await S(u, '/staff/recruit/applications?status=all')).http === 403 && (await S(u, '/staff/recruit/applications/' + a.id)).http === 403 && (await S(u, `/staff/recruit/applications/${a.id}/status`, { status: 'accepted' })).http === 403);
  const list = await S(rec, '/staff/recruit/applications?status=submitted'); ok('a recruiter sees it in the list, without email or full name', list.applications?.length === 2 && !/example\.com|Made Up/i.test(JSON.stringify(list)), list);
  const full = await S(rec, '/staff/recruit/applications/' + a.id); ok('and opens it, but never the code', full.application.data.email === 'Ada@Example.com' && !('code' in full.application) && !('email_hash' in full.application), full);
  ok('opening it is recorded', sql(`SELECT COUNT(*) AS n FROM audit_log WHERE action = 'recruit.open' AND target = '${a.id}'`)[0].n === 1);
  const P = (u, what, body) => S(u, `/staff/recruit/applications/${a.id}/${what}`, body);
  // looking at it
  ok('can\'t jump from submitted to accepted', (await P(rec, 'status', { status: 'accepted', position: 'reviewer', reason: 'good' })).http === 409);
  ok('under review', (await P(rec, 'status', { status: 'under_review' })).status === 'under_review');
  ok('a private note', (await P(rec, 'note', { text: 'SECRET NOTE' })).ok); ok('a question', (await P(rec, 'question', { text: 'Which comics do you read?' })).ok);
  ok('a task moves it to assessment requested', (await P(rec, 'assessment', { text: 'Review one chapter' })).status === 'assessment');
  ok('scores need every line, 1 to 5', (await P(rec, 'score', { scores: { reliability: 5 } })).http === 400 && (await P(rec, 'score', { scores: Object.fromEntries(Object.keys((await S(rec, '/staff/recruit')).rubric).map(k => [k, 6])) })).http === 400);
  const best = Object.fromEntries(Object.keys((await S(rec, '/staff/recruit')).rubric).map(k => [k, 5])); await P(rec, 'score', { scores: best, comment: 'SECRET SCORE' }); await P(lead, 'score', { scores: best });
  ok('full marks from two people decide nothing', sql(`SELECT status FROM applications WHERE id = '${a.id}'`)[0].status === 'assessment' && (await S(lead, '/staff/recruit/applications/' + a.id)).sheets.length === 2);
  // the applicant
  const mine = await R('/status', { id: a.id, code: a.code.toLowerCase() }); ok('the applicant sees the status, question and task', mine.status === 'assessment' && mine.events.some(e => e.text === 'Which comics do you read?') && mine.events.some(e => e.kind === 'assessment'), mine);
  ok('never the notes, scores or who wrote them', !/SECRET|tester|actor|"by"/.test(JSON.stringify(mine)), mine);
  ok('a wrong code is refused, and somebody else\'s', (await R('/status', { id: a.id, code: 'AAAA-BBBB-CCCC-DDDD' })).http === 404 && (await R('/status', { id: a.id, code: b2.code })).http === 404);
  ok('they can answer', (await R('/answer', { id: a.id, code: a.code, text: 'Many' })).events.some(e => e.kind === 'answer' && e.text === 'Many')); ok('not if nothing was asked', (await R('/answer', { id: b2.id, code: b2.code, text: 'hello' })).http === 409);
  ok('interview requested', (await P(rec, 'status', { status: 'interview' })).status === 'interview');
  ok('a decision needs a reason and a position', (await P(rec, 'status', { status: 'rejected' })).http === 400 && (await P(rec, 'status', { status: 'accepted', reason: 'good' })).http === 400);
  ok('no invitation before it\'s accepted', (await P(lead, 'invite', {})).http === 409);
  ok('accepted, for a position, with a date', (await P(rec, 'status', { status: 'accepted', reason: 'solid', position: 'moderation', acceptedAt: Date.now() })).status === 'accepted' && sql(`SELECT given, accepted_at FROM applications WHERE id = '${a.id}'`)[0].given === 'moderation');
  ok('accepted alone gives nobody anything', sql('SELECT COUNT(*) AS n FROM team_members')[0].n === 0);
  // the invitation
  ok('only a lead gives access', (await P(rec, 'invite', {})).http === 403 && (await S(rec, '/staff/recruit/members', { name: 'X Y', position: 'social' })).http === 403 && (await S(rec, '/staff/recruit/members')).http === 200);
  ok('no sensitive roles on trial', (await P(lead, 'invite', { roles: ['publisher'] })).http === 400 && (await P(lead, 'invite', { roles: ['lead'] })).http === 400 && (await P(lead, 'invite', { roles: ['admin'] })).http === 400);
  const i1 = await P(lead, 'invite', {}), inv = await P(lead, 'invite', { roles: ['reviewer'], trial: 30 }); ok('a Team ID, shown once', /^TEAM(-\w{4}){4}$/.test(inv.id), inv);
  ok('a newer one replaces the older', (await api(null, '/v1/auth/team', { id: i1.id })).http === 400);
  ok('the ID itself isn\'t kept', !JSON.stringify([sql('SELECT * FROM team_ids'), sql('SELECT * FROM team_presets'), sql('SELECT * FROM application_events'), sql('SELECT * FROM audit_log')]).includes(inv.id.slice(5)));
  ok('it waits in the list with what\'s filled in', (await S(lead, '/staff/recruit/invites')).invites.some(x => x.name === 'Ada' && x.position === 'Moderation Assistant'));
  const j = await Promise.all([api(null, '/v1/auth/team', { id: inv.id }), api(null, '/v1/auth/team', { id: inv.id })]), ada = { token: j[0].token, id: j[0].user?.id }; ok('it signs in, on two devices at once, to one account', j.every(x => x.token) && j[0].user.id === j[1].user.id, j);
  const am = await S(ada, '/me'); ok('with the profile name already there', am.user.name === 'Ada' && am.user.named === true, am.user); ok('and only the roles given', am.staff.member && am.staff.reviewer && !am.staff.publisher && !am.staff.lead && !am.staff.recruiter, am.staff);
  const mi = await S(ada, '/team/mine'); ok('on trial, recorded apart from being a member', mi.member?.state === 'probation' && mi.member.position === 'Moderation Assistant' && mi.member.trialUntil > Date.now() + 29 * 864e5 && mi.member.supervisor, mi);
  ok('a welcome notification', (await api(ada.token, '/v1/notifications')).items?.some(x => x.data?.welcome === 'Moderation Assistant'));
  ok('the application knows who joined', sql(`SELECT user_id FROM applications WHERE id = '${a.id}'`)[0].user_id === ada.id); ok('and can\'t be rejected or withdrawn any more', (await P(lead, 'status', { status: 'rejected', reason: 'oops' })).http === 409 && (await R('/withdraw', { id: a.id, code: a.code })).http === 409);
  ok('they can\'t open applications', (await S(ada, '/staff/recruit/applications/' + a.id)).http === 403);
  // trial and membership
  const M = (u, b) => S(u, '/staff/recruit/members/' + ada.id, b);
  ok('only a lead manages members', (await M(rec, { do: 'remove' })).http === 403 && (await M(ada, { do: 'confirm' })).http === 403);
  ok('not confirmed before the list is done', (await M(lead, { do: 'confirm' })).http === 409);
  for (const x of ['guidelines', 'role', 'confidential']) await S(ada, '/team/mine', { item: x }); ok('their supervisor\'s items aren\'t theirs to tick', (await S(ada, '/team/mine', { item: 'supervisor' })).http === 400);
  ok('no publisher on trial', (await M(lead, { do: 'roles', roles: ['publisher'] })).http === 400); ok('the trial can be longer', (await M(lead, { do: 'extend', days: 10 })).ok);
  for (const x of ['supervisor', 'task']) await M(lead, { do: 'check', item: x }); ok('confirmed', (await M(lead, { do: 'confirm' })).ok && (await S(ada, '/team/mine')).member.state === 'active');
  ok('now more can be added', (await M(lead, { do: 'roles', roles: ['reviewer', 'publisher'] })).ok && (await S(ada, '/me')).staff.publisher); ok('never lead or admin', (await M(lead, { do: 'roles', roles: ['lead'] })).http === 400);
  ok('position and supervisor can change', (await M(lead, { do: 'position', position: 'community', supervisor: rec.login })).ok); ok('a supervisor has to be on the team', (await M(lead, { do: 'position', position: 'community', supervisor: any.login })).http === 400);
  ok('suspended: signed out at once, no access', (await M(lead, { do: 'suspend', reason: 'x' })).ok && (await S(ada, '/me')).http === 401); const again = await api(null, '/v1/auth/team', { id: inv.id }); ok('signing in again gives no access', again.token ? !(await S(again, '/me')).staff.reviewer && (await S(again, '/staff/overview')).http === 403 : again.http === 400, again);
  ok('restored with the same roles', (await M(lead, { do: 'restore' })).ok && (await S(again, '/me')).staff.publisher === true);
  ok('removed: signed out, the Team ID stops', (await M(lead, { do: 'remove', reason: 'x' })).ok && (await S(again, '/me')).http === 401 && (await api(null, '/v1/auth/team', { id: inv.id })).http === 400); ok('and stays listed as removed', (await S(lead, '/staff/recruit/members')).members.some(x => x.id === ada.id && x.state === 'removed' && !x.roles.length));
  ok('a lead can\'t change themself', (await S(lead, '/staff/recruit/members/' + lead.user.id, { do: 'remove' })).http === 404);
  // the owner types a profile
  for (const [w, b] of [['no name', { name: '', position: 'social' }], ['no position', { name: 'Bo Li', position: '' }], ['a lead', { name: 'Bo Li', position: 'social', roles: ['lead'] }], ['a 2-day trial', { name: 'Bo Li', position: 'social', trial: 2 }], ['a supervisor who isn\'t on the team', { name: 'Bo Li', position: 'social', supervisor: any.login }]]) ok('refused: ' + w, (await S(lead, '/staff/recruit/members', b)).http === 400);
  const bo = await S(lead, '/staff/recruit/members', { name: 'Bo', position: 'social', bio: 'Posts things', pronouns: 'they/them', roles: [] }); ok('a Team ID with a profile in it', /^TEAM/.test(bo.id), bo);
  const bs = await api(null, '/v1/auth/team', { id: bo.id }), bm = await S(bs, '/me'); ok('they sign in as that profile', bm.user?.name === 'Bo' && bm.card.bio === 'Posts things' && bm.staff.member && !bm.staff.reviewer, bm); ok('a plain team member can\'t see the team\'s numbers or works', (await S(bs, '/staff/overview')).http === 403 && (await S(bs, '/staff/creators')).http === 403);
  // plain members and recruiters: only their own pages, nothing of the team's
  const maker = await signIn(); await S(maker, '/profile', { pen_name: 'Maker', adult: true, formats: ['manga'] }); const work = (await S(maker, '/series', { title: 'Mine', format: 'manga', synopsis: 'x', genres: 'x', rating: 'everyone' })).series;
  sql(`INSERT INTO submissions (id, series_id, track, status, created_by, created, updated) VALUES ('sub222222222', '${work?.id}', 'independent', 'submitted', ${maker.user.id}, 1, 1)`); ok('(a reviewer does see that submitted work)', (await S(rev, '/series/' + work.id)).http === 200, work);
  for (const [w, u] of [['a plain member', bs], ['a recruiter', rec]]) {
    const got = {}; for (const p of ['/staff/overview', '/staff/dashboard', '/staff/creators', '/staff/creators/' + maker.user.id, '/staff/team', '/staff/team/ids', '/staff/submissions?status=submitted', '/staff/publications', '/staff/rights', '/staff/reports', '/staff/active', '/series/' + work.id]) got[p] = (await S(u, p)).http;
    ok(w + ' sees no works, creators, reports, numbers or members', Object.values(got).every(x => x === 403 || x === 404), got);
    ok(w + ' changes nothing there either', (await S(u, '/staff/team', { login: any.login, roles: ['reviewer'] })).http === 403 && (await S(u, '/staff/team/ids', { roles: ['member'] })).http === 403 && [403, 404].includes((await S(u, '/staff/submissions/sub222222222', { status: 'in_review' })).http));
    ok(w + ' has the Team Workspace', (await S(u, '/me')).workspaces.team === true);
  }
  ok('a plain member sees their own start page, not applications', (await S(bs, '/team/mine')).member.state === 'probation' && (await S(bs, '/staff/recruit')).http === 403);
  const own = await signIn(); await api(own.token, '/v1/me/name', { name: 'Already Me' }); const t3 = await S(lead, '/staff/recruit/members', { name: 'Other Name', position: 'support', trial: 0, roles: ['rights'] }); ok('someone signed in already can join with it, keeping their name', (await S(own, '/team/join', { id: t3.id })).ok && (await S(own, '/me')).user.name === 'Already Me' && (await S(own, '/team/mine')).member.state === 'active');
  ok('a used one doesn\'t work for anyone else', (await S(any, '/team/join', { id: t3.id })).http === 400);
  ok('they can leave by themselves', (await S(own, '/team/mine', { leave: true })).ok && !(await S(own, '/me')).staff.rights);
  // withdrawing, and what's kept
  const c = await R('/apply', form()); for (const [s, x] of [['under_review', {}], ['accepted', { reason: 'ok!', position: 'social' }]]) await S(rec, `/staff/recruit/applications/${c.id}/status`, { status: s, ...x });
  const ci = await S(lead, `/staff/recruit/applications/${c.id}/invite`, {}); ok('withdrawing stops an unused Team ID', (await R('/withdraw', { id: c.id, code: c.code })).status === 'withdrawn' && (await api(null, '/v1/auth/team', { id: ci.id })).http === 400);
  ok('a withdrawn one can\'t be reopened', (await S(rec, `/staff/recruit/applications/${c.id}/status`, { status: 'under_review' })).http === 409);
  await S(rec, `/staff/recruit/applications/${b2.id}/status`, { status: 'rejected', reason: 'not now' }); ok('rejected: the applicant sees that, not why', !/not now/.test(JSON.stringify(await R('/status', { id: b2.id, code: b2.code })))); sql(`UPDATE applications SET updated = ${Date.now() - 181 * 864e5} WHERE id = '${b2.id}'`);
  await S(rec, '/staff/recruit'); await sleep(800); const gone = sql(`SELECT data, cleared FROM applications WHERE id = '${b2.id}'`)[0]; ok('180 days after a no, what they wrote is gone', gone.data === '{}' && gone.cleared > 0 && sql(`SELECT COUNT(*) AS n FROM application_events WHERE application = '${b2.id}'`)[0].n === 0, gone);
  const au = await S(lead, '/staff/recruit/audit'); ok('everything is in the audit log, for leads', ['invite', 'joined', 'confirm', 'suspend', 'restore', 'remove', 'roles', 'status'].every(x => au.audit.some(y => y.action === 'recruit.' + x)) && (await S(rec, '/staff/recruit/audit')).http === 403);
}
try {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
  await tests();
} catch (e) { ok('the tests ran', false, e.stack); }
if (server) await stop();
console.log(`${results.filter(Boolean).length} of ${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
