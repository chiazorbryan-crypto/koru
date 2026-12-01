// Automated tests for koru-api: sign-in and sessions, permissions (security), chat, read-together, invites, roles,
// DMs, blocks, uploads, sync, notifications, persistence, reconnects and load.
//
//   node test/run.mjs                         local: fake GitHub + `wrangler dev --local` on this PC
//   node test/run.mjs --quick                 local, no load test
//   node test/run.mjs --remote <url>          against the TEST server on Cloudflare (needs
//                                             %USERPROFILE%\.koru-secrets\test-login.key)
//   --load 50,200,500                         which crowd sizes to load-test (default 50,200)
//   --wait 240                                seconds to wait for every message (default 60); the time it took is in the results
// Test people are "testerN" made by the test-only /v1/test/login route (it only exists on the test server).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const REMOTE = arg('--remote', null);
const QUICK = process.argv.includes('--quick');
const BURST = process.argv.includes('--burst');   // everyone fires all their messages with no gap at all
const LOADS = arg('--load', '50,200').split(',').map(Number).filter(Boolean), WAIT = Number(arg('--wait', '60')) || 60;
const RUN = Date.now().toString(36).slice(-4);   // makes this run's people and crews unique
const GH_PORT = 9911, API_PORT = 8787;
const API = REMOTE ? REMOTE.replace(/\/+$/, '') : `http://127.0.0.1:${API_PORT}`;
const WS = API.replace(/^http/, 'ws');
const TEST_KEY = REMOTE ? fs.readFileSync(path.join(os.homedir(), '.koru-secrets', 'test-login.key'), 'utf8').trim() : 'local-test-login-key-0123456789abcdef0123';
const results = [], report = { target: REMOTE ? 'cloudflare-test' : 'local', at: new Date().toISOString(), tests: results, loads: [] };
const ok = (name, cond, extra = '') => { results.push({ name, pass: !!cond, extra }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let seq = 0; const nextTester = () => `tester${(parseInt(RUN, 36) % 900) * 1000 + (++seq)}`;

// ---------- fake GitHub (local only: device flow + user lookups) ----------
const idOf = login => { const m = /^gh(\d+)$/.exec(login); return m ? 700000 + Number(m[1]) : null; };
const gh = http.createServer((req, res) => {
  const send = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), form = new URLSearchParams(raw);
    if (u.pathname === '/login/device/code') return send({ device_code: 'dev-' + Math.random().toString(36).slice(2), user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', interval: 1, expires_in: 900 });
    if (u.pathname === '/login/oauth/access_token') { const login = form.get('device_code').split('|')[1]; return login ? send({ access_token: 'tok-' + login }) : send({ error: 'authorization_pending' }); }
    if (u.pathname === '/user') { const login = (req.headers.authorization || '').replace('Bearer tok-', ''); return idOf(login) ? send({ id: idOf(login), login, name: 'GH ' + login, avatar_url: null }) : send({}, 401); }
    const m = /^\/users\/([\w-]+)$/.exec(u.pathname);
    if (m) return idOf(m[1]) ? send({ id: idOf(m[1]), login: m[1], name: 'GH ' + m[1], type: 'User' }) : send({ message: 'Not Found' }, 404);
    send({}, 404);
  });
});

// ---------- tiny client ----------
async function api(token, p, { method = 'GET', body, raw, type, headers = {} } = {}) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(API + p, { method, headers: { 'Content-Type': type || 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
      const j = await r.json().catch(() => ({}));
      return { status: r.status, ...j };
    } catch (e) { if (i >= 2) throw e; await sleep(500); }
  }
}
async function signIn(login = nextTester()) {
  const p = await api(null, '/v1/test/login', { method: 'POST', body: { login }, headers: { 'X-Test-Key': TEST_KEY } });
  if (!p.token) throw new Error('test login failed: ' + JSON.stringify(p));
  return { login, token: p.token, id: p.user.id, name: p.user.name };
}
async function sock(u, crew, { lite = false, device } = {}) {
  const dev = device || 'dev-' + u.login + (lite ? '-l' : '');
  const t = await api(u.token, '/v1/ws-ticket', { method: 'POST', body: { device: dev } });
  return rawSock(crew, t.ticket ? ['koru.v1', 'ticket.' + t.ticket] : [], lite);
}
function rawSock(crew, protocols, lite = false, query = '') {
  const ws = new WebSocket(`${WS}/v1/crews/${crew}/ws?${lite ? 'lite=1' : ''}${query}`, protocols);
  const s = { ws, got: [], waiters: [], closed: null, closeReason: '' };
  ws.onmessage = e => { if (e.data === 'pong') return; const m = JSON.parse(e.data); m._at = performance.now(); s.got.push(m); for (const w of [...s.waiters]) if (w.f(m)) { s.waiters.splice(s.waiters.indexOf(w), 1); w.r(m); } };
  ws.onclose = e => { s.closed = e.code; s.closeReason = e.reason; for (const w of s.waiters) w.r(null); s.waiters = []; };
  s.open = new Promise(r => { ws.onopen = () => r(true); ws.onerror = () => r(false); });
  s.wait = (f, ms = 8000) => { const hit = s.got.find(f); if (hit) return Promise.resolve(hit); if (s.closed !== null) return Promise.resolve(null); return new Promise(r => { const w = { f, r }; s.waiters.push(w); setTimeout(() => { const i = s.waiters.indexOf(w); if (i >= 0) { s.waiters.splice(i, 1); r(null); } }, ms); }); };
  s.send = o => ws.send(JSON.stringify(o));
  s.close = () => { try { ws.close(); } catch {} };
  return s;
}
// catch up from `after`, following `more` pages (what the app does after reconnecting)
async function catchUp(s, after) {
  const all = [];
  for (let i = 0; i < 50; i++) {
    s.got = s.got.filter(m => m.t !== 'since');
    s.send({ t: 'since', after });
    const r = await s.wait(m => m.t === 'since', 15000);
    if (!r) return null;
    all.push(...r.msgs);
    if (!r.more) return all;
    after = r.msgs[r.msgs.length - 1].id;
  }
  return all;
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);

async function functional() {
  const h = await api(null, '/health');
  ok('health answers', h.ok && h.app === 'koru-api');
  if (!REMOTE) {   // the real GitHub device flow, against the fake GitHub
    const s = await api(null, '/v1/auth/start', { method: 'POST' });
    const p = await api(null, '/v1/auth/poll', { method: 'POST', body: { device: s.device + '|gh1' } });
    ok('GitHub device sign-in keeps the GitHub id as the Koru id', p.token?.length === 40 && p.user?.id === 700001);
  }
  ok('test login is refused without the key', (await api(null, '/v1/test/login', { method: 'POST', body: { login: 'tester1' }, headers: { 'X-Test-Key': 'x'.repeat(40) } })).status === 404);
  const [a, b, c] = await Promise.all([signIn(), signIn(), signIn()]);
  ok('sign in', a.token?.length === 40);
  ok('no session -> 401', (await api(null, '/v1/me')).status === 401);
  ok('made-up session -> 401', (await api('x'.repeat(40), '/v1/me')).status === 401);

  // ---- sessions: rotation and revocation ----
  const a2 = await signIn(a.login);
  const rot = await api(a2.token, '/v1/auth/rotate', { method: 'POST' });
  ok('token rotation: new token works', rot.token && (await api(rot.token, '/v1/me')).status === 200);
  ok('token rotation: old token stops working', (await api(a2.token, '/v1/me')).status === 401);
  const list = await api(a.token, '/v1/me/sessions');
  const other = list.sessions?.find(x => !x.current);
  await api(a.token, `/v1/me/sessions/${other?.id}`, { method: 'DELETE' });
  ok('revoke one other device', (await api(rot.token, '/v1/me')).status === 401 && (await api(a.token, '/v1/me')).status === 200);

  const crew = await api(a.token, '/v1/crews', { method: 'POST', body: { name: 'Test crew ' + RUN } });
  ok('make a crew', /^[a-z2-9]{8}$/.test(crew.id) && crew.members[0].role === 'owner');
  ok('owner adds someone by username', (await api(a.token, `/v1/crews/${crew.id}/members`, { method: 'POST', body: { login: b.login } })).members?.length === 2);
  ok('a member can\'t add people', (await api(b.token, `/v1/crews/${crew.id}/members`, { method: 'POST', body: { login: c.login } })).status === 403);

  // ---- security: someone outside the crew changing ids ----
  ok('outsider: GET crew -> 404', (await api(c.token, `/v1/crews/${crew.id}`)).status === 404);
  ok('outsider: post a message -> 403', (await api(c.token, `/v1/crews/${crew.id}/messages`, { method: 'POST', body: { text: 'hi' } })).status === 403);
  ok('outsider: rename crew -> 404', (await api(c.token, `/v1/crews/${crew.id}`, { method: 'POST', body: { name: 'x' } })).status === 404);
  ok('outsider: delete crew -> 404', (await api(c.token, `/v1/crews/${crew.id}`, { method: 'DELETE' })).status === 404);
  ok('outsider: remove a member -> 404', (await api(c.token, `/v1/crews/${crew.id}/members/${b.id}`, { method: 'DELETE' })).status === 404);
  const pub = await api(c.token, `/v1/users/${a.id}/profile`); ok('outsider: only the open part of a profile', pub.status === 200 && pub.id === a.id && !('custom' in pub), JSON.stringify(pub));
  ok('outsider: report into a crew -> 403', (await api(c.token, '/v1/reports', { method: 'POST', body: { crew: crew.id, messageId: 1, reason: 'x' } })).status === 403);
  const out = await sock(c, crew.id); const outOpen = await out.open; await sleep(300);
  ok('outsider: chat connection refused', !outOpen || out.closed !== null); out.close();

  // ---- security: WebSocket sign-in ----
  const noTicket = rawSock(crew.id, ['koru.v1']); ok('connection without a ticket refused', !(await noTicket.open));
  const viaUrl = rawSock(crew.id, [], false, '&token=' + a.token + '&device=dev-' + a.login); ok('sign-in token in the URL refused', !(await viaUrl.open));
  const forged = rawSock(crew.id, ['koru.v1', `ticket.${a.id}.${Date.now() + 60000}.dev-forged.${'A'.repeat(43)}`]); ok('forged ticket refused', !(await forged.open));
  const expired = await api(a.token, '/v1/ws-ticket', { method: 'POST', body: { device: 'bad device!' } }); ok('ticket needs a valid device', expired.status === 400);

  // ---- messaging ----
  const A = await sock(a, crew.id), B = await sock(b, crew.id);
  ok('connect with a ticket', (await A.open) && (await B.open) && !!(await A.wait(m => m.t === 'init')));
  A.send({ t: 'send', text: 'hello crew', nonce: 'n1' });
  const got = await B.wait(m => m.t === 'msg' && m.m.text === 'hello crew');
  ok('message arrives', !!got);
  for (let i = 0; i < 3; i++) A.send({ t: 'send', text: 'hello crew', nonce: 'n1' });   // retries of the same message
  await sleep(800);
  const hist = await catchUp(B, 0);
  ok('retries never create duplicates', hist?.filter(x => x.text === 'hello crew').length === 1);
  ok('retries: others aren\'t sent the copy', B.got.filter(m => m.t === 'msg' && m.m.text === 'hello crew').length === 1);
  B.send({ t: 'edit', id: got.m.id, text: 'hacked' }); A.send({ t: 'edit', id: got.m.id, text: 'hello crew!' });
  ok('only the author can edit', (await B.wait(m => m.t === 'upd'))?.m.text === 'hello crew!');
  B.send({ t: 'del', id: got.m.id }); await sleep(400);
  ok('a member can\'t delete someone else\'s message', !B.got.some(m => m.t === 'upd' && m.m.deleted));
  B.send({ t: 'react', id: got.m.id, emoji: '🔥' });
  ok('reactions', !!(await A.wait(m => m.t === 'upd' && m.m.reacts?.['🔥'])));
  B.send({ t: 'send', text: 'reply', reply: got.m.id, nonce: 'n2' });
  ok('replies', (await A.wait(m => m.t === 'msg' && m.m.text === 'reply'))?.m.reply?.id === got.m.id);
  B.send({ t: 'read', id: got.m.id });
  ok('read receipts', (await A.wait(m => m.t === 'read' && m.user === b.id))?.id === got.m.id);
  A.send({ t: 'typing' });
  ok('typing indicator', !!(await B.wait(m => m.t === 'typing' && m.user === a.id)));

  // ---- read-together ----
  A.send({ t: 'pos', pos: { provider: 'x', slug: 's', chapter: 'c1', y: 0.5 } });
  ok('read-together position reaches followers', (await B.wait(m => m.t === 'pos' && m.user === a.id))?.pos?.y === 0.5);
  const B2 = await sock(b, crew.id, { device: 'dev-b-second' }); await B2.open;
  ok('someone joining late sees where the host is', (await B2.wait(m => m.t === 'init'))?.rt?.[a.id]?.pos?.y === 0.5);
  B2.close();
  const L = await sock(b, crew.id, { lite: true }); await L.open; await L.wait(m => m.t === 'lite');
  A.send({ t: 'typing' }); A.send({ t: 'pos', pos: { y: 0.6 } }); A.send({ t: 'send', text: 'ping lite', nonce: 'n3' });
  await L.wait(m => m.t === 'msg' && m.m.text === 'ping lite');
  ok('lite connections skip typing, positions and presence', !L.got.some(m => ['typing', 'pos', 'presence'].includes(m.t)));
  L.close();

  // ---- rate limit ----
  for (let i = 0; i < 25; i++) A.send({ t: 'send', text: 'spam ' + i, nonce: 'spam' + i });
  ok('sending is rate limited', !!(await A.wait(m => m.t === 'fail' && /slow down/i.test(m.error))));
  await sleep(1500);

  // ---- persistence: everyone leaves, then comes back ----
  const before = await catchUp(A, 0);
  A.close(); B.close(); await sleep(REMOTE ? 15000 : 2000);
  const A3 = await sock(a, crew.id); await A3.open; await A3.wait(m => m.t === 'init');
  const after = await catchUp(A3, 0);
  ok('messages are still there after everyone disconnects', before?.length > 0 && after?.length === before.length && after.every((m, i) => m.id === before[i].id && m.text === before[i].text), `${after?.length} messages`);

  // ---- invites, roles, removal ----
  const inv = await api(a.token, `/v1/crews/${crew.id}/invites`, { method: 'POST', body: { days: 1 } });
  ok('owner makes an invite link', !!inv.code);
  ok('a member can\'t make invites', (await api(b.token, `/v1/crews/${crew.id}/invites`, { method: 'POST' })).status === 403);
  ok('someone joins with the invite', (await api(c.token, `/v1/invites/${inv.code}/join`, { method: 'POST' })).members?.some(m => m.id === c.id));
  ok('owner makes someone an admin', (await api(a.token, `/v1/crews/${crew.id}/members/${b.id}/role`, { method: 'POST', body: { role: 'admin' } })).members?.find(m => m.id === b.id)?.role === 'admin');
  const C = await sock(c, crew.id); await C.open; await C.wait(m => m.t === 'init');
  ok('an admin can\'t remove the owner', (await api(b.token, `/v1/crews/${crew.id}/members/${a.id}`, { method: 'DELETE' })).status === 403);
  ok('an admin removes a member', (await api(b.token, `/v1/crews/${crew.id}/members/${c.id}`, { method: 'DELETE' })).members?.length === 2);
  const removedMsg = await C.wait(m => m.t === 'removed', 5000);
  ok('a removed person is told straight away', !!removedMsg);
  const Aq = await sock(a, crew.id, { device: 'dev-a-after' }); await Aq.open; await Aq.wait(m => m.t === 'init');
  const nBefore = C.got.length;
  Aq.send({ t: 'send', text: 'secret after removal', nonce: 'sr1' }); Aq.send({ t: 'typing' });
  await Aq.wait(m => m.t === 'msg' && m.m.text === 'secret after removal');
  await sleep(1000);
  ok('a removed person receives nothing afterwards', C.got.length === nBefore, `got after removal: ${C.got.slice(nBefore).map(m => m.t).join(',') || 'nothing'}`);
  for (let i = 0; i < 200 && C.closed === null; i++) await sleep(100);   // Node's built-in client took 11 s to finish a close it had already received (probed 2026-11-30); the ws library took 0.6 s
  ok('a removed person\'s connection is closed by the server', C.closed !== null, `close code ${C.closed}`);
  Aq.close();
  ok('a removed person can\'t reconnect', !(await (await sock(c, crew.id)).open));

  // ---- DMs and blocking ----
  ok('no direct message without being friends', (await api(a.token, '/v1/dms', { method: 'POST', body: { login: c.login } })).status === 403);
  await api(a.token, '/v1/friends/requests', { method: 'POST', body: { userId: c.id } }); await api(c.token, `/v1/friends/requests/${a.id}/accept`, { method: 'POST' });
  const dm = await api(a.token, '/v1/dms', { method: 'POST', body: { login: c.login } });
  ok('direct message, named after the other person', dm.kind === 'dm' && dm.name === c.name);
  ok('the same pair gets the same DM', (await api(c.token, '/v1/dms', { method: 'POST', body: { login: a.login } })).id === dm.id);
  await api(c.token, `/v1/users/${a.id}/block`, { method: 'POST' });
  ok('blocked: can\'t be added to a crew', (await api(a.token, `/v1/crews/${crew.id}/members`, { method: 'POST', body: { login: c.login } })).status === 403);

  // ---- uploads ----
  const up = await api(a.token, '/v1/media?purpose=avatar', { method: 'POST', raw: PNG, type: 'image/png' });
  ok('upload a picture', !!up.id);
  const g = await fetch(API + '/v1/media/' + up.id);
  ok('download it again', g.status === 200 && (await g.arrayBuffer()).byteLength === PNG.length);
  ok('a file pretending to be a PNG is refused', (await api(a.token, '/v1/media', { method: 'POST', raw: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), type: 'image/png' })).status === 415);
  ok('other file types are refused', (await api(a.token, '/v1/media', { method: 'POST', raw: PNG, type: 'text/html' })).status === 415);
  ok('use it as a profile picture', (await api(a.token, '/v1/me/profile', { method: 'POST', body: { avatar: up.url } })).profile?.avatar === up.url);
  ok('a picture from elsewhere is refused', (await api(a.token, '/v1/me/profile', { method: 'POST', body: { avatar: 'https://evil.example/x.png' } })).status === 400);

  // ---- account sync ----
  const file = JSON.stringify({ v: 1, device: 'pc-test-1', library: { a: 1 } });
  const s1 = await api(a.token, '/v1/me/sync/pc-test-1', { method: 'PUT', raw: file });
  const s2 = await api(a.token, '/v1/me/sync/pc-test-1', { method: 'PUT', raw: file });
  ok('sync file saved, and the same file isn\'t rewritten', s1.ok && !s1.unchanged && s2.unchanged === true);
  ok('sync file comes back', (await api(a.token, '/v1/me/sync')).files?.[0]?.library?.a === 1);
  ok('someone else\'s sync isn\'t visible', !((await api(b.token, '/v1/me/sync')).files || []).length);

  // ---- notifications, reports, staff ----
  const n = await api(b.token, '/v1/notifications');
  ok('notifications: added + made admin', n.items?.some(x => x.kind === 'added') && n.items?.some(x => x.kind === 'role'));
  await api(b.token, '/v1/notifications/read', { method: 'POST', body: {} });
  ok('notifications marked read', (await api(b.token, '/v1/notifications')).unread === 0);
  ok('report a message', (await api(b.token, '/v1/reports', { method: 'POST', body: { crew: crew.id, messageId: got.m.id, reason: 'test' } })).ok);
  ok('non-staff can\'t see reports', (await api(b.token, '/v1/admin/reports')).status === 403);
  ok('non-staff can\'t use import', (await api(b.token, '/v1/admin/import/hub', { method: 'POST', body: {} })).status === 403);

  await api(a.token, '/v1/auth/signout', { method: 'POST' });
  ok('sign out', (await api(a.token, '/v1/me')).status === 401);
  A3.close(); C.close();
}

