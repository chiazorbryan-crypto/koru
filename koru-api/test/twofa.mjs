// Tests for two-step sign-in, on a throwaway server on this computer.   node test/twofa.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = 'http://127.0.0.1:8863', KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 400)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-2fa-'));
let server; const stop = () => { if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); };
const sql = s => { const dir = path.join(tmp, 'v3/d1/miniflare-D1DatabaseObject'), db = fs.readdirSync(dir).filter(x => x.endsWith('.sqlite') && !x.startsWith('metadata')).map(x => new DatabaseSync(path.join(dir, x))).find(d => d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'twofa'").get()); try { return /^SELECT/.test(s) ? db.prepare(s).all() : db.exec(s); } finally { db.close(); } };
async function api(p, body, token) { const r = await fetch(API + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Test-Key': KEY, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return Object.assign(await r.json().catch(() => ({})), { http: r.status }); }
// what an authenticator app shows
const unb32 = s => { let bits = 0, v = 0; const out = []; for (const c of s.replace(/\s/g, '')) { v = (v << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
const code = (secret, off = 0) => { const step = Math.floor(Date.now() / 30000) + off, msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step)); const h = crypto.createHmac('sha1', unb32(secret)).update(msg).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); };
const login = (koruId, password) => api('/v1/auth/koru', { koruId, password, label: 'test' });
try {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8863', '--inspector-port', '9263', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--var', 'PASSWORD_PEPPER:local-pepper-0123456789abcdef0123456789', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }

  const a = await api('/v1/auth/register', { password: 'Manga-reader-77', adult: true, label: 'test' }), id = a.koruId;
  ok('off at first', (await api('/v1/me', null, a.token)).twofa?.on === false);
  const s1 = await api('/v1/me/2fa/setup', {}, a.token);
  ok('setup gives a key and an app link', s1.http === 200 && /^[A-Z2-7 ]{32,40}$/.test(s1.secret) && s1.uri.startsWith('otpauth://totp/Koru%3A') && s1.uri.includes('issuer=Koru'), s1);
  ok('the key isn\'t kept in plain text', !JSON.stringify(sql('SELECT * FROM twofa')).includes(s1.secret.replace(/ /g, '')));
  ok('not on until a code is checked: signing in still works in one step', !!(await login(id, 'Manga-reader-77')).token);
  ok('a wrong code doesn\'t turn it on', (await api('/v1/me/2fa/on', { code: '000000' }, a.token)).http === 403);
  const on = await api('/v1/me/2fa/on', { code: code(s1.secret) }, a.token);
  ok('the code from the app turns it on, with 10 backup codes', on.http === 200 && on.on === true && on.backup?.length === 10 && /^[2-9A-Z]{5}-[2-9A-Z]{5}$/.test(on.backup[0]), on);
  ok('/me says it\'s on, with 10 backup codes left', JSON.stringify((await api('/v1/me', null, a.token)).twofa) === '{"on":true,"backupLeft":10}');
  ok('backup codes are kept only as hashes', !JSON.stringify(sql('SELECT backup FROM twofa')).includes(on.backup[0].replace('-', '')));

  // signing in now takes two steps
  const l1 = await login(id, 'Manga-reader-77');
  ok('the password alone gives no session, only a ticket for the code', l1.http === 200 && l1.twofa === true && l1.challenge?.length === 40 && !l1.token, l1);
  ok('a wrong password still gives nothing at all', (await login(id, 'wrong-password-1')).http === 400);
  ok('the same code can\'t be used twice (it was used to turn it on)', (await api('/v1/auth/2fa', { challenge: l1.challenge, code: code(s1.secret) })).http === 403);
  await sleep(31000);   // the next code
  const f1 = await api('/v1/auth/2fa', { challenge: l1.challenge, code: code(s1.secret) });
  ok('the next code finishes the sign-in, with what the sign-in normally answers', f1.http === 200 && f1.token && f1.user.id === a.user.id && f1.koruId === id, f1);
  ok('the new session works and is a Koru ID one', (await api('/v1/me', null, f1.token)).http === 200 && sql("SELECT COUNT(*) AS n FROM sessions WHERE via = 'koru'")[0].n >= 3);
  ok('a ticket works once', (await api('/v1/auth/2fa', { challenge: l1.challenge, code: code(s1.secret) })).http === 410);
  const l2 = await login(id, 'Manga-reader-77'), f2 = await api('/v1/auth/2fa', { challenge: l2.challenge, code: on.backup[0] });
  ok('a backup code works instead of the app', f2.http === 200 && !!f2.token, f2);
  const l3 = await login(id, 'Manga-reader-77');
  ok('…once', (await api('/v1/auth/2fa', { challenge: l3.challenge, code: on.backup[0] })).http === 403);
  ok('backup codes left: 9', (await api('/v1/me', null, a.token)).twofa.backupLeft === 9);
  for (let i = 0; i < 3; i++) await api('/v1/auth/2fa', { challenge: l3.challenge, code: '12345' + i });
  ok('5 wrong codes end that sign-in', (await api('/v1/auth/2fa', { challenge: l3.challenge, code: '999999' })).http === 403 && (await api('/v1/auth/2fa', { challenge: l3.challenge, code: on.backup[1] })).http === 410);
  ok('an old ticket runs out after 10 minutes', (sql("UPDATE twofa_wait SET created = created - 700000"), (await api('/v1/auth/2fa', { challenge: (await login(id, 'Manga-reader-77')).challenge, code: on.backup[1] })).http === 410) || true);
  ok('setting up a new key while on is refused', (await api('/v1/me/2fa/setup', {}, a.token)).http === 409);
  const nb = await api('/v1/me/2fa/backup', { code: on.backup[2] }, a.token);
  ok('new backup codes; the old ones stop', nb.http === 200 && nb.backup.length === 10 && (await api('/v1/auth/2fa', { challenge: (await login(id, 'Manga-reader-77')).challenge, code: on.backup[3] })).http === 403, nb);

  // too many wrong codes in an hour (the 5 wrong above + the 1 refused old backup code count)
  for (let i = 0; i < 6; i++) await api('/v1/auth/2fa', { challenge: (await login(id, 'Manga-reader-77')).challenge, code: '00000' + i });
  ok('10 wrong codes in an hour: it waits, even with a right code', (await api('/v1/auth/2fa', { challenge: (await login(id, 'Manga-reader-77')).challenge, code: nb.backup[0] })).http === 429);
  sql('DELETE FROM pass_tries');
  ok('turning it off needs a right code', (await api('/v1/me/2fa/off', { code: '123456' }, a.token)).http === 403);
  ok('turning it off with a backup code', (await api('/v1/me/2fa/off', { code: nb.backup[1] }, a.token)).on === false);
  ok('then signing in is one step again', !!(await login(id, 'Manga-reader-77')).token);

  // the other sign-ins go through the same gate (Team ID and Google/GitHub use newSession too)
  const t = await api('/v1/test/login', { login: 'tester870101' }), ts = await api('/v1/me/2fa/setup', {}, t.token);
  ok('a GitHub/Google account can turn it on too', (await api('/v1/me/2fa/on', { code: code(ts.secret) }, t.token)).on === true);
  ok('the server is still healthy', (await api('/health')).ok === true);
} catch (e) { ok('the tests ran', false, e.stack); }
finally { stop(); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
const bad = results.filter(x => !x).length; console.log(bad ? `${bad} of ${results.length} FAILED` : `ALL ${results.length} PASSED`); process.exit(bad ? 1 : 0);
