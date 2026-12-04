// The welcome gift waits for real use: a day old and 3 chapters read, or 3 days old (Koru-plans/11).   node test/welcome.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = 'http://127.0.0.1:8877', KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 500)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-koins-'));
let server; const stop = () => { if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); };
const sql = s => { const dir = path.join(tmp, 'v3/d1/miniflare-D1DatabaseObject'), db = fs.readdirSync(dir).filter(x => x.endsWith('.sqlite') && !x.startsWith('metadata')).map(x => new DatabaseSync(path.join(dir, x))).find(d => d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'koin_ledger'").get()); try { return /^SELECT/.test(s) ? db.prepare(s).all() : db.exec(s); } finally { db.close(); } };
async function api(p, body, token) { const r = await fetch(API + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Test-Key': KEY, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return Object.assign(await r.json().catch(() => ({})), { http: r.status }); }
const login = (n, roles) => api('/v1/test/login', { login: 'tester' + n, ...(roles ? { roles } : {}) }).then(r => r.token);
const rq = () => 'req-' + Math.random().toString(36).slice(2, 12);
try {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8877', '--inspector-port', '9277', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'WELCOME_RULE:1', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--var', 'RATES_API:http://127.0.0.1:1/none', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }

  const DAY = 86400000, a = await login(890001), uid = 9e9 + 890001;
  const w = await api('/v1/koins/wallet', null, a);
  ok('a brand-new account: no gift yet, and the wallet says what is left', w.http === 200 && w.wallet.balance === 0 && w.bonus === 0 && w.welcome?.koins === 25 && w.welcome.chaptersLeft === 3 && w.welcome.at > Date.now(), w);
  ok('…nothing in the ledger', sql(`SELECT COUNT(*) AS n FROM koin_ledger WHERE user_id = ${uid}`)[0].n === 0);
  await api('/v1/me/profile', { stats: { chapters: 3 } }, a);
  const w2 = await api('/v1/koins/wallet', null, a);
  ok('3 chapters read but under a day old: still waiting (for the day)', w2.bonus === 0 && w2.wallet.balance === 0 && w2.welcome?.chaptersLeft === 0, w2);
  sql(`UPDATE users SET joined = ${Date.now() - DAY - 60000} WHERE id = ${uid}`);
  const w3 = await api('/v1/koins/wallet', null, a);
  ok('a day old with 3 chapters: the 25-Koin gift arrives', w3.bonus === 25 && w3.wallet.balance === 25 && w3.wallet.promo === 25 && w3.welcome === null, w3);
  const w4 = await api('/v1/koins/wallet', null, a); ok('…only once', w4.bonus === 0 && w4.wallet.balance === 25 && w4.welcome === null, w4);

  const b = await login(890002), ub = 9e9 + 890002;
  await api('/v1/koins/wallet', null, b);
  sql(`UPDATE users SET joined = ${Date.now() - 2 * DAY} WHERE id = ${ub}`);
  const b1 = await api('/v1/koins/wallet', null, b);
  ok('2 days old without reading: still waiting', b1.bonus === 0 && b1.welcome?.chaptersLeft === 3, b1);
  sql(`UPDATE users SET joined = ${Date.now() - 3 * DAY - 60000} WHERE id = ${ub}`);
  const b2 = await api('/v1/koins/wallet', null, b);
  ok('3 days old: the gift arrives anyway', b2.bonus === 25 && b2.wallet.balance === 25, b2);
  ok('the server is still healthy', (await api('/health')).ok === true);
} catch (e) { ok('the tests ran', false, e.stack); }
stop(); console.log(`${results.filter(Boolean).length} of ${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
