// Buying Koins (Koru-plans/10 and 11). Paystack for now: any method the business has on (card, bank transfer, USSD...), charged in Naira (a Nigerian
// Paystack account charges in NGN; a card from elsewhere is converted by the buyer's bank). Only this file talks to the
// payment provider, so Flutterwave could replace Paystack later without touching the wallet.
// The rule: Koins are added only when Paystack itself says the payment succeeded for the exact amount and currency
// (its signed webhook, or our own check with Paystack's API), and each payment can add Koins once (ledger request id).
import { json, err, rand } from './util.js';
import { walletOf, moveStmts, why, view, row, rates, isOwner } from './koins.js';

// What can be bought. Prices are set in dollars; the Naira amount is worked out at today's rate when checkout starts.
export const PACKS = {
  'pack.50': { koins: 50, usd: 5 },
  'pack.100': { koins: 100, usd: 10 },
  'pack.250': { koins: 250, usd: 25 },
  'pack.500': { koins: 500, usd: 50 }
};
const MARKUP = 1;               // no markup: Paystack's card fee is paid by the buyer on top, at checkout (the owner's choice, 4 December 2026)
const DAY_KOINS = Infinity;     // no daily cap for now (owner, 2026-12-04); set a number (e.g. 1000) to bring it back
const HOUR_STARTS = 10;         // checkouts started per hour
const DAY = 864e5;
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const st = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);

export { paystack };
export const payMode = env => /^sk_live_/.test(env.PAYSTACK_SECRET || '') ? 'live' : /^sk_test_/.test(env.PAYSTACK_SECRET || '') ? 'test' : null;
// With a test key, Paystack's free test cards "pay", so only team leads can use it (to try the whole flow on the live server).
const lead = me => /\b(lead|admin)\b/.test(me?.roles || '');
const modeFor = (env, me) => { const m = payMode(env); return m === 'test' && !lead(me) ? null : m; };
const API = env => env.PAYSTACK_API || 'https://api.paystack.co';
async function paystack(env, path, body) {
  const r = await fetch(API(env) + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + env.PAYSTACK_SECRET, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.status) throw Object.assign(new Error(j.message || 'Paystack didn\'t answer.'), { status: 502 });
  return j.data;
}

// When a checkout won't start: what Paystack says about this key, to tell a wrong key from a setting (audit 'koins.pay.diag',
// at most once an hour). Which key (its last 4 characters only), whether its business has any transactions and which
// currencies, and whether a checkout starts without the card-only limit, or for a small amount. The two test checkouts are
// never paid: Paystack lists them as abandoned.
async function payDiag(env, email, amount) {
  const raw = async (path, body) => { const r = await fetch(API(env) + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + env.PAYSTACK_SECRET, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({})); return { ok: r.ok && !!j.status, said: String(j.message || r.status).slice(0, 120), j }; };
  const tx = await raw('/transaction?perPage=1'), bal = await raw('/balance');
  const anyWay = await raw('/transaction/initialize', { email, amount, currency: 'NGN', reference: 'KRPDIAG_A' + rand(10).toUpperCase() });
  const small = await raw('/transaction/initialize', { email, amount: 10000, currency: 'NGN', channels: ['card'], reference: 'KRPDIAG_S' + rand(10).toUpperCase() });
  return { key: String(env.PAYSTACK_SECRET || '').slice(0, 8) + '…' + String(env.PAYSTACK_SECRET || '').slice(-4), transactions: tx.ok ? tx.j.meta?.total ?? null : tx.said,
    currencies: bal.ok ? (bal.j.data || []).map(b => b.currency) : bal.said, withoutCardOnly: anyWay.ok ? 'started' : anyWay.said, card100Naira: small.ok ? 'started' : small.said };
}