// ---------- load: N people in one crew, everyone sends at once ----------
async function load(N, perUser = 5) {
  const people = [];
  for (let i = 0; i < N; i += 20) people.push(...await Promise.all(Array.from({ length: Math.min(20, N - i) }, () => signIn())));
  const owner = people[0];
  const crew = await api(owner.token, '/v1/crews', { method: 'POST', body: { name: `Load ${N} ${RUN}` } });
  for (let i = 1; i < N; i += 10) await Promise.all(people.slice(i, i + 10).map(p => api(owner.token, `/v1/crews/${crew.id}/members`, { method: 'POST', body: { login: p.login } })));
  const t0 = performance.now(), socks = [];
  for (let i = 0; i < N; i += 20) { const batch = await Promise.all(people.slice(i, i + 20).map(p => sock(p, crew.id))); await Promise.all(batch.map(s => s.open)); socks.push(...batch); }
  const inits = await Promise.all(socks.map(s => s.wait(m => m.t === 'init', 20000)));
  const connectMs = performance.now() - t0;
  const opened = socks.filter((s, i) => s.closed === null && inits[i]).length;
  const total = N * perUser, sentAt = new Map(), start = performance.now();
  // everyone sends at once, each person at a human-ish pace (well under the rate limit)
  for (let r = 0; r < perUser; r++) { for (let i = 0; i < N; i++) { const key = `L${i}-${r}`; sentAt.set(key, performance.now()); socks[i].send({ t: "send", text: key, nonce: key }); } if (!BURST) await sleep(50); }
  const deadline = performance.now() + WAIT * 1000;
  const count = s => s.got.filter(m => m.t === 'msg' && m.m.text.startsWith('L')).length;
  while (performance.now() < deadline && socks.some(s => count(s) < total)) await sleep(100);
  const elapsed = performance.now() - start;
  const lat = [], missing = [], dupes = [], disorder = [], fails = {};
  for (const s of socks) {
    const msgs = s.got.filter(m => m.t === 'msg' && m.m.text.startsWith('L')), keys = msgs.map(m => m.m.text);
    missing.push(total - new Set(keys).size); dupes.push(keys.length - new Set(keys).size);
    let bad = 0; for (let i = 1; i < msgs.length; i++) if (msgs[i].m.id < msgs[i - 1].m.id) bad++; disorder.push(bad);
    for (const m of msgs) lat.push(m._at - sentAt.get(m.m.text));
    for (const f of s.got.filter(m => m.t === 'fail')) fails[f.error] = (fails[f.error] || 0) + 1;
  }
  // what the server actually stored
  const stored = await catchUp(socks[0], 0);
  const storedLoad = (stored || []).filter(m => m.text.startsWith('L'));
  lat.sort((x, y) => x - y);
  const pct = p => lat.length ? Math.round(lat[Math.min(lat.length - 1, Math.floor(lat.length * p))]) : null;
  const sum = a => a.reduce((x, y) => x + y, 0);
  const r = { people: N, messages: total, deliveries: total * N, connected: opened, connectMs: Math.round(connectMs), deliverMs: Math.round(elapsed),
    p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: pct(1), missing: sum(missing), socketsMissing: missing.filter(Boolean).length, duplicates: sum(dupes), outOfOrder: sum(disorder),
    stored: storedLoad.length, storedUnique: new Set(storedLoad.map(m => m.text)).size, fails, closed: socks.filter(s => s.closed !== null).map(s => s.closed) };
  console.log(`\nLOAD ${N} people x ${perUser} messages: ${JSON.stringify(r)}`);
  ok(`load ${N}: everyone connected`, opened === N);
  ok(`load ${N}: every message stored exactly once`, r.stored === total && r.storedUnique === total);
  ok(`load ${N}: every message delivered to everyone, once, in order`, r.missing === 0 && r.duplicates === 0 && r.outOfOrder === 0);
  // reconnect: 20% drop, messages arrive meanwhile, they come back and catch up from their last message
  const drop = socks.slice(1, 1 + Math.ceil(N / 5));
  const lastSeen = drop.map(s => Math.max(0, ...s.got.filter(m => m.t === 'msg').map(m => m.m.id)));
  for (const s of drop) s.close();
  await sleep(300);
  for (let i = 0; i < 3; i++) socks[0].send({ t: 'send', text: `after-drop-${N}-${i}`, nonce: `ad${N}-${i}` });
  await sleep(1000);
  const t1 = performance.now();
  const back = await Promise.all(drop.map((s, i) => sock(people[1 + i], crew.id)));
  await Promise.all(back.map(s => s.open));
  await Promise.all(back.map(s => s.wait(m => m.t === 'init', 20000)));
  const caught = await Promise.all(back.map((s, i) => catchUp(s, lastSeen[i])));
  const rc = Math.round(performance.now() - t1);
  // what really happened to the 3 messages: in the catch-up, live a little later, or never (diagnostics; the pass rule below is unchanged)
  const isAd = t => t.startsWith(`after-drop-${N}-`);
  const inCatch = caught.map(x => new Set((x || []).filter(m => isAd(m.text)).map(m => m.text)));
  await sleep(15000);
  const inEnd = back.map((s, i) => new Set([...inCatch[i], ...s.got.filter(m => m.t === 'msg' && isAd(m.m.text)).map(m => m.m.text)]));
  const finalStored = new Set(((await catchUp(socks[0], 0)) || []).filter(m => isAd(m.text)).map(m => m.text)).size;
  const diag = { answered: caught.filter(Boolean).length, inCatchUp: inCatch.map(x => x.size), laterTotal: inEnd.map(x => x.size), storedOnServer: finalStored, senderFails: socks[0].got.filter(m => m.t === 'fail').map(m => m.error), senderClosed: socks[0].closed };
  console.log(`reconnect ${N} detail: ${JSON.stringify(diag)}`);
  ok(`load ${N}: ${drop.length} dropped connections reconnect and catch up`, caught.every(x => x && x.filter(m => m.text.startsWith(`after-drop-${N}-`)).length === 3), `${rc} ms`);
  r.reconnect = { dropped: drop.length, ms: rc, diag, allCaughtUp: caught.every(x => x && x.filter(m => m.text.startsWith(`after-drop-${N}-`)).length === 3) };
  report.loads.push(r);
  for (const s of [...socks, ...back]) s.close();
  await sleep(500);
}

