// Tests for Koru IDs and Team IDs.   node test/ids.mjs   or   node test/ids.mjs --remote <test server>
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { normal } from '../src/ids.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = 8797;
const i = process.argv.indexOf('--remote'), REMOTE = i > 0 ? process.argv[i + 1] : null, API = (REMOTE || `http://127.0.0.1:${PORT}`).replace(/\/+$/, '');
const KEY = REMOTE ? fs.readFileSync(path.join(os.homedir(), '.koru-secrets', 'test-login.key'), 'utf8').trim() : 'local-test-login-key-0123456789abcdef0123';
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(t, p, body, headers = {}) { const r = await fetch(API + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; }
const run = 100000 + Date.now() % 700000; let n = 0;
const signIn = roles => api(null, '/v1/test/login', { login: 'tester' + (run + ++n), ...(roles ? { roles } : {}) }, { 'X-Test-Key': KEY });
const S = (u, p, b) => api(u.token, '/v1/studio' + p, b), join = (u, id) => S(u, '/team/join', { id });

async function tests() {
  const lead = await signIn(['lead']), rev = await signIn(['reviewer']), a = await signIn(), b = await signIn(), c = await signIn();
  const m1 = await api(lead.token, '/v1/me'), m2 = await api(lead.token, '/v1/me'), mb = await api(rev.token, '/v1/me');
  ok('everyone has a Koru ID, always the same, different for each person', (await (async () => { const x = (await api(a.token, '/v1/me')).koruId; return /^KR-/.test(x) && x === (await S(a, '/account')).koruId && x !== m1.koruId; })()) && /^KR-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/.test(m1.koruId) && m1.koruId === m2.koruId && m1.koruId !== mb.koruId, [m1.koruId, m2.koruId]);
  ok('Reader and Studio get the same one', (await S(lead, '/account')).koruId === m1.koruId && m1.team.join() === 'lead');
  const lg = await signIn(['legal']), many = await Promise.all(Array.from({ length: 8 }, () => api(lg.token, '/v1/me'))); ok('asked for eight times at once: still one', new Set(many.map(x => x.koruId)).size === 1, many.map(x => x.koruId));
  ok('a Koru ID gives nothing', (await join(a, mb.koruId)).status === 400);
  ok('only a lead makes Team IDs', (await S(a, '/staff/team/ids', { roles: ['reviewer'] })).status === 403 && (await S(rev, '/staff/team/ids', { roles: ['reviewer'] })).status === 403 && (await S(rev, '/staff/team/ids')).status === 403 && (await S(a, '/staff/team/ids')).status === 403);
  ok('lead, admin or nothing can\'t be put in one', (await S(lead, '/staff/team/ids', { roles: ['lead'] })).status === 400 && (await S(lead, '/staff/team/ids', { roles: ['reviewer', 'admin'] })).status === 400 && (await S(lead, '/staff/team/ids', { roles: [] })).status === 400);
  const t = await S(lead, '/staff/team/ids', { roles: ['reviewer', 'rights'], note: 'for Ada' });
  ok('a lead makes one', /^TEAM(-[2-9A-HJKMNP-TV-Z]{4}){4}$/.test(t.id) && t.expires > Date.now(), t);
  const list = (await S(lead, '/staff/team/ids')).ids, mine = list.find(x => x.tail === t.id.slice(-4) && x.note === 'for Ada');
  ok('the list never shows the whole ID', mine?.state === 'waiting' && !JSON.stringify(list).includes(t.id.slice(5, 19)), mine);
  ok('it must be typed by someone signed in', (await api(null, '/v1/studio/team/join', { id: t.id })).status === 401);
  ok('a wrong one is refused', (await join(a, 'TEAM-2222-3333-4444-5555')).status === 400 && (await join(a, '')).status === 400 && (await join(a, { x: 1 })).status === 400);
  const two = await Promise.all([join(a, t.id.toLowerCase().replace(/-/g, ' ')), join(b, t.id)]), won = two.filter(x => x.status === 200).length;
  ok('two people at once: exactly one gets it', won === 1, two);
  const [w, l] = two[0].status === 200 ? [a, b] : [b, a], roles = async u => (await api(u.token, '/v1/me')).team.sort().join();
  ok('the winner is on the team with those roles, the other isn\'t', await roles(w) === 'reviewer,rights' && await roles(l) === '', [await roles(w), await roles(l)]);
  ok('Studio agrees', (await S(w, '/me')).staff.reviewer === true && (await S(l, '/me')).staff.reviewer === false && (await S(l, '/staff/overview')).status === 403);
  ok('nobody else can use it afterwards; its owner can type it again', (await join(l, t.id)).status === 400 && (await join(w, t.id)).status === 200);
  const t2 = await S(lead, '/staff/team/ids', { roles: ['publisher'] }); ok('one account, one Team ID', (await join(w, t2.id)).status === 409);
  const l2 = (await S(lead, '/staff/team/ids')).ids; ok('the lead sees who has it, with their Koru ID', l2.some(x => x.key === mine.key && x.state === 'active' && /^KR-/.test(x.who?.koruId)));
  ok('someone else can\'t take it back', (await S(rev, `/staff/team/ids/${mine.key}/revoke`, {})).status === 403 && (await S(w, `/staff/team/ids/${mine.key}/revoke`, {})).status === 403);
  ok('taking it back ends their access at once', (await S(lead, `/staff/team/ids/${mine.key}/revoke`, {})).ok && await roles(w) === '' && (await S(w, '/staff/overview')).status === 403 && (await join(w, t.id)).status === 400);
  const k2 = (await S(lead, '/staff/team/ids')).ids.find(x => x.tail === t2.id.slice(-4) && x.state === 'waiting'); await S(lead, `/staff/team/ids/${k2.key}/revoke`, {}); ok('an unused one can be taken back too', (await join(c, t2.id)).status === 400);
  const t3 = await S(lead, '/staff/team/ids', { roles: ['legal'] }); ok('after that they can be given a new one', (await join(w, t3.id)).status === 200 && await roles(w) === 'legal');
  // ---- the Team ID as a sign-in ----
  const enter = (id, label = 'Koru Reader') => api(null, '/v1/auth/team', { id, label });
  ok('a Koru ID can\'t sign in; nor can nonsense', (await enter(m1.koruId)).status === 400 && (await enter('')).status === 400 && (await enter({})).status === 400);
  const t5 = await S(lead, '/staff/team/ids', { roles: ['reviewer', 'publisher'], note: 'Bo' }), four = await Promise.all([enter(t5.id), enter(t5.id), enter(t5.id), enter(t5.id)]);
  ok('a Team ID signs in with no GitHub, and four devices at once get one account', four.every(x => x.token) && new Set(four.map(x => x.user.id)).size === 1 && four[0].user.id >= 9e11 && four[0].named === false, four);
  const B1 = four[0], B2 = four[1], again = await enter(t5.id, 'Koru Studio');
  ok('later it opens the same account', again.user?.id === B1.user.id && again.koruId === (await api(B1.token, '/v1/me')).koruId);
  ok('with the team\'s tools', again.team.sort().join() === 'publisher,reviewer' && (await S(again, '/me')).staff.reviewer === true && (await S(again, '/staff/overview')).status === 200);
  const acc = await S(again, '/account'); ok('Settings knows it\'s a Team ID account', acc.github === false && acc.teamId === t5.id.slice(-4) && !JSON.stringify(acc).includes(t5.id.slice(5, 19)), acc);
  // reading history saved by the Reader is there in the same account
  const put = await fetch(API + '/v1/me/sync/reader-device-1', { method: 'PUT', headers: { Authorization: 'Bearer ' + B1.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 1, name: 'PC', data: { history: { x: 1 } }, removed: {} }) });
  ok('Reader history is saved to it', put.ok && (await api(again.token, '/v1/me/sync')).files.some(f => f.data?.history?.x === 1));
  ok('a name is picked once, for both', (await api(B1.token, '/v1/me/name', { name: 'Bo' })).user?.name === 'Bo' && (await enter(t5.id)).named === true);
  const cr = await api(a.token, '/v1/crews', { name: 'Crew' }); ok('friends can add them in Chat', (await api(a.token, `/v1/crews/${cr.id}/members`, { login: B1.user.login })).members?.some(x => x.id === B1.user.id));
  const tk = await api(B1.token, '/v1/ws-ticket', { device: 'device-abc' }); ok('Chat opens with a ticket', await new Promise(r => { const ws = new WebSocket(API.replace(/^http/, 'ws') + `/v1/crews/${cr.id}/ws`, ['koru.v1', 'ticket.' + tk.ticket]); ws.onopen = () => { r(true); ws.close(); }; ws.onerror = () => r(false); setTimeout(() => r(false), 8000); }));
  const rot = await api(B2.token, '/v1/auth/rotate', {}); const ch = await S(B1, '/team/change', {});
  ok('changing it: the old one stops, other devices are signed out (also renewed ones), this one stays', /^TEAM-/.test(ch.id) && (await enter(t5.id)).status === 400 && (await api(rot.token, '/v1/me')).status === 401 && (await api(again.token, '/v1/me')).status === 401 && (await api(B1.token, '/v1/me')).status === 200);
  ok('the new one opens the same account', (await enter(ch.id)).user?.id === B1.user.id);
  ok('someone without one can\'t change one', (await S(c, '/team/change', {})).status === 404);
  const key = (await S(lead, '/staff/team/ids')).ids.find(x => x.tail === ch.id.slice(-4) && x.note === 'Bo')?.key;
  ok('only a lead gives a new one', (await S(B1, `/staff/team/ids/${key}/replace`, {})).status === 403 && (await S(a, `/staff/team/ids/${key}/replace`, {})).status === 403);
  const rp = await S(lead, `/staff/team/ids/${key}/replace`, {}); ok('lost it: a new one for the same account, devices signed out', /^TEAM-/.test(rp.id) && (await enter(ch.id)).status === 400 && (await api(B1.token, '/v1/me')).status === 401);
  const back = await enter(rp.id); ok('history and roles are still there', back.user?.id === B1.user.id && (await api(back.token, '/v1/me/sync')).files.some(f => f.data?.history?.x === 1) && back.team.length === 2);
  await S(lead, `/staff/team/ids/${key}/revoke`, {}); ok('taken back: signed out everywhere and can\'t sign in', (await api(back.token, '/v1/me')).status === 401 && (await enter(rp.id)).status === 400);
  const rs = await S(lead, `/staff/team/ids/${key}/replace`, {}), ret = await enter(rs.id); ok('given back: the same account, history and roles', ret.user?.id === B1.user.id && ret.team.length === 2);
  ok('"remove from the team" does the same', (await S(lead, '/staff/team', { login: B1.user.login, roles: [] })).ok && (await api(ret.token, '/v1/me')).status === 401 && (await enter(rs.id)).status === 400);
  // joined to a GitHub account
  const gh = await enter(t3.id); ok('a Team ID joined to a GitHub account opens that account', gh.user?.id === w.user.id && gh.user.id < 9e11);
  const kg = (await S(lead, '/staff/team/ids')).ids.find(x => x.tail === t3.id.slice(-4) && x.state === 'active').key;
  ok('a lead can\'t make a way in to a GitHub account', (await S(lead, `/staff/team/ids/${kg}/replace`, {})).status === 403);
  await S(lead, `/staff/team/ids/${kg}/revoke`, {}); ok('taking it back leaves their GitHub sign-in', (await api(gh.token, '/v1/me')).status === 401 && (await api(w.token, '/v1/me')).status === 200);
  let last; for (let k = 0; k < 9; k++) last = await join(c, 'TEAM-2222-3333-4444-' + (5000 + k)); ok('guessing is stopped', last.status === 429, last);
  const t4 = await S(lead, '/staff/team/ids', { roles: ['reviewer'] }); ok('even with a right one, until the hour is over', (await join(c, t4.id)).status === 429);
  for (const x of (await S(lead, '/staff/team/ids')).ids.filter(x => ['waiting', 'active'].includes(x.state) && [t3, t4].some(y => y.id.endsWith(x.tail)))) await S(lead, `/staff/team/ids/${x.key}/revoke`, {});
  let e2; for (let k = 0; k < 24; k++) e2 = await enter('TEAM-2222-3333-4444-' + (5000 + k)); ok('guessing at the sign-in is stopped too', e2.status === 429, e2);
  ok('typing is forgiving, and nothing else', normal(' team-abcd efgh-2345-6789 ') === 'ABCDEFGH23456789' && normal('TEAM-ABCD-EFGH-2345-678') === '' && normal('TEAM-OOOO-1111-IIII-LLLL') === '');
}
let dev = null, log = '';
if (!REMOTE) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-ids-test-')), W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) { console.log(mg.stdout, mg.stderr); process.exit(1); }
  dev = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', String(PORT), '--inspector-port', '9247', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', `TEST_LOGIN_KEY:${KEY}`, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true });
  dev.stdout.on('data', d => log += d); dev.stderr.on('data', d => log += d);
  let up = false; for (let j = 0; j < 120 && !up; j++) { await sleep(500); up = await fetch(API + '/health').then(r => r.ok, () => false); } if (!up) { console.log(log.slice(-2000)); process.exit(1); }
}
try { await tests(); } catch (e) { ok('finished without crashing', false, e.stack); }
const errs = log.split('\n').filter(l => /koru-api error|Uncaught/i.test(l)).slice(0, 6); if (errs.length) console.log(errs.join('\n'));
const good = results.filter(Boolean).length; console.log(`\n${good}/${results.length} passed (${REMOTE ? 'Cloudflare test server' : 'local'})`);
if (dev) spawnSync('taskkill', ['/PID', String(dev.pid), '/T', '/F'], { windowsHide: true });
process.exit(good === results.length ? 0 : 1);