// what each pack costs in Naira today: the dollar price at today's rate, rounded up to ₦50 (Paystack adds its fee at checkout)
export async function packPrices(env, ctx) {
  const r = await (await rates(env, ctx)).json().catch(() => ({}));
  const ngn = r?.rates?.NGN || Number(env.NGN_RATE) || 0;
  if (!ngn) return null;
  return Object.entries(PACKS).map(([id, p]) => ({ id, ...p, ngn: Math.ceil(p.usd * ngn * MARKUP / 50) * 50 }));
}

const HOW = { card: 'card', bank_transfer: 'bank transfer', bank: 'bank', ussd: 'USSD', qr: 'QR', mobile_money: 'mobile money', apple_pay: 'Apple Pay', payattitude: 'Payattitude' };
// Add the Koins for a payment, after checking with Paystack. Safe to call any number of times.
export async function settle(env, reference, audit) {
  const pay = await one(env, 'SELECT * FROM koin_payments WHERE reference = ?', reference);
  if (!pay) return { error: 'No such payment.' };
  if (pay.status === 'paid') return { paid: true, again: true, koins: pay.koins };
  if (pay.status !== 'pending') return { status: pay.status };
  const d = await paystack(env, '/transaction/verify/' + encodeURIComponent(reference));
  if (d.status !== 'success') {
    if (['failed', 'reversed'].includes(d.status)) await st(env, "UPDATE koin_payments SET status = 'failed' WHERE reference = ? AND status = 'pending'", reference).run();
    return { status: d.status || 'pending' };
  }
  // With "pass charges to customers" on in Paystack, the buyer pays the card fee on top: amount is then more than the
  // price, and requested_amount is the price. Either way the price itself must have been paid in full, in the same currency.
  const asked = Number(d.requested_amount ?? d.amount), got = Number(d.amount);
  if (d.reference !== reference || asked !== pay.amount || got < pay.amount || d.currency !== pay.currency) {
    await audit?.(env, pay.user_id, 'koins.pay.mismatch', reference, { paid: d.amount, currency: d.currency, expected: pay.amount });
    return { error: 'The payment didn\'t match. The Koru team has been told.' };
  }
  await walletOf(env, pay.user_id);
  const pot = pay.mode === 'test' && env.ENVIRONMENT !== 'dev' ? 'promo' : 'bought';   // a test card's Koins are free Koins (can't be sent on)
  const t = Date.now(), m = moveStmts(env, pay.user_id, { kind: 'buy', [pot]: pay.koins, note: `Bought ${pay.koins} Koins (${HOW[d.channel] || d.channel || 'Paystack'}, ${pay.currency} ${(pay.amount / 100).toLocaleString('en-US')})`, ref: reference, request: 'pay_' + reference });
  m.stmts.push(st(env, "UPDATE koin_payments SET status = 'paid', paid_at = ?, record = ? WHERE reference = ?", t, m.id, reference));
  try { await env.DB.batch(m.stmts); }
  catch (e) { if (why(e) === 'again') return { paid: true, again: true, koins: pay.koins }; throw e; }
  await audit?.(env, pay.user_id, 'koins.pay', reference, { koins: pay.koins, amount: pay.amount, currency: pay.currency, mode: pay.mode, record: m.id });
  return { paid: true, koins: pay.koins, record: m.id };
}

