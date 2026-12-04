// Money checks (Koru-plans/10): the nightly check that our records and Paystack agree, and the finance team's tools.
// - Every night: payments still waiting are checked with Paystack, Paystack's successful payments of the last two days are
//   matched to ours (a missed webhook is settled), and the Koins bought by card are added up against the ledger.
// - The finance role (or a lead) can see payments, run the check, take Koins back for a refund done in Paystack's
//   dashboard, and make a logged correction. Every one of these is in the ledger and the audit log for good.
import { json, err, clean } from './util.js';
import { walletOf, moveStmts, why, view, row } from './koins.js';
import { payMode, paystack, settle, clawback } from './pay.js';

const DAY = 864e5;
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;

export async function nightly(env, audit) {
  const out = { at: Date.now(), mode: payMode(env), settled: 0, found: 0, mismatch: null, errors: 0 };
  if (!out.mode) return out;
  // 1. still waiting: ask Paystack (older than 10 minutes, newer than 3 days)
  const waiting = await all(env, "SELECT reference FROM koin_payments WHERE status = 'pending' AND created < ? AND created > ? LIMIT 200", out.at - 600e3, out.at - 3 * DAY);
  for (const r of waiting) { try { if ((await settle(env, r.reference, audit)).paid) out.settled++; } catch { out.errors++; } }
  // 2. Paystack's successful payments we haven't counted
  try {
    const list = await paystack(env, `/transaction?status=success&perPage=100&from=${new Date(out.at - 2 * DAY).toISOString()}`);
    for (const t of Array.isArray(list) ? list : []) {
      if (!/^KRP_[A-Z0-9]{16}$/.test(t.reference || '')) continue;
      const p = await one(env, 'SELECT status FROM koin_payments WHERE reference = ?', t.reference);
      if (p && p.status !== 'paid' && p.status !== 'refunded') { try { if ((await settle(env, t.reference, audit)).paid) out.found++; } catch { out.errors++; } }
    }
  } catch { out.errors++; }
  // 3. Koins bought by card == the ledger's card rows (minus what was taken back)
  const paid = (await one(env, "SELECT COALESCE(SUM(koins), 0) AS n FROM koin_payments WHERE status IN ('paid', 'refunded') AND (mode = 'live' OR ? = 'dev')", env.ENVIRONMENT || '')).n;
  const led = (await one(env, "SELECT COALESCE(SUM(l.bought), 0) AS n FROM koin_ledger l JOIN koin_payments p ON l.request = 'pay_' || p.reference WHERE l.kind = 'buy' AND (p.mode = 'live' OR ? = 'dev')", env.ENVIRONMENT || '')).n;
  if (paid !== led) out.mismatch = { payments: paid, ledger: led };
  await audit(env, null, out.mismatch ? 'koins.check.mismatch' : 'koins.check', 'nightly', out);
  return out;
}

const isFinance = me => /\b(finance|lead|admin)\b/.test(me?.roles || '');

// signed in, under /koins/staff/ (finance)
export async function finance({ env, req, path, M, me, url, h }) {
  if (!path.startsWith('/koins/staff/') || path === '/koins/staff/grant') return null;
  if (!isFinance(me)) return err(403, 'Only the finance team can do that.');
  const body = async () => { try { return await req.json(); } catch { return {}; } };
  const who = async to => /^KR-/.test(String(to)) ? one(env, 'SELECT id, koru_id FROM users WHERE koru_id = ?', String(to).toUpperCase()) : null;

  if (path === '/koins/staff/payments' && M === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim().toUpperCase(), status = url.searchParams.get('status');
    const rows = await all(env, `SELECT p.reference, p.mode, p.pack, p.koins, p.amount, p.currency, p.usd, p.status, p.created, p.paid_at, u.koru_id FROM koin_payments p LEFT JOIN users u ON u.id = p.user_id
      WHERE (?1 = '' OR p.reference = ?1 OR u.koru_id = ?1) AND (?2 = '' OR p.status = ?2) ORDER BY p.created DESC LIMIT 100`, q, ['pending', 'paid', 'failed', 'refunded'].includes(status) ? status : '');
    const sums = await one(env, "SELECT COUNT(*) AS n, COALESCE(SUM(koins), 0) AS koins, COALESCE(SUM(amount), 0) AS amount FROM koin_payments WHERE status = 'paid' AND mode = 'live'");
    const checks = await all(env, "SELECT action, data, at FROM audit_log WHERE action IN ('koins.check', 'koins.check.mismatch') ORDER BY at DESC LIMIT 7");
    const short = await all(env, "SELECT target, data, at FROM audit_log WHERE action IN ('koins.pay.back.short', 'koins.pay.mismatch') ORDER BY at DESC LIMIT 20");
    return json({ payments: rows, live: sums, checks: checks.map(c => ({ ok: c.action === 'koins.check', at: c.at, ...JSON.parse(c.data || '{}') })), problems: short.map(s => ({ reference: s.target, at: s.at, ...JSON.parse(s.data || '{}') })) }, 200, { 'Cache-Control': 'no-store' });
  }
  if (path === '/koins/staff/check' && M === 'POST') return json(await nightly(env, h.audit));
  if (path === '/koins/staff/settle' && M === 'POST') { const b = await body(); const r = await settle(env, String(b.reference || ''), h.audit).catch(e => ({ error: e.message })); return r.error ? err(409, r.error) : json(r); }
  // a refund made in Paystack's dashboard (its webhook does this too; this is for when it didn't arrive)
  if (path === '/koins/staff/refund' && M === 'POST') {
    const b = await body(); const r = await clawback(env, String(b.reference || ''), 'refund', h.audit, me.id);
    return r.error ? err(409, r.error) : json(r);
  }
  // a correction: add or take Koins in one pot, with a reason, logged for good
  if (path === '/koins/staff/correction' && M === 'POST') {
    const b = await body(), u = await who(b.to), pot = ['promo', 'earned', 'bought'].includes(b.pot) ? b.pot : null, n = Number(b.amount), note = clean(b.note, 200).trim();
    if (!u) return err(404, 'No one has that Koru ID.');
    if (!pot) return err(400, 'Pick which Koins: free, earned or bought.');
    if (!(Number.isInteger(n) && n !== 0 && Math.abs(n) <= 1_000_000)) return err(400, 'Give a whole number, plus to add or minus to take.');
    if (!note) return err(400, 'Say why.');
    if (u.id === me.id && !/\blead\b/.test(me.roles || '')) return err(403, 'Someone else on the team has to correct your own wallet.');
    if (n > 0 && pot !== 'promo' && !/\b(lead|admin)\b/.test(me.roles || '')) return err(403, 'Only a lead can add earned or bought Koins (they can be sent on). Add free Koins, or ask a lead.');
    await walletOf(env, u.id);
    const m = moveStmts(env, u.id, { kind: 'correction', [pot]: n, note: 'Correction by the Koru team: ' + note, by: me.id });
    try { await env.DB.batch(m.stmts); } catch (e) { if (why(e) === 'short') return err(409, 'They don\'t have that many of those Koins.'); throw e; }
    await h.audit(env, me.id, 'koins.correction', u.id, { pot, amount: n, note, record: m.id });
    return json({ ok: true, record: row(await one(env, 'SELECT * FROM koin_ledger WHERE id = ?', m.id)), wallet: view(await walletOf(env, u.id)) });
  }
  return null;
}
