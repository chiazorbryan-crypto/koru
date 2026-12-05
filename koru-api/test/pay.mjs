// Buying Koins with a card (pay.js) against a fake Paystack, on a throwaway server on this computer.   node test/pay.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import crypto from 'node:crypto'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = 'http://127.0.0.1:8873', PS = 'http://127.0.0.1:8899', KEY = 'local-test-login-key-0123456789abcdef0123', SECRET = 'sk_test_local_0123456789abcdef', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 500)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-pay-'));
// the fake Paystack: remembers each checkout; `verify` decides what it says about a payment
const started = new Map(), verify = new Map();
const ps = http.createServer(async (q, r) => {
  let b = ''; for await (const c of q) b += c; const j = b ? JSON.parse(b) : {}; const send = (s, o) => { r.writeHead(s, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
  if (q.url === '/rates.json') return send(200, { result: 'success', time_last_update_unix: 1, rates: { USD: 1, NGN: 1532.4 } });
  if (q.headers.authorization !== 'Bearer ' + SECRET) return send(401, { status: false, message: 'Invalid key' });
  if (q.url === '/transaction/initialize' && q.method === 'POST') { started.set(j.reference, j); return send(200, { status: true, data: { authorization_url: 'https://checkout.paystack.com/' + j.reference.toLowerCase(), reference: j.reference } }); }
  if (q.url.startsWith('/transaction?')) return send(200, { status: true, data: [...verify].filter(([, v]) => v.status === 'success').map(([reference]) => ({ reference, status: 'success' })) });
  const m = q.url.match(/^\/transaction\/verify\/(.+)$/); if (m) { const ref = decodeURIComponent(m[1]), s = started.get(ref), v = verify.get(ref) || {}; return send(200, { status: true, data: { reference: ref, status: v.status || 'ongoing', amount: v.amount ?? s?.amount, ...(v.requested_amount ? { requested_amount: v.requested_amount } : {}), currency: v.currency || s?.currency } }); }
  send(404, { status: false });
}).listen(8899, '127.0.0.1');
let server; const stop = () => { if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); ps.close(); };
async function api(p, body, token, headers = {}) { const r = await fetch(API + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Test-Key': KEY, ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined }); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { j = { text: t }; } return Object.assign(j, { http: r.status }); }
const login = (n, roles) => api('/v1/test/login', { login: 'tester' + n, ...(roles ? { roles } : {}) }).then(r => r.token);
const rq = () => 'req_' + Math.random().toString(36).slice(2, 12);
const hook = (ev, secret = SECRET) => { const raw = JSON.stringify(ev); return api('/v1/pay/paystack', raw, null, { 'x-paystack-signature': crypto.createHmac('sha512', secret).update(raw).digest('hex') }); };
try {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8873', '--inspector-port', '9273', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--var', 'PAYSTACK_SECRET:' + SECRET, '--var', 'PAYSTACK_API:' + PS, '--var', 'RATES_API:' + PS + '/rates.json', '--test-scheduled', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }
  const a = await login(890001, ['lead']), b = await login(890002);
  ok('with a test key, only team leads can buy (test cards are free)', (await api('/v1/koins/packs', undefined, b)).mode === null && (await api('/v1/koins/pay', { pack: 'pack.50', email: 'a@b.co' }, b)).http === 503); await api('/v1/koins/wallet', undefined, a); const wb = await api('/v1/koins/wallet', undefined, b);
  const packs = await api('/v1/koins/packs', undefined, a);
  const want = usd => Math.ceil(usd * 1532.4 / 50) * 50;
  ok('packs: test mode, priced in Naira at today\'s rate (+3%, rounded up to ₦50)', packs.mode === 'test' && packs.currency === 'NGN' && packs.packs.find(p => p.id === 'pack.50').ngn === want(5) && packs.packs.find(p => p.id === 'pack.500').ngn === want(50), packs);
  ok('a checkout needs a pack and an email', (await api('/v1/koins/pay', { pack: 'pack.999', email: 'a@b.co' }, a)).http === 400 && (await api('/v1/koins/pay', { pack: 'pack.50' }, a)).http === 400 && (await api('/v1/koins/pay', { pack: 'pack.50', email: 'nope' }, a)).http === 400);
  ok('the app can\'t send its own price or Koins', (await api('/v1/koins/pay', { pack: 'pack.50', email: 'a@b.co', amount: 100, koins: 99999 }, a)).ngn === want(5));
  const c1 = await api('/v1/koins/pay', { pack: 'pack.100', email: 'buyer@example.com' }, a), s1 = started.get(c1.reference);
  ok('checkout: every method Paystack has on (not only card), in Naira, for the server\'s price, back to Koru after paying', c1.http === 200 && /^https:\/\/checkout\.paystack\.com\//.test(c1.url) && s1.currency === 'NGN' && s1.amount === want(10) * 100 && s1.channels === undefined && /\/v1\/pay\/done$/.test(s1.callback_url) && s1.email === 'buyer@example.com', [c1, s1]);
  const k0 = await api('/v1/koins/pay/check?ref=' + c1.reference, undefined, a);
  ok('not paid yet: no Koins', k0.status === 'ongoing' && k0.wallet.bought === 0, k0);
  const bad = await hook({ event: 'charge.success', data: { reference: c1.reference } }, 'sk_test_wrong');
  ok('a webhook with the wrong signature is refused, no Koins', bad.http === 401 && (await api('/v1/koins/wallet', undefined, a)).wallet.bought === 0, bad);
  ok('…and with no signature', (await api('/v1/pay/paystack', JSON.stringify({ event: 'charge.success', data: { reference: c1.reference } }))).http === 401);
  verify.set(c1.reference, { status: 'success' });
  const h1 = await hook({ event: 'charge.success', data: { reference: c1.reference } });
  const w1 = await api('/v1/koins/wallet', undefined, a), rec = w1.records.find(r => r.ref === c1.reference);
  ok('Paystack\'s signed webhook: 100 bought Koins, on record', h1.http === 200 && w1.wallet.bought === 100 && rec?.kind === 'buy' && rec.amount === 100 && /Bought 100 Koins/.test(rec.note), [h1, w1.wallet, rec]);
  await hook({ event: 'charge.success', data: { reference: c1.reference } }); await Promise.all([1, 2, 3].map(() => hook({ event: 'charge.success', data: { reference: c1.reference } })));
  const k1 = await api('/v1/koins/pay/check?ref=' + c1.reference, undefined, a);
  ok('the same payment again (and four at once): counted once', k1.paid && k1.again && k1.wallet.bought === 100, k1);
  const c2 = await api('/v1/koins/pay', { pack: 'pack.50', email: 'buyer@example.com' }, a); verify.set(c2.reference, { status: 'success', amount: 100 });
  const k2 = await api('/v1/koins/pay/check?ref=' + c2.reference, undefined, a);
  ok('paid less than the price: no Koins', !k2.paid && k2.wallet.bought === 100, k2);
  const c2b = await api('/v1/koins/pay', { pack: 'pack.50', email: 'buyer@example.com' }, a), s2b = started.get(c2b.reference); verify.set(c2b.reference, { status: 'success', amount: s2b.amount + 11736, requested_amount: s2b.amount });
  const k2b = await api('/v1/koins/pay/check?ref=' + c2b.reference, undefined, a);
  ok('the card fee paid on top (Paystack passing charges to the buyer): Koins added', k2b.paid && k2b.wallet.bought === 150, k2b);
  const c2c = await api('/v1/koins/pay', { pack: 'pack.50', email: 'buyer@example.com' }, a), s2c = started.get(c2c.reference); verify.set(c2c.reference, { status: 'success', amount: s2c.amount + 5000, requested_amount: s2c.amount - 5000 });
  ok('a smaller price asked for, with the fee making up the rest: no Koins', !(await api('/v1/koins/pay/check?ref=' + c2c.reference, undefined, a)).paid);
  const c3 = await api('/v1/koins/pay', { pack: 'pack.50', email: 'buyer@example.com' }, a); verify.set(c3.reference, { status: 'success', currency: 'USD' });
  ok('paid in another currency: no Koins', !(await api('/v1/koins/pay/check?ref=' + c3.reference, undefined, a)).paid);
  ok('someone else\'s payment can\'t be checked', (await api('/v1/koins/pay/check?ref=' + c1.reference, undefined, b)).http === 404);
  ok('a webhook about a payment Koru never started does nothing', (await hook({ event: 'charge.success', data: { reference: 'KRP_FAKE' } })).http === 200);
  // the check from the app adds the Koins even if the webhook is late
  const c4 = await api('/v1/koins/pay', { pack: 'pack.500', email: 'buyer@example.com' }, a); verify.set(c4.reference, { status: 'success' }); const k4 = await api('/v1/koins/pay/check?ref=' + c4.reference, undefined, a);
  ok('the app\'s own check adds the Koins if the webhook is late', k4.paid && k4.wallet.bought === 650, k4);
  const c6 = await login(890003, ['lead']); await api('/v1/koins/wallet', undefined, c6); 
  const p6 = await api('/v1/koins/pay', { pack: 'pack.50', email: 'buyer@example.com' }, c6);
  ok('…not yet', (await api('/v1/koins/wallet', undefined, c6)).wallet.bought === 0); verify.set(p6.reference, { status: 'success' });
  ok('opening the wallet picks up a payment nobody checked', (await api('/v1/koins/wallet', undefined, c6)).wallet.bought === 50);
  const c5 = await api('/v1/koins/pay', { pack: 'pack.500', email: 'buyer@example.com' }, a);
  ok('no daily cap for now: a 2nd 500-Koin pack can be started', !!c5.reference && c5.http === 200, c5);
  const rh = []; for (let i = 0; i < 3; i++) { const r = await fetch(API + '/v1/koins/rates', { headers: { Origin: 'http://127.0.0.1:5000' } }); rh.push([r.headers.get('access-control-allow-origin'), Object.keys((await r.json()).rates || {}).length]); await sleep(300); }
  ok('currency rates keep their CORS header when they come from the kept copy', rh.every(([o, n]) => o && n > 1), rh);
  ok('bought Koins can be sent as a gift', (await api('/v1/koins/gift', { to: wb.koruId, amount: 50, request: rq() }, a)).http === 200);
  ok('they can be spent in the shop (free Koins go first)', (await api('/v1/koins/buy', { item: 'theme.neon-rain', request: rq() }, a)).http === 200);
  // ---- refunds, disputes, the finance team, the nightly check ----
  const fin = await login(890010, ['finance']), plain = await login(890011);
  ok('only the finance team sees payments', (await api('/v1/koins/staff/payments', undefined, plain)).http === 403 && (await api('/v1/koins/staff/payments', undefined, fin)).payments?.length > 0);
  const wa0 = (await api('/v1/koins/wallet', undefined, a)).wallet;
  ok('a refund webhook needs Paystack\'s signature', (await hook({ event: 'refund.processed', data: { transaction_reference: c4.reference } }, 'sk_test_wrong')).http === 401);
  await hook({ event: 'refund.processed', data: { transaction_reference: c4.reference } });
  const wa1 = (await api('/v1/koins/wallet', undefined, a)).wallet;
  ok('a refund takes the payment\'s Koins back (only what\'s still there)', wa1.bought === Math.max(0, wa0.bought - 500) && wa1.bought < wa0.bought, [wa0, wa1]);
  await hook({ event: 'refund.processed', data: { transaction_reference: c4.reference } });
  ok('…only once', (await api('/v1/koins/wallet', undefined, a)).wallet.bought === wa1.bought);
  const pl = await api('/v1/koins/staff/payments?q=' + c4.reference, undefined, fin);
  ok('the payment shows as taken back, and what was short is listed', pl.payments[0]?.status === 'refunded' && (wa0.bought >= 500 || pl.problems.some(x => x.reference === c4.reference && x.short === 500 - wa0.bought)), pl);
  // a dispute on c6's payment (50 bought), after 30 of them were corrected away: 20 taken, 30 short
  ok('a correction needs a reason', (await api('/v1/koins/staff/correction', { to: (await api('/v1/koins/wallet', undefined, c6)).koruId, pot: 'bought', amount: -30 }, fin)).http === 400);
  const kid6 = (await api('/v1/koins/wallet', undefined, c6)).koruId;
  const cor = await api('/v1/koins/staff/correction', { to: kid6, pot: 'bought', amount: -30, note: 'test' }, fin);
  ok('the finance team can take Koins back with a reason', cor.ok && cor.wallet.bought === 20 && cor.record.kind === 'correction', cor);
  ok('…but adding sendable Koins needs a lead', (await api('/v1/koins/staff/correction', { to: kid6, pot: 'earned', amount: 10, note: 'x' }, fin)).http === 403 && (await api('/v1/koins/staff/correction', { to: kid6, pot: 'promo', amount: 10, note: 'x' }, fin)).ok);
  await hook({ event: 'charge.dispute.create', data: { transaction: { reference: p6.reference } } });
  ok('a dispute takes back what\'s left of that payment', (await api('/v1/koins/wallet', undefined, c6)).wallet.bought === 0);
  // the nightly check finds a payment Paystack confirmed that nobody checked
  // (opening the wallet would settle it too, so only the finance list is looked at here)
  const a7 = await login(890012, ['lead']); await api('/v1/koins/wallet', undefined, a7);
  const c7 = await api('/v1/koins/pay', { pack: 'pack.50', email: 'buyer@example.com' }, a7); verify.set(c7.reference, { status: 'success' });
  const st7 = async () => (await api('/v1/koins/staff/payments?q=' + c7.reference, undefined, fin)).payments[0]?.status;
  const was7 = await st7();
  const sch = await fetch(API + '/__scheduled?cron=17+2+*+*+*'); for (let i = 0; i < 40 && (await st7()) !== 'paid'; i++) await sleep(250);   // it runs in the background
  ok('the nightly check settles a payment the app never checked', was7 === 'pending' && sch.ok && (await st7()) === 'paid' && (await api('/v1/koins/wallet', undefined, a7)).wallet.bought === 50, [was7, sch.status]);
  const ck = await api('/v1/koins/staff/payments', undefined, fin);
  ok('…and its result is shown: our payments and the ledger agree', ck.checks[0]?.ok === true && !ck.checks[0].mismatch, ck.checks);
} catch (e) { ok('the tests ran', false, e.stack); }
stop(); console.log(`${results.filter(Boolean).length} of ${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