// A card payment was refunded or disputed: take its Koins back. Only Koins still in the bought pot can be taken (spent ones
// are gone, and balances never go below zero); anything short is logged for the finance team. Safe to call any number of times.
export async function clawback(env, reference, why_, audit, by = null) {
  const pay = await one(env, 'SELECT * FROM koin_payments WHERE reference = ?', reference);
  if (!pay) return { error: 'No such payment.' };
  if (pay.status === 'refunded') return { again: true };
  if (pay.status !== 'paid') { await st(env, "UPDATE koin_payments SET status = 'refunded' WHERE reference = ? AND status != 'paid'", reference).run(); return { taken: 0, short: 0 }; }
  for (let tries = 0; tries < 2; tries++) {
    const pot = pay.mode === 'test' && env.ENVIRONMENT !== 'dev' ? 'promo' : 'bought';
    const w = await walletOf(env, pay.user_id), take = Math.min(w[pot], pay.koins), short = pay.koins - take;
    const m = moveStmts(env, pay.user_id, { kind: 'refund', [pot]: -take, ref: reference, request: 'back_' + reference, by,
      note: `Card payment ${why_ === 'dispute' ? 'disputed' : 'refunded'}: ${take} Koins taken back` + (short ? ` (${short} were already spent)` : '') });
    m.stmts.push(st(env, "UPDATE koin_payments SET status = 'refunded' WHERE reference = ?", reference));
    try { await env.DB.batch(m.stmts); }
    catch (e) { const k = why(e); if (k === 'again') return { again: true }; if (k === 'short' && !tries) continue; throw e; }
    await audit?.(env, by ?? pay.user_id, short ? 'koins.pay.back.short' : 'koins.pay.back', reference, { why: why_, koins: pay.koins, taken: take, short, record: m.id });
    return { taken: take, short, record: m.id };
  }
  return { error: 'Try again.' };
}

// the webhook's signature: HMAC-SHA512 of the exact body with the secret key, in hex
async function signed(env, raw, sig) {
  if (!env.PAYSTACK_SECRET || !sig) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.PAYSTACK_SECRET), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))].map(b => b.toString(16).padStart(2, '0')).join('');
  if (mac.length !== sig.length) return false;
  let diff = 0; for (let i = 0; i < mac.length; i++) diff |= mac.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

