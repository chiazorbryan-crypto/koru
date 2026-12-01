// Tests for view counting and the creator dashboard, on a published synthetic comic.
//   node test/stats.mjs                  local
//   node test/stats.mjs --remote <url>   against the TEST server
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { network } from '../src/stats.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = 8796;
const i = process.argv.indexOf('--remote'), REMOTE = i > 0 ? process.argv[i + 1] : null, API = (REMOTE || `http://127.0.0.1:${PORT}`).replace(/\/+$/, '');
const KEY = REMOTE ? fs.readFileSync(path.join(os.homedir(), '.koru-secrets', 'test-login.key'), 'utf8').trim() : 'local-test-login-key-0123456789abcdef0123';
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(t, p, { method = 'GET', body, raw, type, headers = {} } = {}) { const r = await fetch(API + p, { method, headers: { 'Content-Type': type || 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; }
const run = 100000 + Date.now() % 700000; let n = 0;
const signIn = roles => api(null, '/v1/test/login', { method: 'POST', body: { login: 'tester' + (run + ++n), ...(roles ? { roles } : {}) }, headers: { 'X-Test-Key': KEY } });
const post = (u, p, body = {}) => api(u.token, '/v1/studio' + p, { method: 'POST', body });
const dash = (u, days = 28) => api(u?.token, '/v1/studio/dashboard?days=' + days);
const see = (series, chapter, reader, done, code) => api(null, '/v1/catalogue/count', { method: 'POST', body: { series, chapter, ...(code ? { reader: code } : {}), ...(done ? { done: true } : {}) }, headers: reader ? { 'X-Test-Key': KEY, 'X-Test-Reader': run + reader } : {} });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function tests() {
  ok('one IPv6 home is one reader, two homes are two', network('2001:db8:1:2:aaaa::1') === network('2001:db8:1:2:bbbb:c:d:e') && network('2001:db8:1:2::1') !== network('2001:db8:1:3::1') && network('1.2.3.4') === '1.2.3.4' && network('::1') === network('::2'));
  const a = await signIn(), b = await signIn(), st = await signIn(['reviewer', 'rights', 'publisher']);
  await post(a, '/profile', { pen_name: 'Stats Creator', adult: true }); await post(b, '/profile', { pen_name: 'Someone else', adult: true });
  ok('a creator with no works gets an empty dashboard', (await dash(b)).works?.length === 0);
  ok('signed out: refused', (await dash(null)).status === 401);
  const w = (await post(a, '/series', { title: 'SYNTHETIC STATS ' + run, format: 'manga', synopsis: 'x', rating: 'everyone' })).series, id = w.id, ch = [];
  const up = q => api(a.token, `/v1/studio/series/${id}/files?${q}`, { method: 'POST', raw: PNG, type: 'image/png' });
  await up('role=cover');
  for (const k of [1, 2]) { const c = (await post(a, `/series/${id}/chapters`, { number: k, title: 'C' + k })).chapter; ch.push(c.id); await up('role=page&chapter=' + c.id); }
  for (const k of ['ownership', 'publishing', 'distribution', 'hosting', 'display']) await post(a, `/series/${id}/rights`, { right_kind: k, holder: 'x', basis: 'generated' });
  ok('a draft can\'t be counted', (await see(id, ch[0], 'r1')).status === 404);
  for (const r of (await api(st.token, '/v1/studio/series/' + id)).rights) await post(st, '/staff/rights/' + r.id, { status: 'documented', evidence: 'synthetic' });
  const s = (await post(a, `/series/${id}/submit`, { track: 'independent' })).submission;
  await post(st, '/staff/submissions/' + s.id, { status: 'in_review' }); await post(st, '/staff/submissions/' + s.id, { status: 'accepted' });
  ok('published', (await post(st, '/staff/publish/' + id)).chapters === 2);
  const d0 = await dash(a), w0 = d0.works?.find(x => x.id === id);
  ok('the dashboard lists it with its chapters and no views', w0?.status === 'published' && w0.chapters.length === 2 && w0.chapters[0].number === 1 && !d0.daily.length, d0);
  const total = async (u = a) => { const d = await dash(u), f = k => d.daily.filter(x => x.series_id === id).reduce((t, x) => t + x[k], 0); return { views: f('views'), readers: f('readers'), done: f('done'), by: Object.fromEntries(d.byChapter.map(x => [x.chapter_id, [x.views, x.done]])) }; };
  ok('a view is accepted', (await see(id, ch[0], 'r1')).ok); let t = await total();
  ok('one view, one reader', t.views === 1 && t.readers === 1 && t.done === 0, t);
  await see(id, ch[0], 'r1'); await see(id, ch[0], 'r1'); t = await total();
  ok('the same person opening it again the same day counts once', t.views === 1 && t.readers === 1, t);
  await see(id, ch[1], 'r1'); await see(id, ch[0], 'r2'); t = await total();
  ok('another chapter is a view, not another reader; another person is both', t.views === 3 && t.readers === 2 && t.by[ch[0]][0] === 2 && t.by[ch[1]][0] === 1, t);
  await see(id, ch[0], 'r1', true); await see(id, ch[0], 'r1', true); await see(id, ch[1], 'r3', true); t = await total();
  ok('finishing counts once, and only after a view', t.done === 1 && t.by[ch[0]][1] === 1 && t.by[ch[1]][1] === 0, t);
  await Promise.all(Array.from({ length: 12 }, (_, k) => see(id, ch[0], 'crowd' + k))); await Promise.all(Array.from({ length: 6 }, () => see(id, ch[0], 'burst'))); t = await total();
  ok('12 people at once plus one person six times at once: 13 more', t.views === 16 && t.readers === 15, t);
  ok('made-up and wrong ids are refused', (await see('aaaaaaaaaaaa', ch[0], 'r1')).status === 404 && (await see(id, 'bbbbbbbbbbbb', 'r1')).status === 404 && (await see('../x', ch[0], 'r1')).status === 400 && (await api(null, '/v1/catalogue/count', { method: 'POST', raw: 'null' })).status === 400 && (await api(null, '/v1/catalogue/count', { method: 'POST', raw: 'x'.repeat(500) })).status === 400);
  ok('counting is write only: reading it isn\'t possible', (await api(null, '/v1/catalogue/count')).status === 404);
  const was = (await total()).views; await api(null, '/v1/catalogue/count', { method: 'POST', body: { series: id, chapter: ch[0] }, headers: { 'X-Test-Reader': 'fake1' } }); await api(null, '/v1/catalogue/count', { method: 'POST', body: { series: id, chapter: ch[0] }, headers: { 'X-Test-Reader': 'fake2', 'X-Test-Key': 'wrong' } });
  ok('without the test key, a made-up reader name is ignored', (await total()).views === was + 1, [was, (await total()).views]);
  // every reader, by a code that changes daily
  const codes = Array.from({ length: 60 }, (_, k) => (run * 1000 + k).toString(16).padStart(16, '0')), T0 = await total();
  await see(id, ch[0], 'home', false, codes[0]); await see(id, ch[0], 'home', false, codes[1]); await see(id, ch[0], 'home', false, codes[1]); let t2 = await total();
  ok('two readers on one Wi-Fi count as two, each once', t2.views === T0.views + 2 && t2.readers === T0.readers + 2, [T0, t2]);
  await see(id, ch[0], 'mobile', false, codes[0]); await see(id, ch[1], 'mobile', false, codes[0]); t2 = await total();
  ok('the same reader on another network is still one reader', t2.views === T0.views + 3 && t2.readers === T0.readers + 2, t2);
  await see(id, ch[0], 'elsewhere', true, codes[1]); await see(id, ch[0], 'elsewhere', true, codes[50]); t2 = await total();
  ok('finishing goes with the reader, and needs a view', t2.done === T0.done + 1, t2);
  for (let k = 2; k < 48; k++) await see(id, ch[0], 'home', false, codes[k]); t2 = await total();
  ok('one network brings at most 40 readers, then counts as one more', t2.readers === T0.readers + 41, [T0.readers, t2.readers]);
  await see(id, ch[0], 'odd', false, 'DROP TABLE x'); await see(id, ch[0], 'odd', false, codes[0] + 'ff'); t2 = await total(); ok('a strange code counts as its network', t2.readers === T0.readers + 42, t2);
  const pop = (await api(null, '/v1/catalogue?sort=popular&x=' + Math.random())).items; ok('popular lists the most read first', pop?.[0]?.id === id, pop?.map(x => x.title));
  const now2 = (await total()).views;
  const o = await dash(b); ok('another creator sees none of it', !JSON.stringify(o).includes(id), o);
  const all = JSON.stringify(await dash(a)); ok('nothing about readers is in the answer', !/who|salt|r1|crowd|burst|\d+\.\d+\.\d+\.\d+/.test(all.replace(/"title":"[^"]*"/g, '')), all.slice(0, 400));
  for (const x of [7, 90, 365]) ok(`range of ${x} days`, (await dash(a, x)).days === x && (await dash(a, x)).daily.length === 1);
  ok('a made-up range falls back to 28', (await dash(a, '9;DROP')).days === 28);
  // the team
  const lead = await signIn(['lead']), tg = (u, p) => api(u.token, '/v1/studio/staff' + p);
  ok('team pages are closed to creators', (await tg(b, '/overview')).status === 403 && (await tg(b, '/creators')).status === 403 && (await tg(b, '/dashboard')).status === 403 && (await tg(b, '/team')).status === 403 && (await post(b, '/staff/team', { login: 'x', roles: ['reviewer'] })).status === 403 && (await tg(b, '/creators/' + (await api(a.token, '/v1/studio/me')).user.id)).status === 403, await Promise.all(['/overview', '/creators', '/dashboard', '/team', '/creators/1'].map(async p => (await tg(b, p)).status)));
  const ov = await tg(st, '/overview'); ok('overview counts', ov.creators?.n >= 2 && ov.publications.some(x => x.status === 'published' && x.n >= 1) && ov.recent.length > 0, ov);
  const aid = (await api(a.token, '/v1/studio/me')).user.id, cl = (await tg(st, '/creators?sort=views&q=Stats%20Creator')).creators; ok('creators with works and views', cl?.some(c => c.id === aid && c.works === 1 && c.live === 1 && c.views === now2), cl);
  ok('search treats % as a letter', (await tg(st, '/creators?q=%25')).creators.length === 0);
  const cr = await tg(st, '/creators/' + aid); ok('one creator: progress and submissions, nothing private of theirs as a reader', cr.works?.[0].documented === 5 && cr.works[0].publication === 'published' && cr.submissions.length === 1 && !/email|token|roles|library|history|crews/.test(JSON.stringify(cr)), cr);
  const cd = await tg(st, `/creators/${aid}/dashboard?days=7`); ok('their dashboard is the same numbers they see', cd.daily.reduce((t, x) => t + x.views, 0) === now2 && cd.works.length === 1);
  const td = await tg(st, '/dashboard'); ok('the catalogue\'s numbers include it, and no drafts', td.works.some(x => x.id === id) && td.works.every(x => x.status) && td.daily.filter(x => x.series_id === id).reduce((t, x) => t + x.views, 0) === now2);
  ok('only a lead changes the team', (await post(st, '/staff/team', { login: b.user.login, roles: ['reviewer'] })).status === 403);
  ok('a lead adds someone', (await post(lead, '/staff/team', { login: '@' + b.user.login, roles: ['reviewer'] })).ok && (await api(b.token, '/v1/studio/me')).staff.reviewer === true);
  ok('lead and admin can\'t be handed out, nor own roles changed', (await post(lead, '/staff/team', { login: b.user.login, roles: ['admin'] })).status === 400 && (await post(lead, '/staff/team', { login: b.user.login, roles: ['lead'] })).status === 400 && (await post(lead, '/staff/team', { login: lead.user.login, roles: ['reviewer'] })).status === 403 && (await post(lead, '/staff/team', { login: 'nobody-here-1', roles: [] })).status === 404);
  ok('and removes them', (await post(lead, '/staff/team', { login: b.user.login, roles: [] })).ok && (await tg(b, '/overview')).status === 403);
  await post(st, `/staff/publications/${id}/status`, { status: 'paused', reason: 'x' });
  ok('a paused work isn\'t counted, and keeps its numbers', (await see(id, ch[0], 'late')).status === 404 && (await total()).views === now2);
  await post(st, `/staff/publications/${id}/status`, { status: 'removed', reason: 'test finished' });
}
let dev = null, log = '';
if (!REMOTE) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-stats-test-')), W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) { console.log(mg.stdout, mg.stderr); process.exit(1); }
  dev = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', String(PORT), '--inspector-port', '9246', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', `TEST_LOGIN_KEY:${KEY}`, '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true });
  dev.stdout.on('data', d => log += d); dev.stderr.on('data', d => log += d);
  let up = false; for (let j = 0; j < 120 && !up; j++) { await sleep(500); up = await fetch(API + '/health').then(r => r.ok, () => false); } if (!up) { console.log(log.slice(-2000)); process.exit(1); }
}
try { await tests(); } catch (e) { ok('finished without crashing', false, e.stack); }
const errs = log.split('\n').filter(l => /koru-api error|Uncaught/i.test(l)).slice(0, 6); if (errs.length) console.log(errs.join('\n'));
const good = results.filter(Boolean).length; console.log(`\n${good}/${results.length} passed (${REMOTE ? 'Cloudflare test server' : 'local'})`);
if (dev) spawnSync('taskkill', ['/PID', String(dev.pid), '/T', '/F'], { windowsHide: true });
process.exit(good === results.length ? 0 : 1);
