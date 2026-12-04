// Earned badges (badges.js): worked out by the server, shown to everyone, can't be set by the app.   node test/badges.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = 'http://127.0.0.1:8879', KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 500)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-koins-'));
let server; const stop = () => { if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); };
const sql = s => { const dir = path.join(tmp, 'v3/d1/miniflare-D1DatabaseObject'), db = fs.readdirSync(dir).filter(x => x.endsWith('.sqlite') && !x.startsWith('metadata')).map(x => new DatabaseSync(path.join(dir, x))).find(d => d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'koin_ledger'").get()); try { return /^SELECT/.test(s) ? db.prepare(s).all() : db.exec(s); } finally { db.close(); } };
async function api(p, body, token) { const r = await fetch(API + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Test-Key': KEY, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return Object.assign(await r.json().catch(() => ({})), { http: r.status }); }
const login = (n, roles) => api('/v1/test/login', { login: 'tester' + n, ...(roles ? { roles } : {}) }).then(r => r.token);
const rq = () => 'req-' + Math.random().toString(36).slice(2, 12);
try {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8879', '--inspector-port', '9279', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--var', 'RATES_API:http://127.0.0.1:1/none', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }

  const DAY = 86400000, a = await login(891001), ua = 9e9 + 891001, b = await login(891002);
  const me = await api('/v1/me', null, a);
  ok('a new account (joined in 2026): Early supporter', me.http === 200 && JSON.stringify(me.user.earned) === '["early"]', me.user);
  const st = await api('/v1/me/profile', { stats: { streak: 3, best: 31, chapters: 120 } }, a);
  ok('reading stats: a 30-day streak and 100 chapters', JSON.stringify(st.user.earned) === '["early","streak30","ch100"]', st.user);
  const st2 = await api('/v1/me/profile', { stats: { streak: 1, best: 120, chapters: 1500 } }, a);
  ok('…only the best of each shows (100-day streak, 1,000 chapters)', JSON.stringify(st2.user.earned) === '["early","streak100","ch1000"]', st2.user);
  const fake = await api('/v1/me/profile', { earned: ['team', 'creator'], bio: 'hi' }, a);
  ok('the app can\'t give itself badges', fake.http === 200 && !fake.user.earned.includes('team') && !fake.user.earned.includes('creator'), fake.user);
  sql(`UPDATE users SET profile = json_set(profile, '$.earned', json('["team","made-up"]')) WHERE id = ${ua}`);
  const odd = await api(`/v1/users/${ua}/profile`, null, b);
  ok('anything stored that isn\'t earned is put right when the app opens', odd.http === 200 && (await api('/v1/me', null, a)).user.earned.join() === 'early,streak100,ch1000', odd);
  const seen = await api(`/v1/users/${ua}/profile`, null, b);
  ok('others see the badges on the profile card', JSON.stringify((seen.profile || seen.user || seen).earned) === '["early","streak100","ch1000"]', seen);

  const t = await login(891003, ['reviewer']);
  ok('Koru team members get the team badge first', (await api('/v1/me', null, t)).user.earned[0] === 'team');

  const now = Date.now();
  sql(`INSERT INTO series (id, owner, title, format, created, updated) VALUES ('work88888888', ${ua}, 'Badge Story', 'manhwa', ${now}, ${now})`);
  sql(`INSERT INTO publications (series_id, submission, status, label, title, data, publish_at, first_at, updated, published_by) VALUES ('work88888888', 'sub', 'published', 'independent', 'Badge Story', '{"chapters":[]}', ${now - 1000}, ${now - 1000}, ${now}, ${ua})`);
  ok('a published work: Creator', (await api('/v1/me', null, a)).user.earned.join() === 'creator,early,streak100,ch1000');
  sql(`INSERT INTO koin_payments (reference, mode, user_id, pack, koins, amount, currency, usd, status, created, paid_at) VALUES ('KRP_BADGE1', 'test', ${ua}, 'p100', 100, 1000, 'NGN', 1, 'paid', ${now}, ${now})`);
  await api('/v1/koins/wallet', null, a);
  ok('a card payment: Supporter (when the wallet opens)', (await api(`/v1/users/${ua}/profile`, null, b)).earned.join() === 'creator,supporter,early,streak100,ch1000');
  sql(`INSERT INTO koin_payments (reference, mode, user_id, pack, koins, amount, currency, usd, status, created) VALUES ('KRP_BADGE2', 'test', ${9e9 + 891002}, 'p100', 100, 1000, 'NGN', 1, 'pending', ${now})`);
  await api('/v1/koins/wallet', null, b);
  ok('…a payment that never went through earns nothing', !((await api('/v1/me', null, b)).user.earned || []).includes('supporter'));
  sql(`UPDATE users SET joined = ${Date.UTC(2027, 0, 2)} WHERE id = ${9e9 + 891002}`);
  ok('joined after 2026: no Early supporter', !((await api('/v1/me', null, b)).user.earned || []).includes('early'));
  // comments show the writer's earned badges
  sql(`UPDATE publications SET data = '{"chapters":[{"id":"chap88888888","number":1,"title":"","at":1,"pages":["p2222222222222222222"]}]}' WHERE series_id = 'work88888888'`);
  await api('/v1/me/profile', { name: 'Ada' }, a);
  const cm = await api('/v1/comments', { work: 'work88888888', body: 'My own story' }, a);
  const cl = await api('/v1/comments/work88888888/work');
  ok('comments show the writer’s earned badges', cm.http === 200 && cl.comments?.[0]?.user?.earned?.includes('creator'), [cm, cl]);
  ok('the server is still healthy', (await api('/health')).ok === true);
} catch (e) { ok('the tests ran', false, e.stack); }
stop(); console.log(`${results.filter(Boolean).length} of ${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
