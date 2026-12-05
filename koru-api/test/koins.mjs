// Tests for Koins (wallet, records, store, escrow, grants) on a throwaway server on this computer.   node test/koins.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = 'http://127.0.0.1:8871', KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 500)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-koins-'));
let server; const stop = () => { if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); };
const sql = s => { const dir = path.join(tmp, 'v3/d1/miniflare-D1DatabaseObject'), db = fs.readdirSync(dir).filter(x => x.endsWith('.sqlite') && !x.startsWith('metadata')).map(x => new DatabaseSync(path.join(dir, x))).find(d => d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'koin_ledger'").get()); try { return /^SELECT/.test(s) ? db.prepare(s).all() : db.exec(s); } finally { db.close(); } };
async function api(p, body, token) { const r = await fetch(API + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Test-Key': KEY, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return Object.assign(await r.json().catch(() => ({})), { http: r.status }); }
const login = (n, roles) => api('/v1/test/login', { login: 'tester' + n, ...(roles ? { roles } : {}) }).then(r => r.token);
const rq = () => 'req-' + Math.random().toString(36).slice(2, 12);
try {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8871', '--inspector-port', '9271', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--var', 'RATES_API:http://127.0.0.1:1/none', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }

  // public: prices and rates
  const items = await api('/v1/koins/items'); ok('the price list is public and comes from the server', items.http === 200 && items.items.find(x => x.id === 'theme.neon-rain')?.price === 90 && items.perKoin === 0.1, items);
  const rates = await api('/v1/koins/rates'); ok('currency rates: still answers (in dollars) when the rate source is down', rates.http === 200 && rates.rates.USD === 1 && rates.perKoin === 0.1, rates);
  ok('the wallet needs a sign-in', (await api('/v1/koins/wallet')).http === 401);

  const a = await login(880001), b = await login(880002), lead = await login(880003, ['lead']);
  const w = await api('/v1/koins/wallet', null, a);
  ok('first open: the 25-Koin welcome bonus', w.http === 200 && w.wallet.balance === 25 && w.wallet.promo === 25 && w.bonus === 25 && w.records[0].kind === 'bonus' && w.records[0].balance === 25, w);
  const w2 = await api('/v1/koins/wallet', null, a); ok('…only once', w2.wallet.balance === 25 && w2.bonus === 0 && w2.records.filter(r => r.kind === 'bonus').length === 1, w2);

  // buying
  const tooMuch = await api('/v1/koins/buy', { item: 'theme.neon-rain', request: rq() }, a); ok('not enough Koins: refused, nothing taken', tooMuch.http === 402 && (await api('/v1/koins/wallet', null, a)).wallet.balance === 25, tooMuch);
  ok('something not in the store is refused', (await api('/v1/koins/buy', { item: 'theme.free-stuff', request: rq() }, a)).http === 400);
  ok('a buy without a one-time request id is refused', (await api('/v1/koins/buy', { item: 'frame.gold' }, a)).http === 400);
  const r1 = rq(), buy = await api('/v1/koins/buy', { item: 'frame.gold', request: r1 }, a);
  ok('buy a frame: 15 Koins, owned, a record with the balance after', buy.http === 200 && buy.wallet.balance === 10 && buy.owned['frame.gold'] === 1 && buy.record.amount === -15 && buy.record.balance === 10 && buy.record.itemName === 'Gold frame', buy);
  const again = await api('/v1/koins/buy', { item: 'frame.gold', request: r1 }, a); ok('the same request again (a retry): counted once', again.http === 200 && again.again === true && again.wallet.balance === 10, again);
  ok('buying something you already own is refused', (await api('/v1/koins/buy', { item: 'frame.gold', request: rq() }, a)).http === 409);
  ok('the app can\'t send its own price', (await api('/v1/koins/buy', { item: 'name.fire', price: 1, request: rq() }, a)).http === 402);

  // a lead's grant
  ok('only a lead can give Koins', (await api('/v1/koins/staff/grant', { to: 9e9 + 880001, amount: 100, note: 'x' }, b)).http === 403);
  ok('a grant needs a reason', (await api('/v1/koins/staff/grant', { to: 9e9 + 880001, amount: 100 }, lead)).http === 400);
  ok('a grant over the limit is refused', (await api('/v1/koins/staff/grant', { to: 9e9 + 880001, amount: 1_000_000_000_001, note: 'too much' }, lead)).http === 400);
  const g = await api('/v1/koins/staff/grant', { to: 9e9 + 880001, amount: 999_999_999, note: 'Owner test grant' }, lead);
  const wg = await api('/v1/koins/wallet', null, a);
  ok('a lead gives 999,999,999 Koins: in the wallet, recorded with who gave them', g.http === 200 && wg.wallet.balance === 1_000_000_009 && wg.records[0].kind === 'grant' && wg.records[0].by === 9e9 + 880003 && wg.records[0].note === 'Owner test grant', wg.records[0]);
  ok('…and in the audit log', sql("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'koins.grant'")[0].n === 1);

  // spending at the same moment, many times: never more than the balance
  const c = await login(880004); await api('/v1/koins/wallet', null, c);   // 25 Koins
  const race = await Promise.all(['frame.sakura', 'name.shimmer', 'name.fire', 'frame.neon'].map(item => api('/v1/koins/buy', { item, request: rq() }, c)));
  const wc = await api('/v1/koins/wallet', null, c), spent = race.filter(x => x.http === 200).length;
  ok('four buys at once with 25 Koins: only what fits goes through, balance never below zero', wc.wallet.balance >= 0 && wc.wallet.balance === 25 - race.filter(x => x.http === 200).reduce((s, x) => s - x.record.amount, 0) && spent >= 1 && spent <= 2, race.map(x => x.http));
  const sumC = sql(`SELECT SUM(promo + earned + bought) AS s FROM koin_ledger WHERE user_id = ${9e9 + 880004}`)[0].s;
  ok('the ledger adds up to the balance', sumC === wc.wallet.balance, [sumC, wc.wallet]);

  // bundle, streak restores
  const bun = await api('/v1/koins/buy', { item: 'bundle.themes', request: rq() }, a);
  ok('the theme bundle gives all three themes', bun.http === 200 && ['theme.sakura-night', 'theme.neon-rain', 'theme.golden-hour'].every(t => bun.owned[t] === 1), bun.owned);
  ok('a single theme you got in the bundle can\'t be bought again', (await api('/v1/koins/buy', { item: 'theme.neon-rain', request: rq() }, a)).http === 409);
  await api('/v1/koins/buy', { item: 'restore', request: rq() }, a); const rs = await api('/v1/koins/buy', { item: 'restore', request: rq() }, a);
  ok('streak restores stack up', rs.http === 200 && rs.owned.restore === 2, rs.owned);
  const u1 = await api('/v1/koins/use', { item: 'restore' }, a); await api('/v1/koins/use', { item: 'restore' }, a); const u3 = await api('/v1/koins/use', { item: 'restore' }, a);
  ok('using one counts down, and none left is refused', u1.http === 200 && u1.owned.restore === 1 && u3.http === 409, [u1, u3]);
  ok('you can\'t "use" a theme', (await api('/v1/koins/use', { item: 'theme.neon-rain' }, a)).http === 400);

  // premium theme files only for owners
  const th = await api('/v1/koins/theme/theme.neon-rain', null, a); ok('a premium theme is sent to its owner', th.http === 200 && th.theme.colors.accent[0] === '#2ef2ff' && th.theme.fx === 'rain', th);
  ok('…and not to anyone else', (await api('/v1/koins/theme/theme.neon-rain', null, b)).http === 403);

  // the look others see
  ok('you can\'t show a frame you don\'t own', (await api('/v1/koins/look', { frame: 'frame.aurora' }, a)).http === 403);
  ok('or something of the wrong kind', (await api('/v1/koins/look', { frame: 'name.fire' }, a)).http === 403);
  const lk = await api('/v1/koins/look', { frame: 'frame.gold', theme: 'theme.neon-rain' }, a); ok('show your gold frame and Neon Rain', lk.http === 200 && lk.look.frame === 'frame.gold' && lk.look.theme === 'theme.neon-rain', lk);
  const prof = await api('/v1/users/' + (9e9 + 880001) + '/profile', null, b); ok('others see it on your profile', JSON.stringify(prof).includes('frame.gold') && JSON.stringify(prof).includes('theme.neon-rain'), prof);
  ok('the profile route can\'t set a look', (await api('/v1/me/profile', { look: { frame: 'frame.aurora' } }, b)).http === 200 && !JSON.stringify(await api('/v1/me', null, b)).includes('frame.aurora'));
  const off = await api('/v1/koins/look', { frame: null }, a); ok('take the frame off', off.http === 200 && !off.look.frame && off.look.theme === 'theme.neon-rain', off);

  // escrow
  await api('/v1/koins/wallet', null, b);   // b has 25
  const hb = await api('/v1/koins/test/hold', { payee: 9e9 + 880001, amount: 20, ref: 'order-1', request: rq() }, b);
  const wb = await api('/v1/koins/wallet', null, b);
  ok('escrow: 20 Koins held from the buyer, not spendable', hb.http === 200 && wb.wallet.balance === 5 && wb.wallet.held === 20 && wb.records[0].kind === 'hold', [hb, wb.wallet]);
  ok('more than you have can\'t be held', (await api('/v1/koins/test/hold', { payee: 9e9 + 880001, amount: 50, request: rq() }, b)).http === 402);
  ok('you can\'t pay yourself', (await api('/v1/koins/test/hold', { payee: 9e9 + 880002, amount: 1, request: rq() }, b)).http === 400);
  const before = (await api('/v1/koins/wallet', null, a)).wallet;
  const rel = await api('/v1/koins/test/release', { hold: hb.hold }, b);
  const afterA = (await api('/v1/koins/wallet', null, a)).wallet, afterB = (await api('/v1/koins/wallet', null, b)).wallet;
  ok('released: the seller gets 18 (Koru\'s 10% fee is 2), the buyer\'s hold is gone', rel.http === 200 && rel.fee === 2 && afterA.balance === before.balance + 18 && afterB.held === 0 && afterB.balance === 5, [rel, afterA, afterB]);
  ok('the buyer\'s free Koins reach the seller as free Koins (never cashed out)', afterA.promo === before.promo + 18 && afterA.earned === before.earned, [before, afterA]);
  ok('a released order can\'t be released or refunded again', (await api('/v1/koins/test/release', { hold: hb.hold }, b)).http === 409 && (await api('/v1/koins/test/refund', { hold: hb.hold }, b)).http === 409);
  const h2 = await api('/v1/koins/test/hold', { payee: 9e9 + 880001, amount: 5, ref: 'order-2', request: rq() }, b);
  const both = await Promise.all([api('/v1/koins/test/refund', { hold: h2.hold }, b), api('/v1/koins/test/release', { hold: h2.hold }, b)]);
  const wb2 = (await api('/v1/koins/wallet', null, b)).wallet;
  ok('refund and release at the same moment: only one happens', both.filter(x => x.http === 200).length === 1 && wb2.held === 0, [both.map(x => x.http), wb2]);

  { // gifts: anyone can send to a Koru ID; only bought or earned Koins, within daily limits; they arrive as free Koins
  const buyFor = (n, k) => { const uid = 9e9 + n; sql(`INSERT INTO koin_ledger (id, user_id, kind, bought, balance, note, created) SELECT 'KTEST${n}', ${uid}, 'buy', ${k}, promo + earned + bought + ${k}, 'Test purchase', ${Date.now()} FROM koin_wallets WHERE user_id = ${uid}`); sql(`UPDATE koin_wallets SET bought = bought + ${k} WHERE user_id = ${uid}`); };
  const c = await login(880004), d = await login(880005), wc = await api('/v1/koins/wallet', null, c), wd = await api('/v1/koins/wallet', null, d);
  ok('everyone has a Koru ID for getting gifts, and sees the limits', /^KR-\w{4}-\w{4}$/.test(wc.koruId) && /^KR-/.test(wd.koruId) && wc.gifts.max === 500 && wc.gifts.left === 1000 && wc.wallet.sendable === 0, wc);
  ok('free Koins (the welcome gift) can\'t be sent', (await api('/v1/koins/gift', { to: wd.koruId, amount: 5, request: rq() }, c)).http === 402);
  buyFor(880004, 3000);
  const chk = await api('/v1/koins/gift/check', { to: wd.koruId.toLowerCase() }, c);
  ok('check a Koru ID first: their name, nothing private', chk.http === 200 && chk.koruId === wd.koruId && chk.name && !('id' in chk) && !('login' in chk), chk);
  ok('an unknown or malformed Koru ID: no one', (await api('/v1/koins/gift/check', { to: 'KR-ZZZZ-ZZZZ' }, c)).http === 404 && (await api('/v1/koins/gift', { to: 'nope', amount: 5, request: rq() }, c)).http === 404);
  ok('you can\'t send to yourself', (await api('/v1/koins/gift', { to: wc.koruId, amount: 5, request: rq() }, c)).http === 400);
  ok('over 500 at a time is refused', (await api('/v1/koins/gift', { to: wd.koruId, amount: 501, request: rq() }, c)).http === 400);
  ok('no fractions, zero or minus', (await Promise.all([1.5, 0, -5].map(n => api('/v1/koins/gift', { to: wd.koruId, amount: n, request: rq() }, c)))).every(x => x.http === 400));
  ok('a gift needs a one-time request id', (await api('/v1/koins/gift', { to: wd.koruId, amount: 5 }, c)).http === 400);
  const gr = rq(), g1 = await api('/v1/koins/gift', { to: wd.koruId, amount: 300, note: 'Happy birthday', request: gr }, c);
  const wd2 = await api('/v1/koins/wallet', null, d), inRec = wd2.records.find(r => r.kind === 'gift');
  ok('send 300: taken from bought Koins, a record on each side that points at the other', g1.http === 200 && g1.wallet.bought === 2700 && g1.record.amount === -300 && inRec?.amount === 300 && inRec.ref === g1.record.id && /^Gift from .+: Happy birthday$/.test(inRec.note) && /^Gift to /.test(g1.record.note), [g1, inRec]);
  ok('it arrives as free Koins: spendable, not sendable', wd2.wallet.promo === 25 + 300 && wd2.wallet.sendable === 0, wd2.wallet);
  const g1b = await api('/v1/koins/gift', { to: wd.koruId, amount: 300, request: gr }, c);
  ok('the same request again: sent once', g1b.http === 200 && g1b.again === true && (await api('/v1/koins/wallet', null, d)).wallet.promo === 325 && (await api('/v1/koins/wallet', null, c)).wallet.bought === 2700, g1b);
  ok('gifted Koins can\'t be sent on', (await api('/v1/koins/gift', { to: wc.koruId, amount: 10, request: rq() }, d)).http === 402);
  ok('500 more is fine (800 today)', (await api('/v1/koins/gift', { to: wd.koruId, amount: 500, request: rq() }, c)).http === 200);
  const over = await api('/v1/koins/gift', { to: wd.koruId, amount: 300, request: rq() }, c);
  ok('over 1,000 a day: refused, and says how many are left', over.http === 429 && /200 left/.test(over.error), over);
  ok('exactly up to the limit is fine, then nothing more today', (await api('/v1/koins/gift', { to: wd.koruId, amount: 200, request: rq() }, c)).http === 200 && (await api('/v1/koins/gift', { to: wd.koruId, amount: 1, request: rq() }, c)).http === 429 && (await api('/v1/koins/wallet', null, c)).gifts.left === 0);
  // five gifts at the same moment can't get past the daily limit together
  const e = await login(880006), f = await login(880007); await api('/v1/koins/wallet', null, e); const wf = await api('/v1/koins/wallet', null, f); buyFor(880006, 3000);
  const burst = await Promise.all([1, 2, 3, 4, 5].map(() => api('/v1/koins/gift', { to: wf.koruId, amount: 300, request: rq() }, e)));
  const sentE = 3000 - (await api('/v1/koins/wallet', null, e)).wallet.bought, gotF = (await api('/v1/koins/wallet', null, f)).wallet.promo - 25;
  ok('five gifts at once: at most 1,000 go through, and both sides agree', sentE <= 1000 && sentE === gotF && sentE === burst.filter(x => x.http === 200).length * 300, [burst.map(x => x.http), sentE, gotF]);
  // someone can get at most 2,000 gifted Koins a day
  const r = await login(880008), wr = await api('/v1/koins/wallet', null, r), senders = [880009, 880010, 880011];
  for (const n of senders) { const t = await login(n); await api('/v1/koins/wallet', null, t); buyFor(n, 1000); }
  const toks = await Promise.all(senders.map(n => login(n)));
  for (const t of toks.slice(0, 2)) for (let i = 0; i < 2; i++) await api('/v1/koins/gift', { to: wr.koruId, amount: 500, request: rq() }, t);
  const third = await api('/v1/koins/gift', { to: wr.koruId, amount: 1, request: rq() }, toks[2]);
  ok('a person gets at most 2,000 gifted Koins a day', third.http === 429 && (await api('/v1/koins/wallet', null, r)).wallet.promo === 25 + 2000, third);
  // blocked: no gifts either way
  const bl = await login(880012); await api('/v1/koins/wallet', null, bl); buyFor(880012, 100);
  sql(`INSERT INTO blocks (user_id, blocked_id, created) VALUES (${9e9 + 880005}, ${9e9 + 880012}, ${Date.now()})`);
  const blk = await api('/v1/koins/gift', { to: wd.koruId, amount: 10, request: rq() }, bl);
  ok('someone who blocked you can\'t be sent Koins, or even looked up', blk.http === 403 && (await api('/v1/koins/wallet', null, bl)).wallet.bought === 100, blk);
  ok('…the check says no one has that ID', (await api('/v1/koins/gift/check', { to: wd.koruId }, bl)).http === 404);
  }
  { // the custom colour frame: 20 Koins, then any colour, changed whenever
    const u = await login(880013); await api('/v1/koins/wallet', null, u);
    ok('a colour before owning it is refused', (await api('/v1/koins/look', { frameColor: '#ff8800' }, u)).http === 403);
    const b1 = await api('/v1/koins/buy', { item: 'frame.custom', request: rq() }, u);
    ok('it costs 20', b1.http === 200 && b1.wallet.balance === 5 && b1.owned['frame.custom'] === 1, b1);
    const l1 = await api('/v1/koins/look', { frame: 'frame.custom', frameColor: '#FF8800' }, u);
    ok('show it in your colour', l1.http === 200 && l1.look.frame === 'frame.custom' && l1.look.frameColor === '#ff8800', l1);
    const l2 = await api('/v1/koins/look', { frameColor: '#12ab34' }, u);
    ok('change the colour, free', l2.http === 200 && l2.look.frameColor === '#12ab34' && (await api('/v1/koins/wallet', null, u)).wallet.balance === 5, l2);
    ok('only real colours', (await Promise.all(['red', '#12345', 'url(x)', '#1234567', ''].map(c => api('/v1/koins/look', { frameColor: c }, u)))).every(x => x.http === 400));
    const l3 = await api('/v1/koins/look', { frame: null }, u);
    ok('taking the frame off hides the colour too', l3.http === 200 && !l3.look?.frameColor, l3);
  }
  // the ledger can't be changed
  let changed = 'no error'; try { sql('UPDATE koin_ledger SET promo = 999999 WHERE 1'); } catch (e) { changed = e.message; }
  let deleted = 'no error'; try { sql('DELETE FROM koin_ledger'); } catch (e) { deleted = e.message; }
  ok('records can\'t be edited or deleted, even straight in the database', /never change/.test(changed) && /never deleted/.test(deleted), [changed, deleted]);
  const totals = sql('SELECT w.user_id, w.promo + w.earned + w.bought AS bal, (SELECT SUM(promo + earned + bought) FROM koin_ledger l WHERE l.user_id = w.user_id) AS led FROM koin_wallets w');
  ok('every wallet matches its records', totals.every(t => t.bal === t.led), totals);
  const hist = await api('/v1/koins/history?limit=3', null, a), hist2 = await api('/v1/koins/history?limit=50&before=' + hist.records.at(-1).at, null, a);
  ok('history pages back through every record', hist.records.length === 3 && hist.more === true && hist2.records.length >= 3 && !hist2.records.some(r => hist.records.find(x => x.id === r.id)), [hist.records.length, hist2.records.length]);
  // Koru's owner: no limits on gifts, and free Koins can be sent (they arrive as free Koins)
  const own = await login(880090, ['owner', 'lead']), plain = await login(880091), u91 = 9e9 + 880091;
  await api('/v1/koins/wallet', null, plain);
  const og = await api('/v1/koins/staff/grant', { to: 9e9 + 880090, amount: 1_000_000_000_000, note: 'Owner funds' }, own);
  const ow = await api('/v1/koins/wallet', null, own);
  ok('a trillion-Koin grant ("Owner funds")', og.http === 200 && ow.wallet.balance === 1_000_000_000_025 && ow.records.some(r => r.kind === 'grant' && r.note === 'Owner funds' && r.amount === 1_000_000_000_000), [og, ow.wallet]);
  ok('the owner can send all of it, with no gift limits', ow.wallet.sendable === ow.wallet.balance && ow.gifts.owner === true && ow.gifts.left >= 1e12, ow.gifts);
  const kp = (await api('/v1/koins/wallet', null, plain)).koruId;
  const big = await api('/v1/koins/gift', { to: kp, amount: 5_000_000, note: 'big', request: rq() }, own);
  const big2 = await api('/v1/koins/gift', { to: kp, amount: 7_000_000, request: rq() }, own);
  const pw = await api('/v1/koins/wallet', null, plain);
  ok('owner gifts of millions of free Koins, twice in a day: they arrive as free Koins', big.http === 200 && big2.http === 200 && pw.wallet.promo === 25 + 12_000_000 && pw.wallet.earned === 0 && pw.wallet.sendable === 0, [big, big2, pw.wallet]);
  const hp = await api('/v1/koins/people', null, own), hq = await api('/v1/koins/people', null, plain);
  ok('History: the people you sent Koins to, with their Koru ID, times and total', hp.http === 200 && hp.sent.length === 1 && hp.sent[0].koruId === kp && hp.sent[0].times === 2 && hp.sent[0].koins === 12_000_000 && hp.sent[0].note === '' && hp.got.length === 0, hp);
  ok('…and who sent you Koins', hq.got.length === 1 && hq.got[0].koruId === ow.koruId && hq.got[0].koins === 12_000_000 && hq.sent.length === 0, hq);
  ok('…everyone else keeps the limits (can’t send free Koins)', (await api('/v1/koins/gift', { to: (await api('/v1/koins/wallet', null, own)).koruId, amount: 10, request: rq() }, plain)).http === 402);
  ok('…and a normal lead can’t send free Koins either', !(await api('/v1/koins/wallet', null, lead)).gifts.owner);
  ok('the server is still healthy', (await api('/health')).ok === true);
} catch (e) { ok('the tests ran', false, e.stack); }
stop(); console.log(`${results.filter(Boolean).length} of ${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
