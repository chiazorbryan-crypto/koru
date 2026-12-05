// Koru Market (market.js): creators make items in Studio, the team checks them, people buy them with Koins.
// On a throwaway server on this computer.   node test/market.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = 'http://127.0.0.1:8875', KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 600)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-market-'));
let server; const stop = () => { if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); };
const sql = s => { const dir = path.join(tmp, 'v3/d1/miniflare-D1DatabaseObject'), db = fs.readdirSync(dir).filter(x => x.endsWith('.sqlite') && !x.startsWith('metadata')).map(x => new DatabaseSync(path.join(dir, x))).find(d => d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'market_items'").get()); try { return /^SELECT/.test(s) ? db.prepare(s).all() : db.exec(s); } finally { db.close(); } };
async function api(p, body, token, raw) {
  const r = await fetch(API + p, { method: body || raw ? 'POST' : 'GET', headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json', 'X-Test-Key': KEY, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: raw || (body ? JSON.stringify(body) : undefined) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
}
const login = (n, roles) => api('/v1/test/login', { login: 'tester' + (870000 + n), ...(roles ? { roles } : {}) }).then(r => r.token);
const rq = () => 'req-' + Math.random().toString(36).slice(2, 12);
const S = p => '/v1/studio' + p;
// a PNG's first bytes with a given size (the server reads the size from the header)
const png = (w, h, extra = 64) => { const b = new Uint8Array(33 + extra); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]); const v = new DataView(b.buffer); v.setUint32(16, w); v.setUint32(20, h); b.set([8, 6, 0, 0, 0], 24); return b; };
const THEME = { colors: { bg: '#101020', bg2: '#202040', accent: '#ff66aa', accent2: '#ffccdd', text: '#ffffff', glow: '#8844ff' }, fx: 'petals' };

try {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8875', '--inspector-port', '9275', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--var', 'RATES_API:http://127.0.0.1:1/none', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }

  const maker = await login(1), buyer = await login(2), rich = await login(3), rev = await login(4, ['reviewer']), lead = await login(5, ['lead']), nobody = await login(6);
  for (const t of [buyer, rich, maker]) await api('/v1/koins/wallet', null, t);   // welcome bonus (25 free Koins)

  // making
  ok('Market needs a creator profile', (await api(S('/market'), { kind: 'theme', name: 'X', price: 10, data: THEME }, nobody)).http === 403);
  ok('…make one first', (await api(S('/profile'), { pen_name: 'Mira', adult: true }, maker)).http === 200);
  const mine0 = await api(S('/market'), null, maker); ok('your Market page: rules (5-500 Koins, 10% fee) and no items yet', mine0.http === 200 && mine0.creator && mine0.rules.min === 5 && mine0.rules.max === 500 && mine0.rules.fee === 0.1 && mine0.items.length === 0, mine0);
  ok('a theme needs all six colours', (await api(S('/market'), { kind: 'theme', name: 'Bad', price: 10, data: { colors: { bg: '#000000' } } }, maker)).http === 400);
  ok('colours must be colours (no code)', (await api(S('/market'), { kind: 'theme', name: 'Bad', price: 10, data: { colors: { ...THEME.colors, bg: 'red;}body{x' } } }, maker)).http === 400);
  ok('price under 5 is refused', (await api(S('/market'), { kind: 'badge', name: 'Cheap', price: 2 }, maker)).http === 400);
  ok('price over 500 is refused', (await api(S('/market'), { kind: 'badge', name: 'Dear', price: 501 }, maker)).http === 400);
  ok('an unknown kind is refused', (await api(S('/market'), { kind: 'script', name: 'x', price: 10 }, maker)).http === 400);
  const th = await api(S('/market'), { kind: 'theme', name: 'Night Bloom', about: 'Pink night', price: 50, data: { ...THEME, fx: 'lasers' } }, maker);
  ok('a theme draft: its own id, unknown effect dropped', th.http === 200 && /^theme\.mk-[a-z0-9]{10}$/.test(th.item.id) && th.item.status === 'draft' && th.item.data.fx === '' && th.item.data.colors.accent === '#ff66aa', th);
  const nm = await api(S('/market'), { kind: 'name', name: 'Candy name', price: 10, data: { colors: ['#ff0000', '#00ff00', '#0000ff'], move: true } }, maker);
  ok('a name effect: 2-3 colours', nm.http === 200 && nm.item.data.colors.length === 3 && nm.item.data.move === true, nm);
  ok('…not 4', (await api(S('/market'), { kind: 'name', name: 'Too many', price: 10, data: { colors: ['#ff0000', '#00ff00', '#0000ff', '#ffffff'] } }, maker)).http === 400);
  const bd = await api(S('/market'), { kind: 'badge', name: 'Star badge', price: 10 }, maker), B = bd.item.id;
  const fr = await api(S('/market'), { kind: 'frame', name: 'Vine frame', price: 20 }, maker);
  ok('a badge can\'t go to the team without its picture', (await api(S(`/market/${B}/submit`), {}, maker)).http === 400);
  ok('a picture must really be a picture', (await api(S(`/market/${B}/pic`), null, maker, new TextEncoder().encode('<svg onload=alert(1)>'))).http === 400);
  ok('…square and at least 32 pixels', (await api(S(`/market/${B}/pic`), null, maker, png(16, 16))).http === 400 && (await api(S(`/market/${B}/pic`), null, maker, png(64, 200))).http === 400);
  ok('…not too big', (await api(S(`/market/${B}/pic`), null, maker, png(64, 64, 210 * 1024))).http === 413);
  ok('someone else can\'t change your item', [403, 404].includes((await api(S(`/market/${B}/pic`), null, buyer, png(64, 64))).http));
  const up = await api(S(`/market/${B}/pic`), null, maker, png(64, 64));
  ok('a square PNG: saved, with a public address', up.http === 200 && /\/v1\/market\/pic\/mk\/badge\.mk-[a-z0-9]{10}\/[a-z0-9]{12}\.png$/.test(up.item.pic), up);
  const pr = await fetch(up.item.pic); ok('the picture is served as an image only', pr.status === 200 && pr.headers.get('content-type') === 'image/png' && pr.headers.get('x-content-type-options') === 'nosniff' && /default-src 'none'/.test(pr.headers.get('content-security-policy') || ''), [pr.status, [...pr.headers]]);
  ok('a theme has no picture', (await api(S(`/market/${th.item.id}/pic`), null, maker, png(64, 64))).http === 400);
  ok('the shop doesn\'t show drafts', !(await api('/v1/koins/items')).market.length);

  // full themes from the theme studio (v2)
  const C2 = { bg: ['#0a0620', 100], bg2: ['#1a0b3a', 100], bg3: ['#0a2140', 100], glow1: ['#ff4fd8', 60], glow2: ['#36e2ff', 50], glow3: ['#7a5cff', 50], accent: ['#ff5fc8', 100], accent2: ['#5ce1ff', 100],
    text: ['#f6f2ff', 100], muted: ['#d0c6f2', 70], glass: ['#ffffff', 9], glass2: ['#ffffff', 3], edge: ['#ffffff', 20], shine: ['#ffffff', 35], side: ['#ffffff', 7], side2: ['#ffffff', 3],
    card: ['#0a0620', 55], shadow: ['#000000', 45], badge: ['#ff5fc8', 100], readerBg: ['#05030c', 100] };
  const V2 = { v: 2, colors: C2, blur: 30, sat: 190, radius: 22, orbBlur: 120, bgType: 'conic', bgAngle: 200, bgMove: true, glassGrad: true, titleGrad: true, font: 'Georgia', titleFont: 'Bahnschrift', transition: 'blur', feel: 'springy', fx: 'stars' };
  const t2 = await api(S('/market'), { kind: 'theme', name: 'Starlit Glass', about: 'Full theme', price: 120, data: V2 }, maker);
  ok('a full theme (v2): every colour, glass, background, fonts, a new moving effect', t2.http === 200 && t2.item.data.v === 2 && t2.item.data.colors.glow1[0] === '#ff4fd8' && t2.item.data.bgType === 'conic' && t2.item.data.font === 'Georgia' && t2.item.data.fx === 'stars' && t2.item.preview.full === true && t2.item.preview.glow.length === 3, t2);
  ok('…numbers are kept in range', (await api(S('/market'), { kind: 'theme', name: 'Huge', price: 50, data: { ...V2, blur: 9999, radius: -5 } }, maker)).item?.data?.blur === 60);
  ok('…a missing colour is refused', (await api(S('/market'), { kind: 'theme', name: 'Gap', price: 50, data: { ...V2, colors: { ...C2, glass: undefined } } }, maker)).http === 400);
  ok('…a word not on the list is refused (no code)', (await api(S('/market'), { kind: 'theme', name: 'Bad', price: 50, data: { ...V2, font: 'x;}body{' } }, maker)).http === 400 && (await api(S('/market'), { kind: 'theme', name: 'Bad', price: 50, data: { ...V2, colors: { ...C2, bg: ['url(x)', 100] } } }, maker)).http === 400);
  ok('…text you can’t read on its background is refused', (await api(S('/market'), { kind: 'theme', name: 'Dim', price: 50, data: { ...V2, colors: { ...C2, text: ['#120a2a', 100] } } }, maker)).http === 400);
  await api(S(`/market/${t2.item.id}/submit`), {}, maker); await api(S(`/staff/market/${t2.item.id}`), { action: 'approve' }, rev);
  ok('…anyone can try a listed theme on before buying', (await api(`/v1/koins/theme/${t2.item.id}?try=1`, null, buyer)).theme?.bgType === 'conic' && (await api(`/v1/koins/theme/${t2.item.id}`, null, buyer)).http === 403);
  // the team
  for (const id of [th.item.id, nm.item.id, B]) ok('sent to the team: ' + id.split('.')[0], (await api(S(`/market/${id}/submit`), {}, maker)).item?.status === 'review');
  ok('in review it can\'t be changed', (await api(S(`/market/${B}`), { name: 'Sneaky' }, maker)).http === 409);
  ok('only the team sees the queue', (await api(S('/staff/market'), null, buyer)).http === 403);
  const q = await api(S('/staff/market'), null, rev); ok('the team\'s queue', q.http === 200 && q.items.length === 3 && q.items.every(i => i.status === 'review' && i.by.name === 'Mira'), q);
  ok('rejecting needs a note for the creator', (await api(S(`/staff/market/${nm.item.id}`), { action: 'reject' }, rev)).http === 400);
  const rj = await api(S(`/staff/market/${nm.item.id}`), { action: 'reject', note: 'Too bright' }, rev); ok('rejected with a note', rj.item?.status === 'rejected' && rj.item.note === 'Too bright', rj);
  ok('a rejected item can be changed and sent again', (await api(S(`/market/${nm.item.id}`), { data: { colors: ['#aa0000', '#00aa00'] } }, maker)).item?.data.colors.length === 2 && (await api(S(`/market/${nm.item.id}/submit`), {}, maker)).item?.status === 'review');
  for (const id of [th.item.id, nm.item.id, B]) ok('approved: ' + id.split('.')[0], (await api(S(`/staff/market/${id}`), { action: 'approve' }, rev)).item?.status === 'listed');
  ok('a listed item keeps its look and name', (await api(S(`/market/${B}`), { name: 'Other' }, maker)).http === 409);
  ok('…a listed price can\'t go up (buyers saw the old one)', (await api(S(`/market/${B}`), { price: 12 }, maker)).http === 409);
  ok('…it can go down', (await api(S(`/market/${B}`), { price: 8 }, maker)).item?.price === 8);

  // the shop
  const pub = await api('/v1/koins/items'); const sb = pub.market?.find(i => i.id === B);
  ok('listed items are in the shop, with the creator\'s name and the picture', pub.market.length === 4 && sb?.by.name === 'Mira' && sb.price === 8 && sb.pic && !('status' in sb) && !('earned' in sb), pub.market);
  ok('theme preview colours (not the theme itself) are public', pub.market.find(i => i.kind === 'theme')?.preview?.accent === '#ff66aa', pub.market);
  ok('the creator owns their own items once listed', (await api('/v1/koins/store', null, maker)).owned[B] === 1);
  ok('…and can\'t buy them', (await api('/v1/koins/buy', { item: B, request: rq() }, maker)).http === 400);
  const mw0 = (await api('/v1/koins/wallet', null, maker)).wallet;
  ok('if the price changed since the shop showed it, the buy is refused', (await api('/v1/koins/buy', { item: B, price: 10, request: rq() }, buyer)).http === 409);
  const r1 = rq(), b1 = await api('/v1/koins/buy', { item: B, price: 8, request: r1 }, buyer);
  ok('buy a badge with free Koins: 8 taken', b1.http === 200 && b1.wallet.balance === 17 && b1.owned[B] === 1 && b1.record.itemName === 'Star badge', b1);
  const mw1 = (await api('/v1/koins/wallet', null, maker)).wallet;
  ok('the creator got 7 free Koins (paid with free Koins, minus Koru\'s 1)', mw1.promo - mw0.promo === 7 && mw1.earned === mw0.earned, [mw0, mw1]);
  ok('a retry of the same buy counts once', (await api('/v1/koins/buy', { item: B, request: r1 }, buyer)).again === true && (await api('/v1/koins/wallet', null, buyer)).wallet.balance === 17);
  ok('buying it twice is refused', (await api('/v1/koins/buy', { item: B, request: rq() }, buyer)).http === 409);
  ok('not enough Koins: refused', (await api('/v1/koins/buy', { item: th.item.id, request: rq() }, buyer)).http === 402);
  sql("UPDATE koin_wallets SET bought = 100 WHERE user_id = (SELECT id FROM users WHERE login = 'tester870003')");
  const b2 = await api('/v1/koins/buy', { item: th.item.id, request: rq() }, rich);
  const mw2 = (await api('/v1/koins/wallet', null, maker)).wallet;
  ok('a 50-Koin theme paid with 25 free + 25 bought: creator gets 25 free + 20 earned (Koru keeps 5)', b2.http === 200 && b2.wallet.promo === 0 && b2.wallet.bought === 75 && mw2.promo - mw1.promo === 25 && mw2.earned - mw1.earned === 20, [b2, mw1, mw2]);
  const sales = await api(S('/market'), null, maker);
  ok('the creator\'s sales and totals in Studio', sales.totals.sales === 2 && sales.totals.koins === 52 && sales.totals.earned === 20 && sales.items.find(i => i.id === th.item.id).earned === 45 && sales.sales[0].kind === 'release', sales);

  // using them
  const tt = await api('/v1/koins/theme/' + th.item.id, null, rich); ok('the buyer gets the theme in the Reader\'s format', tt.http === 200 && tt.theme.colors.accent[0] === '#ff66aa' && tt.theme.colors.bg3 && tt.theme.fx === '', tt);
  ok('someone who didn\'t buy it doesn\'t', (await api('/v1/koins/theme/' + th.item.id, null, buyer)).http === 403);
  ok('you can\'t show what you don\'t own', (await api('/v1/koins/look', { badge: nm.item.id.replace('name', 'badge') }, buyer)).http === 403 && (await api('/v1/koins/look', { name: nm.item.id }, buyer)).http === 403);
  const lk = await api('/v1/koins/look', { badge: B }, buyer); ok('show a badge: its picture goes with it', lk.http === 200 && lk.look.badge === B && lk.look.badgeImg === up.item.pic, lk);
  const meNow = await api('/v1/me', null, buyer); ok('others see it (your person card carries the badge)', meNow.user?.look?.badge === B && meNow.user.look.badgeImg === up.item.pic, meNow.user);
  const ln = await api('/v1/koins/look', { name: nm.item.id }, maker); ok('the creator shows their own name effect: the colours go with it', ln.http === 200 && ln.look.nameColors?.join() === '#aa0000,#00aa00' && !ln.look.nameMove, ln);
  ok('a normal name effect replaces it cleanly', (await api('/v1/koins/look', { name: null }, maker)).look?.nameColors === undefined);

  // taking things down
  ok('the creator can take it out of the shop (buyers keep it)', (await api(S(`/market/${th.item.id}/unlist`), {}, maker)).item?.status === 'draft' && (await api('/v1/koins/theme/' + th.item.id, null, rich)).http === 200);
  ok('…it can\'t be deleted once sold', (await api(S(`/market/${th.item.id}/delete`), {}, maker)).http === 409);
  ok('a draft nobody bought can be deleted', (await api(S(`/market/${fr.item.id}/delete`), {}, maker)).deleted === fr.item.id);
  ok('removing needs a reason', (await api(S(`/staff/market/${B}`), { action: 'remove' }, rev)).http === 400);
  ok('the team removes the badge', (await api(S(`/staff/market/${B}`), { action: 'remove', note: 'Copied art' }, rev)).item?.status === 'removed');
  ok('…it leaves everyone\'s profile', !(await api('/v1/me', null, buyer)).user?.look?.badge);
  ok('…it leaves the shop and can\'t be bought or shown', !(await api('/v1/koins/items')).market.some(i => i.id === B) && (await api('/v1/koins/buy', { item: B, request: rq() }, rich)).http === 404 && (await api('/v1/koins/look', { badge: B }, buyer)).http === 403);
  // a reviewer can't pass their own item; a lead can
  await api(S('/profile'), { pen_name: 'Rev', adult: true }, rev);
  const own = await api(S('/market'), { kind: 'name', name: 'Mine', price: 5, data: { colors: ['#123456', '#654321'] } }, rev); await api(S(`/market/${own.item.id}/submit`), {}, rev);
  ok('a reviewer can\'t approve their own item', (await api(S(`/staff/market/${own.item.id}`), { action: 'approve' }, rev)).http === 403);
  ok('…another team member can', (await api(S(`/staff/market/${own.item.id}`), { action: 'approve' }, lead)).item?.status === 'listed');
  ok('every sale is in the ledger twice (buyer and creator), nothing edited', sql("SELECT COUNT(*) AS n FROM koin_ledger WHERE item LIKE '%.mk-%'")[0].n === 4);
} catch (e) { ok('the tests ran', false, e.stack); }
stop(); console.log(`${results.filter(Boolean).length} of ${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
