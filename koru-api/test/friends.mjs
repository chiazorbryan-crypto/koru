// Friends and direct messages. Local by default (`wrangler dev --local` with its own throwaway database);
//   node test/friends.mjs [--remote <url>]     --remote: the test server only (needs %USERPROFILE%\.koru-secrets\test-login.key)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = Number(process.env.PORT || 8799);
const ri = process.argv.indexOf('--remote'), REMOTE = ri > 0 ? process.argv[ri + 1].replace(/\/+$/, '') : null;
const API = REMOTE || `http://127.0.0.1:${PORT}`, KEY = REMOTE ? fs.readFileSync(path.join(os.homedir(), '.koru-secrets', 'test-login.key'), 'utf8').trim() : 'local-test-login-key-0123456789abcdef0123';
const sleep = ms => new Promise(r => setTimeout(r, ms)); const results = [];
const ok = (n, c, x) => { results.push(!!c); console.log(c ? 'PASS ' : 'FAIL ', n, c ? '' : JSON.stringify(x)?.slice(0, 600)); };

// ---------- the migration, on a database as it was before ----------
function migration() {
  const db = new DatabaseSync(':memory:'), dir = path.join(ROOT, 'migrations');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  db.exec('PRAGMA foreign_keys = ON');
  for (const f of files.filter(f => f < '0008')) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (let i = 1; i <= 40; i++) db.exec(`INSERT INTO users (id, login, joined, updated) VALUES (${i}, 'u${i}', 1, 1)`);
  const crew = (id, owner, who, created = 5) => { db.exec(`INSERT INTO conversations (id, kind, name, owner, created) VALUES ('${id}', 'crew', 'Crew ${id}', ${owner}, ${created})`); for (const w of who) db.exec(`INSERT INTO conversation_members (conversation_id, user_id, role, added) VALUES ('${id}', ${w}, '${w === owner ? 'owner' : 'member'}', ${created})`); };
  crew('two', 2, [2, 1]); db.exec("INSERT INTO invites (code, conversation_id, created_by, created) VALUES ('inv', 'two', 2, 1)");
  crew('twolate', 1, [1, 2], 9); crew('three', 3, [3, 4, 5]); crew('solo', 6, [6]); crew('blk', 7, [7, 8]);
  crew('big', 10, Array.from({ length: 13 }, (_, i) => 10 + i));
  db.exec("INSERT INTO blocks (user_id, blocked_id, created) VALUES (8, 7, 1)");
  db.exec("INSERT INTO conversations (id, kind, dm_key, created) VALUES ('olddm', 'dm', '30:31', 3)"); db.exec("INSERT INTO conversation_members (conversation_id, user_id, role, added) VALUES ('olddm', 30, 'member', 3), ('olddm', 31, 'member', 3)");
  crew('dmpair', 30, [30, 31]);
  const before = db.prepare('SELECT COUNT(*) AS n FROM conversations').get().n;
  db.exec(fs.readFileSync(path.join(dir, files.find(f => f.startsWith('0008'))), 'utf8'));
  const fr = db.prepare('SELECT low, high, state FROM friends ORDER BY low, high').all().map(r => `${r.low}:${r.high}`);
  const c = id => db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  ok('migration: crew people become friends', JSON.stringify(fr) === JSON.stringify(['1:2', '3:4', '3:5', '4:5', '30:31']), fr);
  ok('migration: a crew of two becomes their direct chat', c('two').kind === 'dm' && c('two').dm_key === '1:2' && c('two').owner === null && c('two').name === 'Crew two', c('two'));
  ok('migration: nobody is left as its owner, and its invite is gone', db.prepare("SELECT COUNT(*) AS n FROM conversation_members WHERE conversation_id = 'two' AND role != 'member'").get().n === 0 && db.prepare('SELECT COUNT(*) AS n FROM invites').get().n === 0);
  ok('migration: a second crew of the same two, bigger crews, a blocked pair and a pair with a direct chat stay as they are', ['twolate', 'three', 'solo', 'blk', 'big', 'dmpair'].every(id => c(id).kind === 'crew') && c('three').owner === 3);
  ok('migration: no conversation is lost', db.prepare('SELECT COUNT(*) AS n FROM conversations').get().n === before && db.prepare('SELECT COUNT(*) AS n FROM conversation_members').get().n === 2 + 2 + 3 + 1 + 2 + 13 + 2 + 2);
}