// No sign-in: Paystack's webhook, and the page a buyer lands on after paying
export async function payPublic({ env, req, path, M, audit }) {
  if (path === '/pay/paystack' && M === 'POST') {
    const raw = await req.text();
    if (!(await signed(env, raw, req.headers.get('x-paystack-signature')))) return err(401, 'Bad signature');
    let ev = {}; try { ev = JSON.parse(raw); } catch {}
    if (ev.event === 'charge.success' && typeof ev.data?.reference === 'string') await settle(env, ev.data.reference, audit);   // throws -> 500 -> Paystack tries again
    // a refund, or a buyer disputing the charge with their bank: the Koins that payment added come back out
    if (['refund.processed', 'charge.dispute.create'].includes(ev.event)) {
      const ref = ev.data?.transaction_reference || ev.data?.transaction?.reference || ev.data?.reference;
      if (typeof ref === 'string') await clawback(env, ref, ev.event === 'refund.processed' ? 'refund' : 'dispute', audit);
    }
    return json({ ok: true });
  }
  if (path === '/pay/done' && M === 'GET') {
    return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Koru</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0820;color:#fff;font:16px system-ui,sans-serif;text-align:center">
<div><h1 style="font-weight:700">Thanks!</h1><p>Your payment is being checked. Go back to Koru: your Koins show up in your wallet in a moment.</p></div></body>`,
      { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" } });
  }
  return null;
}

// Signed in
export async function pay({ env, req, path, M, me, url, ctx, audit }) {
  const body = async () => { try { return await req.json(); } catch { return {}; } };
  if (path === '/koins/packs' && M === 'GET') {
    const mode = modeFor(env, me);
    return json({ mode, currency: 'NGN', provider: mode ? 'Paystack' : null, packs: mode ? await packPrices(env, ctx) : Object.entries(PACKS).map(([id, p]) => ({ id, ...p })) }, 200, { 'Cache-Control': 'no-store' });
  }
  if (path === '/koins/pay' && M === 'POST') {
    const mode = modeFor(env, me); if (!mode) return err(503, 'Buying Koins isn\'t open yet.');
    const b = await body(), p = PACKS[b.pack], email = String(b.email || '').trim();
    if (!p) return err(400, 'Pick a pack.');
    if (!/^[^\s@]{1,64}@[^\s@]{1,100}\.[a-z]{2,24}$/i.test(email) || email.length > 120) return err(400, 'Type the email Paystack should send the receipt to.');
    const t = Date.now();
    const bought = (await one(env, "SELECT COALESCE(SUM(koins), 0) AS n FROM koin_payments WHERE user_id = ? AND status = 'paid' AND paid_at > ?", me.id, t - DAY)).n;
    if (bought + p.koins > DAY_KOINS) return err(429, `You can buy up to ${DAY_KOINS} Koins a day. Try a smaller pack, or tomorrow.`);
    if (!isOwner(me) && (await one(env, 'SELECT COUNT(*) AS n FROM koin_payments WHERE user_id = ? AND created > ?', me.id, t - 3600e3)).n >= HOUR_STARTS) return err(429, 'Too many checkouts started. Try again in an hour.');
    const prices = await packPrices(env); const price = prices?.find(x => x.id === b.pack);
    if (!price) return err(503, 'Prices aren\'t available right now. Try again in a moment.');
    const reference = 'KRP_' + rand(16).toUpperCase(), amount = price.ngn * 100, origin = url.origin;
    await st(env, 'INSERT INTO koin_payments (reference, mode, user_id, pack, koins, amount, currency, usd, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', reference, mode, me.id, b.pack, p.koins, amount, 'NGN', p.usd, t).run();
    let d; try {
      // every method switched on for the business (card, bank transfer, USSD…): cards aren't active on Koru's Paystack yet (the owner's choice, 5 December 2026)
      d = await paystack(env, '/transaction/initialize', { email, amount, currency: 'NGN', reference, callback_url: origin + '/v1/pay/done',
        metadata: { koru_user: me.id, pack: b.pack, koins: p.koins, custom_fields: [{ display_name: 'Koins', variable_name: 'koins', value: String(p.koins) }] } });
    } catch (e) {
      // Paystack's own reason is kept (audit log) and shown: it's what the owner needs to fix it in the Paystack dashboard
      const said = String(e.message || '').slice(0, 200);
      await st(env, "UPDATE koin_payments SET status = 'failed' WHERE reference = ?", reference).run();
      await audit?.(env, me.id, 'koins.pay.start.failed', reference, { said, mode });
      if (!(await one(env, "SELECT 1 AS x FROM audit_log WHERE action = 'koins.pay.diag' AND at > ?", Date.now() - 3600e3)))
        await audit?.(env, me.id, 'koins.pay.diag', reference, await payDiag(env, email, amount).catch(x => ({ error: String(x.message).slice(0, 120) })));
      return err(502, 'Paystack didn\'t start the payment' + (said ? `: ${said}` : '.') + ' Try again later.');
    }
    return json({ ok: true, reference, url: d.authorization_url, ngn: price.ngn, koins: p.koins, mode });
  }
  if (path === '/koins/pay/check' && M === 'GET') {
    const ref = String(url.searchParams.get('ref') || '');
    const pay = await one(env, 'SELECT user_id FROM koin_payments WHERE reference = ?', ref);
    if (!pay || pay.user_id !== me.id) return err(404, 'Not found');
    const r = await settle(env, ref, audit).catch(e => ({ status: 'pending', note: e.message }));
    return json({ ...r, wallet: view(await walletOf(env, me.id)) }, 200, { 'Cache-Control': 'no-store' });
  }
  return null;
}

// When the wallet opens: look again at your card payments from the last day that Paystack hasn't confirmed to us yet
// (a missed webhook, or the app was closed while waiting). Quiet: problems are left for the next time.
export async function settlePending(env, me, audit) {
  if (!payMode(env)) return;
  const rows = (await env.DB.prepare("SELECT reference FROM koin_payments WHERE user_id = ? AND status = 'pending' AND created > ? ORDER BY created DESC LIMIT 3").bind(me.id, Date.now() - DAY).all()).results;
  for (const r of rows) await settle(env, r.reference, audit).catch(() => {});
}
