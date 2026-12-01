// Tests for Studio's two workspaces: who lands where, the preference, that it never gives or takes a permission, and that an unsubmitted
// draft is its creator's alone.
//   node test/workspace.mjs        local only: it starts its own throwaway database and servers
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 400)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-workspace-')), kids = [], stop = () => { for (const k of kids) spawnSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { windowsHide: true }); };
const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); ok('migrations apply', mg.status === 0, mg.stdout + mg.stderr);
let API = '';
async function serve(port, insp, vars) { const v = Object.entries(vars).flatMap(([k, x]) => ['--var', `${k}:${x}`]), k = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', String(port), '--inspector-port', String(insp), '--ip', '127.0.0.1', ...v, '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' }); kids.push(k); API = `http://127.0.0.1:${port}`; for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); } return k; }
const kill = async k => { spawnSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { windowsHide: true }); await sleep(1500); };
async function api(t, p, { method = 'GET', body, raw, type, headers = {} } = {}) { const r = await fetch(API + p, { method, headers: { 'Content-Type': type || 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; }
let n = 0; const signIn = roles => api(null, '/v1/test/login', { method: 'POST', body: { login: 'tester' + (410000 + ++n), ...(roles ? { roles } : {}) }, headers: { 'X-Test-Key': KEY } });
const S = '/v1/studio', post = (u, p, body = {}) => api(u.token, S + p, { method: 'POST', body }), get = (u, p) => api(u.token, S + p);
const crcT = Array.from({ length: 256 }, (_, k) => { for (let j = 0; j < 8; j++) k = k & 1 ? 0xedb88320 ^ (k >>> 1) : k >>> 1; return k >>> 0; }), crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }, chunk = (t, d) => { const h = Buffer.alloc(8); h.writeUInt32BE(d.length, 0); h.write(t, 4); const e = Buffer.alloc(4); e.writeUInt32BE(crc(Buffer.concat([Buffer.from(t), d])), 0); return Buffer.concat([h, d, e]); };
const png = () => { const ih = Buffer.alloc(13); ih.writeUInt32BE(8, 0); ih.writeUInt32BE(8, 4); ih[8] = 8; ih[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(Buffer.alloc(200))), chunk('IEND', Buffer.alloc(0))]); };
try {
  const k = await serve(8821, 9271, { ENVIRONMENT: 'dev', TEST_LOGIN_KEY: KEY, TICKET_SECRET: 'local-ticket-secret-0123456789abcdef', ADMIN_LOGINS: 'tester410777' });
  const again = u => api(null, '/v1/test/login', { method: 'POST', body: { login: u.user.login }, headers: { 'X-Test-Key': KEY } });   // signing in again, roles untouched
  const me = async u => await get(u, '/me'), ws = async u => (await me(u)).workspaces, W1 = w => [w.team, w.creator, w.start].join();
  const a = await signIn(), b = await signIn(), rev = await signIn(['reviewer']), rig = await signIn(['rights']), leg = await signIn(['legal']), pbl = await signIn(['publisher']), lead = await signIn(['lead']);
  const admin = await api(null, '/v1/test/login', { method: 'POST', body: { login: 'tester410777' }, headers: { 'X-Test-Key': KEY } });
  const team = { rev, rig, leg, pbl, lead }, names = Object.keys(team);

  // ---------- A: an ordinary creator ----------
  ok('A creator: the Creator Workspace, no Team Workspace', W1(await ws(a)) === 'false,true,creator', await ws(a));
  ok('A creator can\'t use the team\'s preference', (await post(a, '/workspace', { creator: true })).status === 403 && (await post(a, '/workspace', { last: 'team' })).status === 403 && (await post(a, '/workspace', { creator: false })).status === 403);
  ok('and still has the Creator Workspace', W1(await ws(a)) === 'false,true,creator');
  ok('signed out, nothing', (await api(null, S + '/workspace', { method: 'POST', body: { creator: true } })).status === 401 && (await api(null, S + '/me')).status === 401);
  ok('a Koru ID on its own opens nothing', (await post(a, '/team/join', { id: (await get(rev, '/account')).koruId })).status === 400 && (await ws(a)).team === false);

  // ---------- B: someone on the team ----------
  for (const x of names) ok(`B ${x}: starts in the Team Workspace, the Creator Workspace is off`, W1(await ws(team[x])) === 'true,false,team', await ws(team[x]));
  ok('B: can\'t be in the Creator Workspace while it\'s off', (await post(rev, '/workspace', { last: 'creator' })).status === 409);
  ok('nonsense is refused', (await post(rev, '/workspace', {})).status === 400 && (await post(rev, '/workspace', { creator: 'yes' })).status === 400 && (await post(rev, '/workspace', { last: 'owner' })).status === 400 && (await post(rev, '/workspace', { roles: ['lead'] })).status === 400);

  // ---------- what every role may do, before and after switching the Creator Workspace on ----------
  const ROUTES = [['GET', '/staff/overview'], ['GET', '/staff/creators'], ['GET', '/staff/team'], ['GET', '/staff/dashboard'], ['GET', '/staff/submissions'], ['GET', '/staff/publications'], ['GET', '/staff/rights'], ['GET', '/staff/reports'], ['GET', '/staff/team/ids'], ['POST', '/staff/team'], ['POST', '/staff/team/ids'], ['POST', '/staff/contracts'], ['POST', '/staff/submissions/aaaaaaaaaaaa'], ['POST', '/staff/publish/aaaaaaaaaaaa'], ['POST', '/staff/publications/aaaaaaaaaaaa/status'], ['POST', '/staff/rights/aaaaaaaaaaaa'], ['POST', '/staff/reports/1'], ['POST', '/staff/creators/1/profile'], ['POST', '/staff/works/aaaaaaaaaaaa/delete'], ['POST', '/staff/test/clear?dry']];
  const matrix = async u => (await Promise.all(ROUTES.filter(r => !r[1].includes('test/clear')).map(async ([M, p]) => `${p}:${(M === 'GET' ? await get(u, p) : await post(u, p, p.includes('/reports/') ? { status: 'done', note: 'x' } : {})).status === 403 ? 'no' : 'yes'}`))).join(' ');
  const WANT = { rev: 'overview creators team dashboard submissions reports submissions/ reports/ creators/1/profile', rig: 'overview creators team dashboard rights rights/', leg: 'overview creators team dashboard contracts', pbl: 'overview creators team dashboard publications reports publish/ publications/ reports/', lead: 'overview creators team dashboard reports team/ids reports/ creators/1/profile works/' };
  const before = {}; for (const x of names) before[x] = await matrix(team[x]);
  for (const x of names) { const got = before[x].split(' ').filter(s => s.endsWith(':yes')).map(s => s.split(':')[0].replace('/staff/', '').replace(/aaaaaaaaaaaa.*|1$/, '')).filter((s, i, l) => l.indexOf(s) === i), want = WANT[x].split(' '); ok(`${x} has its own role's pages and nothing more`, got.every(s => want.includes(s) || (x === 'lead' && s === 'team')) && want.every(s => got.includes(s)), [got, want]); }
  ok('a creator has none of them', !(await matrix(a)).includes(':yes'), await matrix(a));
  for (const x of names) { const s0 = JSON.stringify((await me(team[x])).staff), r = await post(team[x], '/workspace', { creator: true }); ok(`C ${x}: switching the Creator Workspace on`, r.status === 200 && W1(r.workspaces) === 'true,true,team', r); ok(`C ${x}: gives no permission`, JSON.stringify((await me(team[x])).staff) === s0 && await matrix(team[x]) === before[x]); }

  // ---------- C: on the team, and makes comics ----------
  const mk = async (u, pen, title) => { await post(u, '/profile', { pen_name: pen, adult: true }); const id = (await post(u, '/series', { title, format: 'manga', synopsis: 'x', rating: 'everyone' })).series.id, ch = (await post(u, `/series/${id}/chapters`, { number: 1 })).chapter.id, up = q => api(u.token, `${S}/series/${id}/files?${q}`, { method: 'POST', raw: png(), type: 'image/png' }), page = (await up('role=page&chapter=' + ch)).file.id, cover = (await up('role=cover')).file.id; return { id, ch, page, cover, title }; };
  const mine = await mk(rev, 'Rev Pen', 'Reviewer\'s own comic');
  ok('C: switching, and it\'s remembered', (await post(rev, '/workspace', { last: 'creator' })).workspaces.start === 'creator');
  const rev2 = await again(rev); ok('C: also after signing out and in again', (await api(rev.token, '/v1/auth/signout', { method: 'POST' })).ok && (await api(rev.token, S + '/me')).status === 401 && W1(await ws(rev2)) === 'true,true,creator', await ws(rev2));
  ok('C: back to the team', (await post(rev2, '/workspace', { last: 'team' })).workspaces.start === 'team' && (await ws(rev2)).start === 'team');
  await post(rev2, '/workspace', { last: 'creator' }); const off = await post(rev2, '/workspace', { creator: false }); ok('C: switched off, Studio opens in the Team Workspace', W1(off.workspaces) === 'true,false,team' && W1(await ws(await again(rev2))) === 'true,false,team', off);
  const kept = await get(rev2, '/series/' + mine.id), raw = await fetch(API + S + '/files/' + mine.page, { headers: { Authorization: 'Bearer ' + rev2.token } });
  ok('C: no project is lost, not a page', (await get(rev2, '/series')).series.length === 1 && kept.series.title === mine.title && kept.chapters.length === 1 && kept.files.length === 2 && raw.status === 200 && (await raw.arrayBuffer()).byteLength === png().length, kept);
  ok('C: the creator profile is kept', (await me(rev2)).profile?.pen_name === 'Rev Pen'); const on = await post(rev2, '/workspace', { creator: true }); ok('C: on again: everything is there, starting in the Team Workspace', W1(on.workspaces) === 'true,true,team' && (await get(rev2, '/series')).series[0].id === mine.id, on);
  ok('C: it\'s still their own work, so they can\'t review it', await (async () => { await post(rev2, `/series/${mine.id}/rights`, { right_kind: 'ownership', holder: 'me' }); const s = (await post(rev2, `/series/${mine.id}/submit`, { track: 'independent' })).submission; const r = (await post(rev2, '/staff/submissions/' + s.id, { status: 'in_review' })).status; await post(rev2, `/submissions/${s.id}/withdraw`); return r; })() === 403);
  ok('someone else\'s preference can\'t be changed', W1(await ws(rig)) === 'true,true,team' && (await post(rev2, '/workspace', { creator: false, user: rig.user.id, user_id: rig.user.id })).status === 200 && W1(await ws(rig)) === 'true,true,team');

  // ---------- D: the owner ----------
  ok('D owner: starts in the Team Workspace', W1(await ws(admin)) === 'true,false,team', await ws(admin)); const sa = (await me(admin)).staff; ok('D owner: the same access as before', Object.values(sa).every(Boolean) && (await get(admin, '/staff/team')).canChange === true, sa);
  ok('D owner: can have a Creator Workspace', W1((await post(admin, '/workspace', { creator: true })).workspaces) === 'true,true,team' && JSON.stringify((await me(admin)).staff) === JSON.stringify(sa));
  ok('a lead isn\'t given the other roles', (await me(lead)).staff.legal === false && (await me(lead)).staff.admin === false);

  // ---------- one account, two ways in ----------
  const t = await post(lead, '/staff/team/ids', { roles: ['reviewer'], note: 'Bo' }), bo = await signIn(); await mk(bo, 'Bo Pen', 'Bo\'s comic');
  ok('a Team ID joins the account they have', (await post(bo, '/team/join', { id: t.id })).ok); const viaTeam = await api(null, '/v1/auth/team', { method: 'POST', body: { id: t.id } });
  ok('both ways in are the same person, in the same workspace', viaTeam.user?.id === bo.user.id && W1(await ws(viaTeam)) === 'true,false,team' && W1(await ws(bo)) === 'true,false,team'); await post(viaTeam, '/workspace', { creator: true }); await post(viaTeam, '/workspace', { last: 'creator' });
  ok('what\'s chosen one way is there the other way, with their works', W1(await ws(bo)) === 'true,true,creator' && (await get(viaTeam, '/series')).series[0]?.title === 'Bo\'s comic' && (await get(bo, '/series')).series.length === 1);
  // ---------- leaving the team ----------
  ok('before: team pages', (await get(bo, '/staff/overview')).status === 200); const key = (await get(lead, '/staff/team/ids')).ids.find(x => x.note === 'Bo').key; await post(lead, `/staff/team/ids/${key}/revoke`);
  ok('taken off the team: the open sign-in loses it at once', (await get(bo, '/staff/overview')).status === 403 && !(await matrix(bo)).includes(':yes') && (await api(viaTeam.token, S + '/me')).status === 401);
  ok('and they\'re an ordinary creator with all their works', W1(await ws(bo)) === 'false,true,creator' && (await get(bo, '/series')).series.length === 1 && (await post(bo, '/workspace', { creator: true })).status === 403);
  ok('back on the team: the Team Workspace first', await (async () => { const t2 = await post(lead, '/staff/team/ids', { roles: ['reviewer'] }); await post(bo, '/team/join', { id: t2.id }); return W1(await ws(bo)); })() === 'true,true,team', await ws(bo));
  await post(bo, '/workspace', { last: 'creator' }); await post(lead, '/staff/team', { login: bo.user.login, roles: ['rights'] }); ok('a changed role counts at once, in an open sign-in', (await me(bo)).staff.reviewer === false && (await get(bo, '/staff/submissions')).status === 403 && (await get(bo, '/staff/rights')).status === 200);
  await post(lead, '/staff/team', { login: bo.user.login, roles: [] }); ok('"remove from the team" does the same', (await get(bo, '/staff/rights')).status === 403 && W1(await ws(bo)) === 'false,true,creator');

  // ---------- private drafts ----------
  const d = await mk(a, 'Ann', 'Secret draft'), see = async (u, w = d) => [(await get(u, '/series/' + w.id)).status, (await get(u, '/files/' + w.page)).status, (await get(u, '/files/' + w.cover)).status].join(); const all = { ...team, rev: rev2, admin };
  ok('its creator opens it', await see(a) === '200,200,200'); ok('another creator can\'t', await see(b) === '404,404,404');
  for (const x in all) ok(`an unsubmitted draft is closed to ${x}`, await see(all[x]) === '404,404,404', await see(all[x]));
  const cr = await get(rev2, '/staff/creators/' + a.user.id), cd = await get(rev2, `/staff/creators/${a.user.id}/dashboard`), ov = await get(rev2, '/staff/overview');
  ok('the team sees only how far it is', cr.works.length === 1 && cr.works[0].private === true && cr.works[0].pages === 1 && !JSON.stringify(cr).includes('Secret draft') && !JSON.stringify(cr).includes(d.id) && !JSON.stringify(cr).includes(d.cover), cr.works); ok('not in their dashboard or the overview', !JSON.stringify(cd).includes('Secret') && !JSON.stringify(ov).includes('Secret'));
  ok('a contract draft can\'t be put on it to get in', (await post(leg, '/staff/contracts', { kind: 'independent', title: 'x', series_id: d.id })).status === 400 && await see(leg) === '404,404,404');
  await post(a, `/series/${d.id}/rights`, { right_kind: 'ownership', holder: 'Ann' }); const rec = await get(rig, '/series/' + d.id);
  ok('rights on record: a rights checker sees the record, no page or cover', await see(rig) === '200,404,404' && rec.record === true && rec.rights.length === 1 && !rec.files.length && !rec.chapters.length && !rec.submissions.length && rec.publication === null && !JSON.stringify(rec).includes(d.page) && !JSON.stringify(rec).includes(d.cover), rec);
  for (const x of ['rev', 'leg', 'pbl', 'lead']) ok(`and still nothing for ${x}`, await see(all[x]) === '404,404,404'); ok('a rights checker can still check it', (await post(rig, '/staff/rights/' + rec.rights[0].id, { status: 'documented', evidence: 'ok' })).status === 200);
  ok('nobody on the team can change it', (await post(rig, '/series/' + d.id, { title: 'Mine', format: 'manga' })).status === 404 && (await post(lead, `/series/${d.id}/chapters`, { number: 2 })).status === 404);
  const s1 = (await post(a, `/series/${d.id}/submit`, { track: 'independent', pitch: 'secret pitch' })).submission; for (const x in all) ok(`submitted: ${x} opens it as before`, await see(all[x]) === '200,200,200' && (await get(all[x], '/submissions/' + s1.id)).status === 200, await see(all[x])); ok('but still not another creator', await see(b) === '404,404,404' && (await get(b, '/submissions/' + s1.id)).status === 404);
  const con = await post(leg, '/staff/contracts', { kind: 'licensing', title: 'About it', series_id: d.id, party_login: a.user.login }); ok('now a contract draft can be about it', con.status === 200, con);
  await post(a, `/submissions/${s1.id}/withdraw`); ok('withdrawn: private again', await see(rev2) === '404,404,404' && await see(pbl) === '404,404,404' && (await get(rev2, '/submissions/' + s1.id)).status === 404); ok('its title leaves the lists too', !JSON.stringify(await get(rev2, '/staff/submissions?status=withdrawn')).includes('Secret') && !JSON.stringify(await get(rev2, '/staff/overview')).includes('Secret') && !JSON.stringify(await get(rev2, '/staff/creators/' + a.user.id)).includes('Secret'));
  ok('the contracts role keeps the record for its draft, no pages', await see(leg) === '200,404,404'); await post(leg, `/staff/contracts/${con.id}/status`, { status: 'archived' }); ok('until it\'s archived', await see(leg) === '404,404,404');
  const s2 = (await post(a, `/series/${d.id}/submit`, { track: 'independent' })).submission; await post(rev2, '/staff/submissions/' + s2.id, { status: 'in_review' }); await post(rev2, '/staff/submissions/' + s2.id, { status: 'declined', note: 'no' }); ok('a rejected one stays open to the team, with its history', await see(rev2) === '200,200,200');

  // ---------- contracts and what's about you ----------
  await post(leg, '/workspace', { creator: true }); const c1 = await post(leg, '/staff/contracts', { kind: 'licensing', title: 'Between others', party_login: b.user.login }); await post(leg, `/staff/contracts/${c1.id}/status`, { status: 'shared' });
  ok('the contracts role sees every draft in the Team Workspace, none of them in their Creator Workspace', (await get(leg, '/contracts')).contracts.length >= 2 && (await get(leg, '/contracts?mine=1')).contracts.length === 0 && (await get(leg, '/contracts/' + c1.id)).status === 200 && (await get(leg, `/contracts/${c1.id}?mine=1`)).status === 404);
  ok('the other party sees theirs, nobody else does', (await get(b, '/contracts?mine=1')).contracts.length === 1 && (await get(b, '/contracts/' + c1.id)).status === 200 && (await get(a, '/contracts/' + c1.id)).status === 404 && (await get(rev2, '/contracts/' + c1.id)).status === 404 && (await get(lead, '/contracts/' + c1.id)).status === 404);

  // ---------- the team identity stays out of the creator page ----------
  const boss = await signIn(['lead', 'reviewer', 'rights', 'publisher']); const w = await mk(boss, 'Moon Pen', 'Public comic'); for (const r of ['ownership', 'publishing', 'distribution', 'hosting', 'display']) await post(boss, `/series/${w.id}/rights`, { right_kind: r, holder: 'Moon' }); for (const r of (await get(boss, '/series/' + w.id)).rights) await post(rig, '/staff/rights/' + r.id, { status: 'documented', evidence: 'ok' });
  const s3 = (await post(boss, `/series/${w.id}/submit`, { track: 'independent' })).submission; await post(rev, '/x'); const rv = await again(rev2); await post(rv, '/staff/submissions/' + s3.id, { status: 'in_review' }); await post(rv, '/staff/submissions/' + s3.id, { status: 'accepted' }); const pu = await post(pbl, '/staff/publish/' + w.id, {}); ok('a team member\'s own comic is published like anyone\'s', pu.status === 200, pu);
  await post(boss, '/profile/show', { on: true }); const bp = (await get(rv, '/staff/creators/' + boss.user.id)).creator; await post(rv, `/staff/creators/${boss.user.id}/profile`, { ok: true, updated: bp.updated });
  const pub = await api(null, '/v1/catalogue/' + w.id), page = await api(null, '/v1/catalogue/creators/' + pub.maker), kr = (await get(boss, '/account')).koruId, js = JSON.stringify([pub, page]);
  ok('as independent, never as Koru\'s or an Original', pub.label === 'Published independently through Koru' && pub.creator === 'Moon Pen', pub); ok('readers see the pen name and nothing about the team', page.name === 'Moon Pen' || js.includes('Moon Pen'), page); ok('no login, number, Koru ID or role', !js.includes(boss.user.login) && !js.includes(String(boss.user.id)) && !js.includes(kr) && !/reviewer|"lead"|publisher|roles|staff/i.test(js), js.slice(0, 500));
  const log = spawnSync(process.execPath, [W, 'd1', 'execute', 'koru', '--local', '--persist-to', tmp, '--json', '--command', 'SELECT action, COUNT(*) AS n FROM audit_log WHERE action LIKE \'studio.workspace.%\' GROUP BY action'], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }).stdout; ok('switching it on and off is in the audit log', /studio\.workspace\.on/.test(log) && /studio\.workspace\.off/.test(log), log);
  await kill(k);
} catch (e) { ok('finished without crashing', false, e.stack); }
stop(); await sleep(800); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