async function api(u, p, { method = 'GET', body, headers = {} } = {}) { const r = await fetch(API + '/v1' + p, { method, headers: { 'Content-Type': 'application/json', ...(u?.token ? { Authorization: 'Bearer ' + u.token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }); return { ...(await r.json().catch(() => ({}))), http: r.status }; }
const RUN = Math.floor(Math.random() * 9000) * 100 + 1; let seq = 0;
async function person(name) { const login = 'tester' + (RUN + seq++); const r = await api(null, '/test/login', { method: 'POST', body: { login }, headers: { 'X-Test-Key': KEY } }); const u = { token: r.token, id: r.user?.id, login }; if (!u.token) throw new Error('test login: ' + JSON.stringify(r)); if (name) await api(u, '/me/name', { method: 'POST', body: { name } }); u.name = name; return u; }
const ask = (a, b) => api(a, '/friends/requests', { method: 'POST', body: { userId: b.id } }), accept = (a, b) => api(a, `/friends/requests/${b.id}/accept`, { method: 'POST' }), decline = (a, b) => api(a, `/friends/requests/${b.id}/decline`, { method: 'POST' });
const find = async (a, q) => (await api(a, '/people?q=' + encodeURIComponent(q))).people || [];
async function sock(u, conv, lite) {
  const t = await api(u, '/ws-ticket', { method: 'POST', body: { device: 'dev-' + u.login + (lite ? '-l' : '') } });
  const ws = new WebSocket(API.replace(/^http/, 'ws') + `/v1/crews/${conv}/ws?${lite ? 'lite=1' : ''}`, ['koru.v1', 'ticket.' + t.ticket]), s = { ws, got: [] };
  ws.onmessage = e => { if (e.data !== 'pong') s.got.push(JSON.parse(e.data)); };
  s.open = await new Promise(r => { ws.onopen = () => r(true); ws.onerror = () => r(false); });
  s.wait = async (f, ms = 6000) => { for (let i = 0; i < ms / 50; i++) { const x = s.got.find(f); if (x) return x; await sleep(50); } return null; };
  s.send = o => ws.send(JSON.stringify(o)); s.close = () => ws.close(); return s;
}

async function flow() {
  const tag = 'Zq' + RUN;
  const [a, b, c, d] = [await person(tag + ' Ada'), await person(tag + ' Ben'), await person(tag + ' Cy'), await person(tag + ' Dee')];
  ok('health says friends', (await (await fetch(API + '/health')).json()).friends === true);
  ok('search needs a sign-in', (await api(null, '/people?q=tester')).http === 401);
  let s = await find(a, b.login); ok('finds by username', s[0]?.id === b.id && s[0].state === 'none', s);
  s = await find(a, '@' + b.login.toUpperCase()); ok('@ and capitals don\'t matter', s[0]?.id === b.id, s);
  s = await find(a, tag); ok('finds by the name they picked, not yourself', s.some(x => x.id === c.id) && !s.some(x => x.id === a.id), s);
  s = await find(a, 'ben'); ok('finds by a later word of the name', s.some(x => x.id === b.id) || s.length === 20, s);
  ok('one letter finds nothing', (await find(a, 't')).length === 0); ok('% isn\'t a wildcard', (await find(a, '%%')).length === 0); ok('_ isn\'t either', (await find(a, 'teste_' + '1')).length === 0);
  ok('search shows no status or reading', s.every(x => !('status' in x) && !('custom' in x) && !('stats' in x)), s);
  await api(b, '/me/profile', { method: 'POST', body: { bio: 'hi there', custom: 'secret mood', stats: { streak: 3, top: [{ title: 'T', provider: 'p', slug: 's' }], reading: { title: 'R', chapterName: '1' } } } });
  let p = await api(a, `/users/${b.id}/profile`); ok('profile before friends: open part only', p.bio === 'hi there' && p.stats.streak === 3 && !p.custom && !p.stats.top && !p.stats.reading && p.status === undefined, p);
  ok('no direct message yet', (await api(a, '/dms', { method: 'POST', body: { userId: b.id } })).http === 403);
  ok('can\'t add yourself', (await ask(a, a)).http === 400); ok('nobody there', (await api(a, '/friends/requests', { method: 'POST', body: { userId: 123 } })).http === 404); ok('bad id', (await api(a, '/friends/requests', { method: 'POST', body: { userId: 'x' } })).http === 400);

  let r = await ask(a, b); ok('request sent', r.state === 'outgoing' && r.outgoing[0]?.id === b.id, r);
  ok('asking twice is the same request', (await ask(a, b)).outgoing.length === 1);
  let me = await api(b, '/me'); ok('it arrives', me.incoming?.length === 1 && me.incoming[0].id === a.id && me.friends.length === 0, me);
  ok('with a notification', (await api(b, '/notifications')).items?.some(x => x.kind === 'friend_request' && x.data.user === a.id));
  ok('you can\'t accept your own request', (await accept(a, b)).http === 404); ok('a stranger can\'t accept it', (await accept(c, a)).http === 404);
  ok('still no chat', !me.crews.length);
  r = await accept(b, a); const conv = r.friends?.[0]?.conv; ok('accepted: friends with a chat', r.state === 'friends' && /^[a-z2-9]{8}$/.test(conv || ''), r);
  ok('accepting twice is fine', (await accept(b, a)).state === 'friends');
  me = await api(a, '/me'); ok('the other side sees it too, same chat', me.friends[0]?.id === b.id && me.friends[0].conv === conv && !me.outgoing.length && me.crews[0]?.kind === 'dm' && me.crews[0].closed === false, me);
  ok('told it was accepted', (await api(a, '/notifications')).items?.some(x => x.kind === 'friend_accept'));
  ok('/dms gives that chat', (await api(a, '/dms', { method: 'POST', body: { userId: b.id } })).id === conv);
  p = await api(a, `/users/${b.id}/profile`); ok('profile of a friend: everything', p.custom === 'secret mood' && p.stats.top?.length === 1, p);
  ok('search says friends', (await find(a, b.login))[0]?.state === 'friends');

  // the chat itself
  const A = await sock(a, conv), B = await sock(b, conv, true); ok('both connect', A.open && B.open);
  ok('a stranger can\'t', !(await sock(c, conv)).open);
  const lite = await B.wait(m => m.t === 'lite'); ok('the light connection says who\'s there', lite?.members?.length === 2 && lite.reading && lite.last === null, lite);
  ok('online, not idle', (await A.wait(m => m.t === 'presence' && m.members.find(x => x.id === b.id)?.presence === 'online')), A.got.filter(m => m.t === 'presence').pop());
  A.send({ t: 'send', kind: 'text', text: 'hello', nonce: 'n1' }); ok('message arrives on the light connection', (await B.wait(m => m.t === 'msg' && m.m.text === 'hello')));
  A.send({ t: 'pos', pos: { provider: 'asura', slug: 'x', chapterSlug: '4', title: 'Tower', chapterName: 'Chapter 4', page: 1 } });
  const rd = await B.wait(m => m.t === 'reading' && m.reading); ok('and that a friend is reading', rd?.user === a.id && rd.reading.title === 'Tower' && rd.reading.page === undefined, rd);
  for (let i = 2; i < 12; i++) A.send({ t: 'pos', pos: { provider: 'asura', slug: 'x', chapterSlug: '4', title: 'Tower', chapterName: 'Chapter 4', page: i } });
  await sleep(700); ok('turning pages isn\'t sent to it', B.got.filter(m => m.t === 'reading').length === 1 && !B.got.some(m => m.t === 'pos'));
  const B2 = await sock(b, conv); const init = await B2.wait(m => m.t === 'init'); ok('opening the chat gives the spot to follow', init?.rt?.[a.id]?.pos?.page === 11 && init.crew.name === tag + ' Ada', init);
  B2.send({ t: 'read', id: 1 }); ok('reading it tells your other devices', await B.wait(m => m.t === 'read' && m.id === 1));
  A.send({ t: 'pos', pos: null }); ok('stopping is told too', await B.wait(m => m.t === 'reading' && m.reading === null));
  A.send({ t: 'pos', pos: { provider: 'asura', slug: 'x', chapterSlug: '5', title: 'Tower', chapterName: 'Chapter 5', page: 0 } }); await B.wait(m => m.t === 'reading' && m.reading?.chapterName === 'Chapter 5');
  A.close(); ok('so is closing Koru', await (async () => { for (let i = 0; i < 60; i++) { const l = B.got.filter(m => m.t === 'reading').pop(); if (l && l.reading === null) return true; await sleep(100); } return false; })());
  ok('late send through HTTP keeps its own label', (await api(a, `/crews/${conv}/messages`, { method: 'POST', body: { kind: 'text', text: 'late', fwd: null } })).ok && (await B2.wait(m => m.t === 'msg' && m.m.text === 'late'))?.m.fwd === null);
  ok('a direct chat can\'t be renamed, deleted or added to', (await api(a, `/crews/${conv}`, { method: 'POST', body: { name: 'x' } })).http === 400 && (await api(a, `/crews/${conv}`, { method: 'DELETE' })).http === 400 && (await api(a, `/crews/${conv}/members`, { method: 'POST', body: { login: c.login } })).http === 400);
  ok('nor left, or invited to', (await api(a, `/crews/${conv}/members/${a.id}`, { method: 'DELETE' })).http === 400 && (await api(a, `/crews/${conv}/invites`, { method: 'POST', body: {} })).http === 403);
  B2.send({ t: 'del', id: 1 }); await sleep(500); ok('you can\'t delete the other\'s messages', !(B2.got.some(m => m.t === 'upd' && m.m.deleted)));

  // what a friend is reading on their own, and asking to read together
  const A4 = await sock(a, conv, true); await A4.wait(m => m.t === 'lite');
  A4.send({ t: 'doing', doing: { provider: 'asura', slug: 'y', chapterSlug: '7', title: 'Garden', chapterName: 'Chapter 7', page: 3 } });
  const dg = await B.wait(m => m.t === 'doing' && m.doing); ok('a friend sees what you are reading on your own', dg?.user === a.id && dg.doing.title === 'Garden' && dg.doing.page === undefined && !!(await B2.wait(m => m.t === 'doing' && m.doing)), dg);
  B.got = []; A4.send({ t: 'doing', doing: { provider: 'asura', slug: 'y', chapterSlug: '7', title: 'Garden', chapterName: 'Chapter 7', page: 9 } }); await sleep(500); ok('turning pages does not tell it again', !B.got.some(m => m.t === 'doing'));
  const B3 = await sock(b, conv); const i4 = await B3.wait(m => m.t === 'init'); ok('opening the chat says it too', i4?.doing?.[a.id]?.chapterName === 'Chapter 7', i4?.doing); B3.close();
  const B4 = await sock(b, conv, true); const l4 = await B4.wait(m => m.t === 'lite'); ok('so does the light connection', l4?.doing?.[a.id]?.title === 'Garden', l4); B4.close();
  B2.send({ t: 'ask' }); const sent = await B2.wait(m => m.t === 'ask-sent'), got = await A4.wait(m => m.t === 'ask'); ok('asking to read together reaches them', !!sent && got?.user === b.id && got.id === sent.id && got.name === tag + ' Ben', got);
  B2.send({ t: 'ask' }); ok('not again straight away', (await B2.wait(m => m.t === 'ask-no'))?.why === 'wait');
  const A5 = await sock(a, conv, true); await A5.wait(m => m.t === 'lite');
  A4.send({ t: 'ask-reply', id: got?.id, ok: true }); const yes = await B2.wait(m => m.t === 'ask-reply'); ok('their yes comes back', yes?.ok === true && yes.id === got?.id && yes.user === a.id && !!(await B.wait(m => m.t === 'ask-reply')), yes);
  ok('their other device puts the request away', (await A5.wait(m => m.t === 'ask-done'))?.id === got?.id);
  A4.close(); A5.close(); ok('closing Koru takes away what they were reading', await (async () => { for (let i = 0; i < 60; i++) { const l = B.got.filter(m => m.t === 'doing').pop(); if (l && l.doing === null) return true; await sleep(100); } return false; })());
  await sleep(8100); B2.got = []; B2.send({ t: 'ask' }); ok('asking someone who is not on Koru says so', (await B2.wait(m => m.t === 'ask-no'))?.why === 'offline');

  // unfriending closes the chat
  const A2 = await sock(a, conv); await A2.wait(m => m.t === 'init'); A2.send({ t: 'pos', pos: { provider: 'asura', slug: 'x', chapterSlug: '6', title: 'Tower', chapterName: 'Chapter 6' } }); await sleep(300);
  r = await api(b, `/friends/${a.id}`, { method: 'DELETE' }); ok('removed', r.state === 'none' && !r.friends.length, r);
  ok('both are told the chat is closed', await B.wait(m => m.t === 'closed' && m.closed) && await A2.wait(m => m.t === 'closed' && m.closed));
  ok('reading together stops', await B2.wait(m => m.t === 'pos' && m.pos === null));
  A2.send({ t: 'send', kind: 'text', text: 'sneaky', nonce: 'n9' }); ok('can\'t send in it', (await A2.wait(m => m.t === 'fail' && m.nonce === 'n9')) && !B2.got.some(m => m.m?.text === 'sneaky'));
  ok('not over HTTP either', (await api(a, `/crews/${conv}/messages`, { method: 'POST', body: { text: 'sneaky2' } })).http === 400);
  A2.got = []; A2.send({ t: 'edit', id: 1, text: 'changed' }); A2.send({ t: 'typing' }); A2.send({ t: 'pos', pos: { provider: 'a', slug: 'b', chapterSlug: 'c', title: 't' } }); A2.send({ t: 'doing', doing: { provider: 'a', slug: 'b', chapterSlug: 'd', title: 't' } }); A2.send({ t: 'ask' }); await sleep(600); ok('nor edit, type, share a spot, say what you read or ask to read together', !B2.got.some(m => ['upd', 'typing', 'doing', 'ask'].includes(m.t)) && !A2.got.some(m => m.t === 'upd' || m.t === 'ask-sent'));
  A2.close(); const A3 = await sock(a, conv); const i3 = await A3.wait(m => m.t === 'init'); ok('the messages can still be read', i3?.msgs.some(m => m.text === 'hello') && i3.crew.closed === true, i3); ok('but not whether they\'re online', i3.members.every(m => !m.online && m.last === 0 && m.presence === 'offline') && !JSON.stringify(i3.crew.members).includes('secret mood'), i3);
  me = await api(a, '/me'); ok('/me says closed, no mood', me.crews[0].closed === true && !JSON.stringify(me.crews).includes('secret mood'), me);
  ok('profile back to the open part', !(await api(a, `/users/${b.id}/profile`)).custom);
  await ask(b, a); r = await accept(a, b); ok('friends again: the same chat, open', r.friends[0].conv === conv && await A3.wait(m => m.t === 'closed' && m.closed === false), r);
  A3.send({ t: 'send', kind: 'text', text: 'back', nonce: 'n10' }); ok('and it works', await B2.wait(m => m.m?.text === 'back'));

  // declining, taking back, both at once
  await ask(c, a); r = await decline(a, c); ok('declined', r.state === 'none' && !r.incoming.length, r); ok('can\'t ask again at once', (await ask(c, a)).http === 429); ok('looks like nothing in search', (await find(c, a.login))[0]?.state === 'none');
  ok('but the one who declined can ask', (await ask(a, c)).state === 'outgoing'); r = await api(a, `/friends/requests/${c.id}`, { method: 'DELETE' }); ok('and take it back', r.state === 'none' && !r.outgoing.length); ok('then it can\'t be accepted', (await accept(c, a)).http === 404);
  const both = await Promise.all([ask(c, d), ask(d, c)]); const cm = await api(c, '/me'), dm = await api(d, '/me'); ok('both asking at once makes friends, or leaves one request', (cm.friends.length === 1 && dm.friends.length === 1) || (cm.incoming.length + cm.outgoing.length === 1), both);
  await ask(c, d); await ask(d, c); ok('asking someone who asked you makes friends', (await api(c, '/me')).friends[0]?.id === d.id);
  const [x, y] = [await person(), await person()]; await ask(x, y); const acc = await Promise.all([accept(y, x), accept(y, x), accept(y, x), api(y, '/me'), api(x, '/me')]); const xm = await api(x, '/me'); ok('accepting three times at once makes one chat', xm.crews.length === 1 && xm.friends.length === 1 && acc.slice(0, 3).every(z => z.state === 'friends'), acc);

  // blocking
  await api(d, `/users/${c.id}/block`, { method: 'POST' }); me = await api(c, '/me'); ok('blocking ends the friendship and closes the chat', !me.friends.length && me.crews.every(z => z.closed), me);
  ok('neither finds the other', !(await find(c, d.login)).length && !(await find(d, c.login)).length); ok('no profile, no request', (await api(c, `/users/${d.id}/profile`)).http === 404 && (await ask(c, d)).http === 404 && (await ask(d, c)).http === 404);
  await ask(a, d); await api(d, `/users/${a.id}/block`, { method: 'POST' }); ok('a waiting request goes too', !(await api(a, '/me')).outgoing.some(z => z.id === d.id));
  await api(d, `/users/${c.id}/block`, { method: 'DELETE' }); ok('unblocking doesn\'t make friends again', !(await api(c, '/me')).friends.length && (await ask(c, d)).state === 'outgoing');

  // crews still work, and don't make friends
  const crew = await api(a, '/crews', { method: 'POST', body: { name: 'Community' } }); await api(a, `/crews/${crew.id}/members`, { method: 'POST', body: { login: c.login } });
  ok('a crew made later doesn\'t make friends', !(await api(c, '/me')).friends.some(z => z.id === a.id)); ok('crew mates see the whole profile', (await api(c, `/users/${a.id}/profile`)).status === 'online');
  // a brake on asking
  const e = await person(); let last; for (let i = 0; i < 21; i++) last = await ask(e, await person()); ok('20 requests an hour at most', last.http === 429, last);
}

migration();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-friends-test-')), W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
let dev, log = '';
if (!REMOTE) {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true });
  ok('migrations apply', mg.status === 0, mg.stdout + mg.stderr);
  dev = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', String(PORT), '--inspector-port', '9240', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true });
  dev.stdout.on('data', x => log += x); dev.stderr.on('data', x => log += x);
  for (let i = 0; i < 120; i++) { await sleep(500); if (await fetch(API + '/health').then(r => r.ok, () => false)) break; }
}
try { await flow(); } catch (e) { ok('finished without crashing', false, e.stack); }
ok('no server errors', !/koru-api error|Uncaught/.test(log), log.split('\n').filter(l => /koru-api error|Uncaught|at /.test(l)).slice(0, 12));
if (dev) spawnSync('taskkill', ['/PID', String(dev.pid), '/T', '/F'], { windowsHide: true });
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