// ---------- run ----------
let dev = null, log = '';
if (!REMOTE) {
  gh.listen(GH_PORT);
  dev = spawn(process.execPath, [path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--local', '--port', String(API_PORT), '--ip', '127.0.0.1',
    '--var', `GH_WEB:http://127.0.0.1:${GH_PORT}`, '--var', `GH_API:http://127.0.0.1:${GH_PORT}`, '--var', 'MAX_MEMBERS:600', '--var', 'ENVIRONMENT:dev', '--var', `TEST_LOGIN_KEY:${TEST_KEY}`, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--show-interactive-dev-session=false'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  dev.stdout.on('data', d => log += d); dev.stderr.on('data', d => log += d);
  let up = false;
  for (let i = 0; i < 120 && !up; i++) { await sleep(500); up = await fetch(API + '/health').then(r => r.ok, () => false); }
  if (!up) { console.log('wrangler dev didn\'t start:\n' + log.slice(-3000)); dev.kill(); gh.close(); process.exit(1); }
}
try {
  await functional();
  if (!QUICK) for (const n of LOADS) await load(n);
} catch (e) { ok('test run finished without crashing', false, e.stack); }
if (dev) {
  if (process.env.SHOW_LOG) console.log(log.split('\n').filter(l => new RegExp(process.env.SHOW_LOG).test(l)).join('\n'));
  const errs = log.split('\n').filter(l => /koru-api error|Uncaught|Error:/i.test(l)).slice(0, 10);
  if (errs.length) console.log('\nServer errors seen:\n' + errs.join('\n'));
}
const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
const out = path.join(ROOT, 'test', `results-${report.target}-${new Date().toISOString().slice(0, 16).replace(/:/g, '')}.json`);
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log('results saved to ' + out);
dev?.kill(); gh.close();
process.exit(failed.length ? 1 : 0);
