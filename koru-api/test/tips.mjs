// Tips to the creator of a Koru work (tips.js): free Koins stay free, paid ones arrive as earned, Koru keeps 10%.   node test/tips.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = 'http://127.0.0.1:8881', KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 500)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-koins-'));
let server; const stop = () => { if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); };
const sql = s => { const dir = path.join(tmp, 'v3/d1/miniflare-D1DatabaseObject'), db = fs.readdirSync(dir).filter(x => x.endsWith('.sqlite') && !x.startsWith('metadata')).map(x => new DatabaseSync(path.join(dir, x))).find(d => d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'koin_ledger'").get()); try { return /^SELECT/.test(s) ? db.prepare(s).all() : db.exec(s); } finally { db.close(); } };
async function api(p, body, token) { const r = await fetch(API + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Test-Key': KEY, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return Object.assign(await r.json().catch(() => ({})), { http: r.status }); }
const login = (n, roles) => api('/v1/test/login', { login: 'tester' + n, ...(roles ? { roles } : {}) }).then(r => r.token);
const rq = () => 'req-' + Math.random().toString(36).slice(2, 12);
try {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8881', '--inspector-port', '9281', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--var', 'RATES_API:http://127.0.0.1:1/none', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }

  const now = Date.now(), maker = await login(892001), um = 9e9 + 892001, fan = await login(892002), uf = 9e9 + 892002, lead = await login(892003, ['lead']);
  await api('/v1/me/name', { name: 'Maker' }, maker); await api('/v1/me/name', { name: 'Fan' }, fan);
  sql(`INSERT INTO series (id, owner, title, format, created, updated) VALUES ('work77777777', ${um}, 'Tip Story', 'manhwa', ${now}, ${now})`);
  sql(`INSERT INTO publications (series_id, submission, status, label, title, data, publish_at, first_at, updated, published_by) VALUES ('work77777777', 'sub', 'published', 'independent', 'Tip Story', '{"chapters":[]}', ${now - 1000}, ${now - 1000}, ${now}, ${um})`);
  sql(`INSERT INTO series (id, owner, title, format, created, updated) VALUES ('work66666666', ${um}, 'Draft Story', 'manhwa', ${now}, ${now})`);
  const w0 = await api('/v1/koins/wallet', null, fan); await api('/v1/koins/wallet', null, maker);
  ok('the fan starts with the 25 free Koins', w0.wallet.balance === 25, w0.wallet);
  ok('a tip needs a sign-in', (await api('/v1/koins/tip', { work: 'work77777777', amount: 5, request: rq() })).http === 401);
  ok('a tip needs a one-time request id', (await api('/v1/koins/tip', { work: 'work77777777', amount: 5 }, fan)).http === 400);
  ok('0, half and over 1,000 Koins are refused', (await api('/v1/koins/tip', { work: 'work77777777', amount: 0, request: rq() }, fan)).http === 400 && (await api('/v1/koins/tip', { work: 'work77777777', amount: 2.5, request: rq() }, fan)).http === 400 && (await api('/v1/koins/tip', { work: 'work77777777', amount: 1001, request: rq() }, fan)).http === 400);
  ok('a work that isn\'t published can\'t be tipped', (await api('/v1/koins/tip', { work: 'work66666666', amount: 5, request: rq() }, fan)).http === 404);
  ok('creators can\'t tip their own work', (await api('/v1/koins/tip', { work: 'work77777777', amount: 5, request: rq() }, maker)).http === 400);
  const r1 = rq(), t1 = await api('/v1/koins/tip', { work: 'work77777777', amount: 10, note: 'Love it!', request: r1 }, fan);
  const m1 = await api('/v1/koins/wallet', null, maker);
  ok('a 10-Koin tip in free Koins: the fan pays 10', t1.http === 200 && t1.wallet.balance === 15 && t1.record.amount === -10, t1);
  ok('…the creator gets 9 free Koins (Koru keeps 1), none as earned', m1.wallet.promo === 34 && m1.wallet.earned === 0, m1.wallet);
  const again = await api('/v1/koins/tip', { work: 'work77777777', amount: 10, note: 'Love it!', request: r1 }, fan);
  ok('the same request again counts once', again.http === 200 && again.again === true && again.wallet.balance === 15, again);
  const kid = (await api('/v1/koins/wallet', null, fan)).koruId;
  const cor = await api('/v1/koins/staff/correction', { to: kid, pot: 'bought', amount: 100, note: 'test bought Koins' }, lead);
  ok('(the fan gets 100 bought Koins for the test)', cor.http === 200, cor);
  const t2 = await api('/v1/koins/tip', { work: 'work77777777', amount: 50, request: rq() }, fan);
  const m2 = await api('/v1/koins/wallet', null, maker);
  ok('a 50-Koin tip: the 15 free ones first, then 35 bought', t2.http === 200 && t2.wallet.promo === 0 && t2.wallet.bought === 65, t2.wallet);
  ok('…the creator gets 15 free and 30 earned (Koru keeps 5 of the paid part)', m2.wallet.promo === 34 + 15 && m2.wallet.earned === 30, m2.wallet);
  ok('more than you have is refused, nothing taken', (await api('/v1/koins/tip', { work: 'work77777777', amount: 1000, request: rq() }, fan)).http === 402 && (await api('/v1/koins/wallet', null, fan)).wallet.balance === 65);
  const list = await api('/v1/koins/tips', null, maker);
  ok('the creator sees their tips: who, which work, the message, the totals', list.http === 200 && list.count === 2 && list.koins === 9 + 45 && list.tips[1].note === 'Love it!' && list.tips[1].from?.name === 'Fan' && list.tips[0].workTitle === 'Tip Story', list);
  ok('the fan has no tips of their own', (await api('/v1/koins/tips', null, fan)).count === 0);
  ok('the tips are in the audit log', sql("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'koins.tip'")[0].n === 2);
  const g = await api('/v1/koins/staff/grant', { to: uf, amount: 6000, note: 'test daily limit' }, lead);
  let codes = []; for (let i = 0; i < 5; i++) codes.push((await api('/v1/koins/tip', { work: 'work77777777', amount: 1000, request: rq() }, fan)).http);
  ok('5,000 Koins of tips a day at most', g.http === 200 && codes.slice(0, 4).every(c => c === 200) && codes[4] === 429, codes);
  await api(`/v1/users/${uf}/block`, {}, maker);
  ok('a creator who blocked you can\'t be tipped', (await api('/v1/koins/tip', { work: 'work77777777', amount: 1, request: rq() }, fan)).http === 403);
  const sumM = sql(`SELECT SUM(promo + earned + bought) AS s FROM koin_ledger WHERE user_id = ${um}`)[0].s;
  ok('the creator\'s ledger adds up to their balance', sumM === (await api('/v1/koins/wallet', null, maker)).wallet.balance);
  ok('the server is still healthy', (await api('/health')).ok === true);
} catch (e) { ok('the tests ran', false, e.stack); }
stop(); console.log(`${results.filter(Boolean).length} of ${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
