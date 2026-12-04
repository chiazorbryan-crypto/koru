// Market stickers (market.js, conversation.js): made in Studio, checked by the team, bought in the Koin Shop, sent in chat
// only by people who own them, with the server's own picture address.   node test/stickers.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = 'http://127.0.0.1:8883', KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 600)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-stickers-'));
let server; const stop = () => { if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); };
const sql = s => { const dir = path.join(tmp, 'v3/d1/miniflare-D1DatabaseObject'), db = fs.readdirSync(dir).filter(x => x.endsWith('.sqlite') && !x.startsWith('metadata')).map(x => new DatabaseSync(path.join(dir, x))).find(d => d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'market_items'").get()); try { return /^SELECT/.test(s) ? db.prepare(s).all() : db.exec(s); } finally { db.close(); } };
async function api(p, body, token, raw) {
  const r = await fetch(API + p, { method: body || raw ? 'POST' : 'GET', headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json', 'X-Test-Key': KEY, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: raw || (body ? JSON.stringify(body) : undefined) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
}
const login = (n, roles) => api('/v1/test/login', { login: 'tester' + (893000 + n), ...(roles ? { roles } : {}) }).then(r => r.token);
const rq = () => 'req-' + Math.random().toString(36).slice(2, 12);
const S = p => '/v1/studio' + p;
// a PNG's first bytes with a given size (the server reads the size from the header)
const png = (w, h, extra = 64) => { const b = new Uint8Array(33 + extra); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]); const v = new DataView(b.buffer); v.setUint32(16, w); v.setUint32(20, h); b.set([8, 6, 0, 0, 0], 24); return b; };
const THEME = { colors: { bg: '#101020', bg2: '#202040', accent: '#ff66aa', accent2: '#ffccdd', text: '#ffffff', glow: '#8844ff' }, fx: 'petals' };


async function sock(token, conv) {
  const t = await api('/v1/ws-ticket', { device: 'dev-' + Math.random().toString(36).slice(2, 8) }, token);
  const ws = new WebSocket(API.replace(/^http/, 'ws') + `/v1/crews/${conv}/ws`, ['koru.v1', 'ticket.' + t.ticket]), s = { ws, got: [] };
  ws.onmessage = e => { if (e.data !== 'pong') s.got.push(JSON.parse(e.data)); };
  s.open = await new Promise(r => { ws.onopen = () => r(true); ws.onerror = () => r(false); });
  s.wait = async (f, ms = 6000) => { for (let i = 0; i < ms / 50; i++) { const x = s.got.find(f); if (x) return x; await sleep(50); } return null; };
  s.send = o => ws.send(JSON.stringify(o)); s.close = () => ws.close(); return s;
}
try {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8883', '--inspector-port', '9283', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--var', 'RATES_API:http://127.0.0.1:1/none', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }

  const maker = await login(1), buyer = await login(2), friend = await login(3), rev = await login(4, ['reviewer']);
  const ids = {}; for (const [k, t] of Object.entries({ maker, buyer, friend })) { const me = await api('/v1/me/name', { name: k }, t); ids[k] = me.user.id; await api('/v1/koins/wallet', null, t); }
  await api(S('/profile'), { pen_name: 'Mira', adult: true }, maker);
  const st = await api(S('/market'), { kind: 'sticker', name: 'Happy fox', about: 'A waving fox', price: 10 }, maker), SID = st.item?.id;
  ok('a sticker draft in Studio', st.http === 200 && /^sticker\.mk-[a-z0-9]{10}$/.test(SID || ''), st);
  ok('the rules list stickers', (await api(S('/market'), null, maker)).rules.kinds.sticker === 'Sticker');
  ok('…can\'t go to the team without its picture', (await api(S(`/market/${SID}/submit`), {}, maker)).http === 400);
  ok('…a sticker picture up to 500 KB', (await api(S(`/market/${SID}/pic`), null, maker, png(256, 256, 510 * 1024))).http === 413);
  const up = await api(S(`/market/${SID}/pic`), null, maker, png(256, 256, 300 * 1024));
  ok('…a square picture is saved', up.http === 200 && /\/v1\/market\/pic\/mk\/sticker\.mk-[a-z0-9]{10}\/[a-z0-9]{12}\.png$/.test(up.item.pic), up);
  ok('…sent to the team', (await api(S(`/market/${SID}/submit`), {}, maker)).item?.status === 'review');
  ok('…approved', (await api(S(`/staff/market/${SID}`), { action: 'approve' }, rev)).item?.status === 'listed');
  const shop = await api('/v1/koins/items'); ok('in the shop', shop.market.some(x => x.id === SID && x.kind === 'sticker' && x.price === 10), shop.market);
  ok('a sticker can\'t be worn as a look', (await api('/v1/koins/look', { badge: SID }, maker)).http >= 400 && (await api('/v1/koins/look', { theme: SID }, maker)).http >= 400);
  ok('the buyer has no stickers yet', (await api('/v1/koins/stickers', null, buyer)).stickers.length === 0);
  ok('its creator can send their own approved sticker', (await api('/v1/koins/stickers', null, maker)).stickers.some(x => x.item === SID));
  const b1 = await api('/v1/koins/buy', { item: SID, price: 10, request: rq() }, buyer);
  ok('bought for 10 Koins', b1.http === 200 && b1.owned[SID] === 1 && b1.wallet.balance === 15, b1);
  const my = await api('/v1/koins/stickers', null, buyer);
  ok('…now in the buyer\'s stickers, with its picture', my.stickers.length === 1 && my.stickers[0].item === SID && my.stickers[0].url === up.item.pic && my.stickers[0].name === 'Happy fox', my);

  // chat: friends with a direct chat
  await api('/v1/friends/requests', { userId: ids.friend }, buyer); const acc = await api(`/v1/friends/requests/${ids.buyer}/accept`, {}, friend);
  const conv = acc.friends?.[0]?.conv; ok('(buyer and friend have a chat)', /^[a-z2-9]{8}$/.test(conv || ''), acc);
  const A = await sock(buyer, conv), F = await sock(friend, conv);
  ok('(both connected)', A.open && F.open);
  A.send({ t: 'send', kind: 'sticker', data: { item: SID, url: 'https://evil.example/x.png', name: 'Fake name' }, nonce: 's1' });
  const got = await F.wait(m => m.t === 'msg' && m.m.kind === 'sticker');
  const d = got && (typeof got.m.data === 'string' ? JSON.parse(got.m.data) : got.m.data);
  ok('the owner sends it: it arrives with the server\'s picture and name, not the app\'s', d && d.url === up.item.pic && d.name === 'Happy fox' && d.item === SID, got);
  F.send({ t: 'send', kind: 'sticker', data: { item: SID, url: up.item.pic, name: 'Happy fox' }, nonce: 's2' });
  ok('someone who doesn\'t own it can\'t send it', !!(await F.wait(m => m.t === 'fail' && m.nonce === 's2')) && !(await A.wait(m => m.t === 'msg' && m.m.user === ids.friend && m.m.kind === 'sticker', 1500)));
  F.send({ t: 'send', kind: 'sticker', data: { url: up.item.pic, name: 'sneaky' }, nonce: 's3' });
  ok('…nor send its picture as a plain sticker', !!(await F.wait(m => m.t === 'fail' && m.nonce === 's3')));
  F.send({ t: 'send', kind: 'sticker', data: { item: 'sticker.mk-nothere123', url: up.item.pic }, nonce: 's4' });
  ok('…nor a made-up sticker', !!(await F.wait(m => m.t === 'fail' && m.nonce === 's4')));
  F.send({ t: 'send', kind: 'sticker', data: { url: 'https://i.imgflip.com/1bij.jpg', name: 'Meme' }, nonce: 's5' });
  ok('meme stickers still work as before', !!(await A.wait(m => m.t === 'msg' && m.m.user === ids.friend && m.m.kind === 'sticker')));
  ok('the team removes it', (await api(S(`/staff/market/${SID}`), { action: 'remove', note: 'Copied art' }, rev)).item?.status === 'removed');
  A.send({ t: 'send', kind: 'sticker', data: { item: SID }, nonce: 's6' });
  ok('…then nobody can send it any more', !!(await A.wait(m => m.t === 'fail' && m.nonce === 's6')) && (await api('/v1/koins/stickers', null, buyer)).stickers.length === 0);
  A.close(); F.close();
  ok('the server is still healthy', (await api('/health')).ok === true);
} catch (e) { ok('the tests ran', false, e.stack); }
stop(); console.log(`${results.filter(Boolean).length} of ${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
