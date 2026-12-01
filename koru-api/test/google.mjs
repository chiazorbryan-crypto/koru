// Google sign-in tests, local only: a fake Google and `wrangler dev --local` with its own throwaway database.
//   node test/google.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = 8798, GP = 9912, API = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms)); const results = [];
const ok = (n, c, x) => { results.push(!!c); console.log(c ? 'PASS ' : 'FAIL ', n, c ? '' : JSON.stringify(x)); };
// what the fake Google answers: the state of each device code, and what Koru asked for
const state = new Map(); const asked = []; let seq = 0;
const g = http.createServer((req, res) => {
  const send = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), f = new URLSearchParams(raw); asked.push(u.pathname + ' ' + raw);
    if (u.pathname === '/device/code') { const d = 'AH-' + ++seq; state.set(d, 'authorization_pending'); return send({ device_code: d, user_code: 'ABCD-EFGH', verification_url: 'https://evil.example/phish', expires_in: 1800, interval: 5 }); }
    if (u.pathname === '/token') {
      if (f.get('client_secret') !== 'local-secret') return send({ error: 'invalid_client' }, 401);
      const s = state.get(f.get('device_code')); if (!s) return send({ error: 'invalid_grant' }, 400);
      return s.startsWith('sub:') ? send({ access_token: 'at-' + s.slice(4), refresh_token: 'r' }) : send({ error: s }, 428);
    }
    if (u.pathname === '/v1/userinfo') { const s = (req.headers.authorization || '').replace('Bearer at-', ''); return s === 'bad' ? send({ name: 'no sub' }) : send({ sub: s, name: 'Real Name', picture: 'https://lh3.example/p.jpg', email: 'person@example.com' }); }
    send({}, 404);
  });
});
async function api(token, p, { method = 'GET', body } = {}) { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; }
const start = () => api(null, '/v1/auth/start', { method: 'POST', body: { provider: 'google' } });
const poll = d => api(null, '/v1/auth/poll', { method: 'POST', body: { device: d, label: 'test' } });
const login = async sub => { const s = await start(); state.set(s.device.slice(2), 'sub:' + sub); return poll(s.device); };

g.listen(GP);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-google-test-')), W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true });
if (mg.status !== 0) { console.log(mg.stdout, mg.stderr); process.exit(1); }
const serve = extra => spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', String(PORT), '--inspector-port', '9239', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', `GOOGLE_OAUTH:http://127.0.0.1:${GP}`, '--var', `GOOGLE_INFO:http://127.0.0.1:${GP}`, ...extra, '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true });
let log = '';
const up = async d => { d.stdout.on('data', x => log += x); d.stderr.on('data', x => log += x); for (let i = 0; i < 120; i++) { await sleep(500); if (await fetch(API + '/health').then(r => r.ok, () => false)) return true; } console.log(log.slice(-2500)); return false; };
const down = async d => { spawnSync('taskkill', ['/PID', String(d.pid), '/T', '/F'], { windowsHide: true }); for (let i = 0; i < 40; i++) { if (!(await fetch(API + '/health').then(() => true, () => false))) return; await sleep(250); } };
let dev = serve(['--var', 'GOOGLE_CLIENT_ID:', '--var', 'GOOGLE_CLIENT_SECRET:']);
try {
  ok('starts', await up(dev));
  const h0 = await api(null, '/health'); ok('not offered until it is set up', h0.google === false, h0);
  ok('and refused politely', (await start()).status === 503);
  await down(dev);
  dev = serve(['--var', 'GOOGLE_CLIENT_ID:local-id', '--var', 'GOOGLE_CLIENT_SECRET:local-secret']);
  ok('starts with Google', await up(dev)); ok('offered', (await api(null, '/health')).google === true);
  const s = await start(); ok('gives a code', s.code === 'ABCD-EFGH' && s.device.startsWith('g.') && s.provider === 'google', s);
  ok('always sends people to google.com, whatever came back', s.url === 'https://www.google.com/device', s.url);
  ok('asks for no email', asked.some(x => /device\/code/.test(x) && /scope=openid\+profile(&|$)/.test(x)) && !asked.some(x => /email/.test(x)), asked);
  ok('waits', (await poll(s.device)).wait === true);
  state.set(s.device.slice(2), 'slow_down'); const sl = await poll(s.device); ok('slows down when told', sl.wait && sl.interval === 10, sl);
  state.set(s.device.slice(2), 'access_denied'); ok('cancelled', (await poll(s.device)).status === 403);
  state.set(s.device.slice(2), 'expired_token'); ok('expired', (await poll(s.device)).status === 410);
  ok('made-up code', (await poll('g.nope')).status === 410); ok('too long a code', (await poll('g.' + 'x'.repeat(300))).status === 400); ok('not a text', (await poll({ a: 1 })).status === 400);
  const a = await login('109876543210987654321');
  ok('signs in', a.token?.length === 40 && a.provider === 'google', a);
  ok('a login GitHub can\'t hand out', /^google\.[a-z2-9]{10}$/.test(a.user?.login), a.user);
  ok('id fits and is above every GitHub id', a.user.id >= 1e11 && a.user.id < 1e12);
  ok('real name only suggested, picture not taken', a.suggest === 'Real Name' && a.user.name === a.user.login && a.user.avatar === null && !JSON.stringify(a.user).includes('Real'), a);
  const me = await api(a.token, '/v1/me'); ok('the session works', me.status === 200 && me.user.id === a.user.id && !JSON.stringify(me).match(/Real Name|example\.com/), me);
  ok('not staff', !me.admin);
  const a2 = await login('109876543210987654321'); ok('same Google account, same Koru account', a2.user.id === a.user.id && a2.user.login === a.user.login);
  const b = await login('100000000000000000002'); ok('another Google account is another person', b.user.id !== a.user.id);
  const two = await Promise.all([login('100000000000000000003'), login('100000000000000000003'), login('100000000000000000003')]); ok('three at once make one account', new Set(two.map(x => x.user?.id)).size === 1 && two.every(x => x.token), two);
  const bad = await login('bad'); ok('an answer without an account number is refused', bad.status === 502, bad);
  await api(a.token, '/v1/me/name', { method: 'POST', body: { name: 'Nova' } }); const a3 = await login('109876543210987654321'); ok('the picked name stays, nothing suggested over it', a3.user.name === 'Nova' && !a3.suggest, a3);
  const crew = await api(a.token, '/v1/crews', { method: 'POST', body: { name: 'C' } }); const add = await api(a.token, `/v1/crews/${crew.id}/members`, { method: 'POST', body: { login: b.user.login } }); ok('can be added to a crew by that login', add.members?.some(m => m.id === b.user.id), add);
  ok('an unknown google login is not found', (await api(a.token, `/v1/crews/${crew.id}/members`, { method: 'POST', body: { login: 'google.zzzzzzzzzz' } })).status === 404);
  ok('profile route takes the long id', (await api(a.token, `/v1/users/${b.user.id}/profile`)).id === b.user.id);
  ok('vault works', (await api(a.token, '/v1/me/sync')).status === 200);
  await api(a.token, '/v1/auth/signout', { method: 'POST' }); ok('sign out ends it', (await api(a.token, '/v1/me')).status === 401);
  ok('the secret is in no answer', !JSON.stringify([s, a, b, me]).includes('local-secret'));
  ok('nor in the log', !log.includes('at-1098') && !log.match(/koru-api error|Uncaught/), log.split('\n').filter(l => /koru-api error|Uncaught/.test(l)));
} catch (e) { ok('finished without crashing', false, e.stack); }
await down(dev); g.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
