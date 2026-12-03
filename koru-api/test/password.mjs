// Tests for signing in with a Koru ID and a password, on a throwaway server on this computer.   node test/password.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = 'http://127.0.0.1:8861', KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 400)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-pass-'));
let server; const stop = () => { if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); };
const sql = s => { const dir = path.join(tmp, 'v3/d1/miniflare-D1DatabaseObject'), db = fs.readdirSync(dir).filter(x => x.endsWith('.sqlite') && !x.startsWith('metadata')).map(x => new DatabaseSync(path.join(dir, x))).find(d => d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'passwords'").get()); try { return /^SELECT/.test(s) ? db.prepare(s).all() : db.exec(s); } finally { db.close(); } };
async function api(p, body, token) { const r = await fetch(API + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Test-Key': KEY, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return Object.assign(await r.json().catch(() => ({})), { http: r.status }); }
const reg = (password, x = {}) => api('/v1/auth/register', { password, adult: true, label: 'test', ...x }), login = (koruId, password) => api('/v1/auth/koru', { koruId, password, label: 'test' });
try {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8861', '--inspector-port', '9261', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--var', 'PASSWORD_PEPPER:local-pepper-0123456789abcdef0123456789', '--var', 'NEW_PER_NET:6', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }

  for (const [what, x] of [['under 13', reg('Manga-reader-77', { adult: false })], ['too short', reg('abc12')], ['too easy', reg('password1')], ['all the same', reg('aaaaaaaaaa')], ['not text', api('/v1/auth/register', { password: 12345678901, adult: true })]]) ok('register refused: ' + what, (await x).http === 400, await x);
  const a = await reg('Manga-reader-77');
  ok('register: signed in, with a new Koru ID, a name still to pick', a.http === 200 && a.token && /^KR-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/.test(a.koruId) && a.made === true && a.named === false && a.user.id >= 905e9, a);
  const me = await api('/v1/me', null, a.token); ok('it\'s a real account: /me works and says there is a password', me.http === 200 && me.password === true && me.koruId === a.koruId, me);
  const named = await api('/v1/me/name', { name: 'Ada' }, a.token); ok('a name can be picked', named.http === 200, named);
  const b = await login(a.koruId, 'Manga-reader-77'); ok('sign in with Koru ID and password', b.http === 200 && b.token && b.token !== a.token && b.user.id === a.user.id && b.named === true && !b.made, b);
  ok('the Koru ID can be typed in small letters, without dashes', (await login(a.koruId.toLowerCase().replace(/-/g, ''), 'Manga-reader-77')).http === 200);
  const w1 = await login(a.koruId, 'manga-reader-77'), w2 = await login('KR-2222-2222', 'Manga-reader-77');
  ok('a wrong password and an unknown Koru ID get the same answer', w1.http === 400 && w2.http === 400 && w1.error === w2.error, [w1, w2]);
  ok('the Koru ID alone opens nothing', (await login(a.koruId, a.koruId)).http === 400 && (await login(a.koruId, '')).http === 400);
  const rows = sql('SELECT * FROM passwords'); ok('only a hash is kept, with its own salt', rows.length === 1 && rows[0].hash.length === 64 && rows[0].salt.length === 32 && !JSON.stringify(sql('SELECT * FROM users')).includes('Manga-reader') && !JSON.stringify(rows).includes('Manga-reader'), rows);
  ok('the sign-in is marked as a Koru ID one', sql("SELECT COUNT(*) AS n FROM sessions WHERE via = 'koru'")[0].n >= 3);

  // a GitHub (here: test) account can set a password and then sign in with its Koru ID
  const t = await api('/v1/test/login', { login: 'tester870001' }), tk = (await api('/v1/me', null, t.token)).koruId;
  ok('another account has no password at first', (await api('/v1/me', null, t.token)).password === false);
  ok('setting one: not the Koru ID in it', (await api('/v1/me/password', { password: tk.replace(/-/g, '') + 'x' }, t.token)).http === 400);
  const set = await api('/v1/me/password', { password: 'Webtoon-night-42' }, t.token); ok('setting one works', set.http === 200 && set.koruId === tk && set.changed === false, set);
  const t2 = await login(tk, 'Webtoon-night-42'); ok('then its Koru ID and password sign in to that same account', t2.http === 200 && t2.user.id === t.user.id, t2);
  ok('changing it needs the current one', (await api('/v1/me/password', { password: 'Another-pass-99' }, t.token)).http === 400 && (await api('/v1/me/password', { current: 'nope-nope', password: 'Another-pass-99' }, t.token)).http === 400);
  const ch = await api('/v1/me/password', { current: 'Webtoon-night-42', password: 'Another-pass-99' }, t.token); ok('changing it works', ch.http === 200 && ch.changed === true, ch);
  ok('…and signs out the other devices, not this one', (await api('/v1/me', null, t2.token)).http === 401 && (await api('/v1/me', null, t.token)).http === 200);
  ok('the old password stops, the new one works', (await login(tk, 'Webtoon-night-42')).http === 400 && (await login(tk, 'Another-pass-99')).http === 200);

  // too many wrong tries
  for (let i = 0; i < 10; i++) await login(a.koruId, 'wrong-password-' + i);
  ok('10 wrong tries on one Koru ID: it waits an hour, even with the right password', (await login(a.koruId, 'Manga-reader-77')).http === 429);
  // new accounts per network per day (6 here; 1 made above counts)
  const made = []; for (let i = 0; i < 6; i++) made.push((await reg('Some-long-pass-' + i)).http);
  ok('new accounts from one network a day are limited', made.filter(x => x === 200).length === 5 && made.at(-1) === 429, made);
  ok('the server is still healthy', (await api('/health')).ok === true);
} catch (e) { ok('the tests ran', false, e.stack); }
stop(); console.log(`${results.filter(Boolean).length} of ${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
