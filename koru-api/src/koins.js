// Koins (Koru-plans/10-koin-security.md, 11-koin-store-and-prices.md): the wallet, its records, the store, escrow.
// The one rule: the app is never trusted with Koins. Balances, prices and what you own live here; the app only asks
// ("buy item X") and shows the answer. Every change is a ledger row that is never edited (migration 0017), written in the
// same transaction as the balance, and balances can't go below zero, so a spend either happens completely or not at all.
// Real-money buying isn't switched on: Koins come from the sign-up bonus and from grants by a lead.
import { refreshEarned } from './badges.js';
import { tip, tipsFor } from './tips.js';
import { json, err, rand, clean, prof, person, lookExtra } from './util.js';
import { MK_ID, listed, buy as mkBuy, item as mkItem, lookFor, themeOf, picUrl } from './market.js';
import { koruId } from './ids.js';

export const KOIN_USD = 0.10;            // what one Koin costs when bought (for showing its value; not a cash-out promise)
const BONUS = 25;                         // once per account
const MARKET_FEE = 0.10;                  // Koru's share of a released Market order (Market isn't open yet)
const MAX_GRANT = 1_000_000_000_000;   // a lead's grant at most (the owner raised it to a trillion, 5 December 2026)
// Gifts: anyone can send Koins to someone's Koru ID. Only Koins you bought or earned can be sent (free Koins from the
// welcome gift or the team can't, so new accounts can't be farmed and pooled), and they arrive as free Koins: spendable
// in Koru, never sent on or cashed out. Paying for things (Market, services) goes through escrow, not gifts.
export const GIFT = { max: 500, day: 1000, inDay: 2000 };   // per gift, sent per 24 hours, received per 24 hours
// Koru's owner (users.roles has 'owner', set in the database, not in this public code): no Koin limits on gifts, tips or
// checkouts, and free Koins can be sent too (they still arrive as free Koins). The owner asked, 5 December 2026.
export const isOwner = u => /(^| )owner( |$)/.test(u?.roles || '');
const NO_LIMIT = 1e15;
const DAY = 864e5;

// The store. Prices are here, never in the app.
export const ITEMS = {
  'theme.sakura-night': { kind: 'theme', name: 'Sakura Night', price: 80, about: 'Night-pink glass with petals drifting behind everything.' },
  'theme.neon-rain': { kind: 'theme', name: 'Neon Rain', price: 90, about: 'Deep city blue, neon glow and slow rain.' },
  'theme.golden-hour': { kind: 'theme', name: 'Golden Hour', price: 70, about: 'Warm amber light and soft sun rays.' },
  'bundle.themes': { kind: 'bundle', name: 'All three premium themes', price: 180, gives: ['theme.sakura-night', 'theme.neon-rain', 'theme.golden-hour'], about: 'Sakura Night, Neon Rain and Golden Hour together.' },
  'frame.gold': { kind: 'frame', name: 'Gold frame', price: 15, about: 'A gold ring around your picture, in chat and on your profile.' },
  'frame.sakura': { kind: 'frame', name: 'Sakura frame', price: 15, about: 'Pink petals around your picture.' },
  'frame.neon': { kind: 'frame', name: 'Neon frame', price: 20, about: 'A glowing neon ring.' },
  'frame.aurora': { kind: 'frame', name: 'Aurora frame', price: 40, about: 'A slowly turning aurora ring (animated).' },
  'frame.custom': { kind: 'frame', name: 'Custom colour frame', price: 20, color: true, about: 'A ring in any colour you pick. Change the colour whenever you like.' },
  'name.shimmer': { kind: 'name', name: 'Shimmer name', price: 12, about: 'Your name shimmers in chat and on your profile.' },
  'name.fire': { kind: 'name', name: 'Fire name', price: 15, about: 'Your name burns in warm colours.' },
  'name.rainbow': { kind: 'name', name: 'Rainbow name', price: 15, about: 'Your name in slowly moving rainbow colours.' },
  'restore': { kind: 'restore', name: 'Streak restore', price: 25, uses: true, about: 'One more restore for a missed day, on top of the 5 free ones.' }
};

// Premium themes are sent only to accounts that own them (in the Reader's theme format, plus the moving effect).
const BASE = { glass: ['#ffffff', 8], edge: ['#ffffff', 16], shine: ['#ffffff', 22], side: ['#ffffff', 7], card: ['#ffffff', 6] };
const THEMES = {
  'theme.sakura-night': { colors: { ...BASE, bg: ['#12040d', 100], bg2: ['#2a0a20', 100], bg3: ['#3a0f2c', 100], glow1: ['#ff5fa8', 62], glow2: ['#ffb3d1', 40], glow3: ['#9b4dff', 46], accent: ['#ff7ab8', 100], accent2: ['#ffc2dc', 100], text: ['#fff0f7', 100], muted: ['#f3c6dc', 72], badge: ['#ffb3d1', 100] }, accentGlow: 34, coverGlow: 40, transition: 'rise', fx: 'petals' },
  'theme.neon-rain': { colors: { ...BASE, bg: ['#02030f', 100], bg2: ['#071033', 100], bg3: ['#120a3a', 100], glow1: ['#00e5ff', 58], glow2: ['#ff2bd6', 46], glow3: ['#3d5bff', 52], accent: ['#2ef2ff', 100], accent2: ['#ff4fe0', 100], text: ['#eaf6ff', 100], muted: ['#a9c7e8', 72], badge: ['#ff4fe0', 100] }, accentGlow: 46, coverGlow: 52, textGlow: 8, transition: 'zoom', fx: 'rain' },
  'theme.golden-hour': { colors: { ...BASE, bg: ['#160a02', 100], bg2: ['#2e1606', 100], bg3: ['#3d2006', 100], glow1: ['#ffb347', 64], glow2: ['#ff7a3d', 46], glow3: ['#ffd98a', 44], accent: ['#ffb84d', 100], accent2: ['#ffe2a1', 100], text: ['#fff6e8', 100], muted: ['#f0d2a8', 72], badge: ['#ffd98a', 100] }, accentGlow: 30, coverGlow: 36, transition: 'fade', fx: 'rays' }
};

const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const st = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);
const recId = () => 'K' + rand(11).toUpperCase();
const REQ_RE = /^[A-Za-z0-9_-]{8,64}$/;

export async function walletOf(env, uid) {
  await st(env, 'INSERT OR IGNORE INTO koin_wallets (user_id, updated) VALUES (?, ?)', uid, Date.now()).run();
  return one(env, 'SELECT * FROM koin_wallets WHERE user_id = ?', uid);
}
export const view = w => ({ balance: w.promo + w.earned + w.bought, promo: w.promo, earned: w.earned, bought: w.bought, held: w.held, sendable: w.earned + w.bought });
const viewFor = (w, u) => isOwner(u) ? { ...view(w), sendable: w.promo + w.earned + w.bought } : view(w);   // the owner can send any of their Koins
export const row = r => ({ id: r.id, kind: r.kind, amount: r.promo + r.earned + r.bought, promo: r.promo, earned: r.earned, bought: r.bought, balance: r.balance, item: r.item, itemName: ITEMS[r.item]?.name || (r.kind === 'buy' && MK_ID.test(r.item || '') ? r.note : null), ref: r.ref, note: r.note, by: r.by_user && r.by_user !== r.user_id ? r.by_user : null, at: r.created });

// One movement: the balance change and its ledger row, together. `extra` statements run in the same transaction.
// The wallet row must exist first (walletOf): every caller opens it before moving Koins.
export function moveStmts(env, uid, m, extra = []) {
  const t = Date.now(), id = m.id || recId();
  return { id, stmts: [
    st(env, 'UPDATE koin_wallets SET promo = promo + ?, earned = earned + ?, bought = bought + ?, updated = ? WHERE user_id = ?', m.promo || 0, m.earned || 0, m.bought || 0, t, uid),
    st(env, 'INSERT INTO koin_ledger (id, user_id, kind, promo, earned, bought, balance, item, ref, note, by_user, request, created) SELECT ?, ?, ?, ?, ?, ?, promo + earned + bought, ?, ?, ?, ?, ?, ? FROM koin_wallets WHERE user_id = ?',
      id, uid, m.kind, m.promo || 0, m.earned || 0, m.bought || 0, m.item || null, m.ref || null, m.note || null, m.by || null, m.request || null, t, uid),
    ...extra
  ] };
}
// What a D1 failure means for a person
export const why = e => {
  const s = String(e?.message || e);
  if (/CHECK constraint failed/i.test(s) || /NOT NULL constraint failed: koin_wallets/i.test(s)) return 'short';
  if (/koin_ledger\.user_id, koin_ledger\.request|koin_ledger_request|UNIQUE constraint failed: koin_ledger/i.test(s)) return 'again';
  if (/koin_owned/i.test(s)) return 'owned';
  return null;
};
// Take `price` Koins: free Koins first, then earned, then bought (so a later refund or chargeback only touches bought ones)
export const split = (w, price) => { const promo = Math.min(w.promo, price), earned = Math.min(w.earned, price - promo), bought = price - promo - earned; return bought > w.bought ? null : { promo, earned, bought }; };
const earlier = async (env, uid, request) => request ? one(env, 'SELECT * FROM koin_ledger WHERE user_id = ? AND request = ?', uid, request) : null;

// The welcome gift: once per account, after some real use (Koru-plans/11), so new accounts can't be made just to collect it:
// the account is a day old and has read 3 chapters (from its synced stats), or it's 3 days old. Studio-only creators get it too.
export const WELCOME = { days: 1, chapters: 3, anyway: 3 };
export function welcomeWait(me, env, now = Date.now()) {
  if (env?.ENVIRONMENT === 'dev' && env.WELCOME_RULE !== '1') return null;   // the local test server gives it at once (test/welcome.mjs turns the rule on)
  const age = (now - (me.joined || now)) / DAY, read = Number(prof(me).stats?.chapters) || 0;
  if (age >= WELCOME.anyway || (age >= WELCOME.days && read >= WELCOME.chapters)) return null;
  return { chaptersLeft: Math.max(0, WELCOME.chapters - read), at: (me.joined || now) + (read >= WELCOME.chapters ? WELCOME.days : WELCOME.anyway) * DAY };
}
async function bonus(env, me) {
  const uid = me.id;
  await walletOf(env, uid);   // a movement needs the wallet row (moveStmts updates it and reads the new balance from it)
  if (await one(env, "SELECT 1 AS x FROM koin_ledger WHERE user_id = ? AND kind = 'bonus' AND request = 'signup'", uid)) return false;
  if (welcomeWait(me, env)) return false;
  try { await env.DB.batch(moveStmts(env, uid, { kind: 'bonus', promo: BONUS, note: 'Welcome to Koru', request: 'signup' }).stmts); return true; }
  catch (e) { if (why(e) === 'again') return false; throw e; }
}

export async function grant(env, { to, amount, note, by }) {
  await walletOf(env, to);
  const m = moveStmts(env, to, { kind: 'grant', promo: amount, note: clean(note, 140) || 'From the Koru team', by });
  await env.DB.batch(m.stmts);
  return m.id;
}

// Escrow (for Market, later): reserve, then release to the seller (minus Koru's fee) or refund to the buyer.
export async function hold(env, { payer, payee, amount, ref, request }) {
  if (!(Number.isInteger(amount) && amount > 0)) return { error: 'Bad amount' };
  if (payer === payee) return { error: 'You can\'t pay yourself.' };
  for (let tries = 0; tries < 2; tries++) {
    const w = await walletOf(env, payer), s = split(w, amount);
    if (!s) return { error: 'short' };
    const hid = 'H' + rand(11).toUpperCase(), t = Date.now();
    const m = moveStmts(env, payer, { kind: 'hold', promo: -s.promo, earned: -s.earned, bought: -s.bought, ref: hid, note: ref ? 'Held for order ' + ref : 'Held', request }, [
      st(env, 'UPDATE koin_wallets SET held = held + ? WHERE user_id = ?', amount, payer),
      st(env, 'INSERT INTO koin_holds (id, payer, payee, amount, promo, earned, bought, ref, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', hid, payer, payee, amount, s.promo, s.earned, s.bought, ref || null, t)
    ]);
    try { await env.DB.batch(m.stmts); return { hold: hid, record: m.id }; }
    catch (e) { const k = why(e); if (k === 'again') return { again: true }; if (k !== 'short' || tries) return k ? { error: k } : Promise.reject(e); }
  }
  return { error: 'short' };
}
// The first statement only works while the hold is still 'held' (otherwise `held - NULL` breaks the NOT NULL rule and
// the whole transaction stops), so a hold can be released or refunded once, never both.
const guard = (env, h, t) => st(env, "UPDATE koin_wallets SET held = held - (SELECT amount FROM koin_holds WHERE id = ? AND status = 'held'), updated = ? WHERE user_id = ?", h.id, t, h.payer);
export async function release(env, id, by) {
  const h = await one(env, 'SELECT * FROM koin_holds WHERE id = ?', id);
  if (!h || h.status !== 'held') return { error: 'That order is already settled.' };
  await walletOf(env, h.payee);
  const t = Date.now(), fee = Math.round(h.amount * MARKET_FEE);
  // the seller gets the buyer's free Koins as free Koins (never cashed out) and the rest as earned; the fee comes off earned first
  const fromEarned = Math.min(fee, h.earned + h.bought), fromPromo = fee - fromEarned;
  const payer = moveStmts(env, h.payer, { kind: 'release', ref: h.id, note: 'Paid out for order ' + (h.ref || h.id), by });
  const payee = moveStmts(env, h.payee, { kind: 'release', promo: h.promo - fromPromo, earned: h.earned + h.bought - fromEarned, ref: h.id, note: 'Order ' + (h.ref || h.id) + ' approved' + (fee ? ` (Koru's fee: ${fee})` : ''), by });
  try {
    await env.DB.batch([guard(env, h, t), st(env, "UPDATE koin_holds SET status = 'released', fee = ?, settled = ? WHERE id = ?", fee, t, h.id), ...payer.stmts, ...payee.stmts]);
  } catch (e) { if (why(e) === 'short') return { error: 'That order is already settled.' }; throw e; }
  return { fee, paid: h.amount - fee };
}
export async function refund(env, id, by) {
  const h = await one(env, 'SELECT * FROM koin_holds WHERE id = ?', id);
  if (!h || h.status !== 'held') return { error: 'That order is already settled.' };
  const t = Date.now(), m = moveStmts(env, h.payer, { kind: 'refund', promo: h.promo, earned: h.earned, bought: h.bought, ref: h.id, note: 'Order ' + (h.ref || h.id) + ' cancelled: Koins back', by });
  try { await env.DB.batch([guard(env, h, t), st(env, "UPDATE koin_holds SET status = 'refunded', settled = ? WHERE id = ?", t, h.id), ...m.stmts]); }
  catch (e) { if (why(e) === 'short') return { error: 'That order is already settled.' }; throw e; }
  return { refunded: h.amount };
}

// ---------- gifts ----------
const sentSince = (env, uid, t) => one(env, "SELECT COALESCE(-SUM(earned + bought), 0) AS n FROM koin_ledger WHERE user_id = ? AND kind = 'gift' AND (earned + bought) < 0 AND created > ?", uid, t).then(r => r.n);
const gotSince = (env, uid, t) => one(env, "SELECT COALESCE(SUM(promo), 0) AS n FROM koin_ledger WHERE user_id = ? AND kind = 'gift' AND promo > 0 AND created > ?", uid, t).then(r => r.n);
// Breaks the transaction (held + NULL) if this gift took the person over a daily limit, counting the gift itself, so two
// gifts sent at the same moment can't both slip under it.
const limitGuard = (env, uid, sql, limit, t) => st(env, `UPDATE koin_wallets SET held = held + (CASE WHEN (${sql}) <= ? THEN 0 ELSE NULL END) WHERE user_id = ?`, uid, t - DAY, limit, uid);
const SENT_SQL = "SELECT COALESCE(-SUM(earned + bought), 0) FROM koin_ledger WHERE user_id = ? AND kind = 'gift' AND (earned + bought) < 0 AND created > ?";
const GOT_SQL = "SELECT COALESCE(SUM(promo), 0) FROM koin_ledger WHERE user_id = ? AND kind = 'gift' AND promo > 0 AND created > ?";
// bought Koins go first, so a creator keeps the Koins they earned
const giftSplit = (w, n) => { const bought = Math.min(w.bought, n), earned = n - bought; return earned > w.earned ? null : { bought, earned }; };
async function recipient(env, to) {
  const id = String(to || '').toUpperCase().replace(/\s+/g, '');
  if (!/^KR-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(id)) return null;
  return one(env, 'SELECT * FROM users WHERE koru_id = ?', id);
}
export async function gift(env, { from, to, amount, note, request, blocked }) {
  const owner = isOwner(from);
  if (!(Number.isInteger(amount) && amount > 0)) return { error: 'Send a whole number of Koins.' };
  if (!owner && amount > GIFT.max) return { error: `You can send up to ${GIFT.max} Koins at a time.` };
  const u = await recipient(env, to);
  if (!u) return { error: 'No one has that Koru ID.', status: 404 };
  if (u.id === from.id) return { error: 'That\'s your own Koru ID.' };
  if (blocked && await blocked(env, from.id, u.id)) return { error: 'You can\'t send Koins to this person.', status: 403 };
  const prev = await earlier(env, from.id, request); if (prev) return { again: true, record: prev };
  const t0 = Date.now(), sent = await sentSince(env, from.id, t0 - DAY);
  if (!owner && sent + amount > GIFT.day) return { error: `You can send ${GIFT.day} Koins a day. You have ${Math.max(0, GIFT.day - sent)} left today.`, status: 429 };
  if (!owner && await gotSince(env, u.id, t0 - DAY) + amount > GIFT.inDay) return { error: 'This person can\'t get that many gifted Koins today. Try fewer, or tomorrow.', status: 429 };
  await walletOf(env, u.id);
  for (let tries = 0; tries < 2; tries++) {
    const w = await walletOf(env, from.id), s = owner ? split(w, amount) : giftSplit(w, amount);
    if (!s) return { error: w.earned + w.bought ? `You can send ${w.earned + w.bought} Koins: only Koins you bought or earned can be sent.` : 'Only Koins you bought or earned can be sent. Free Koins (the welcome gift and gifts) are for spending.', status: 402 };
    const t = Date.now(), a = person(from), b = person(u), msg = clean(note, 140).trim();
    const out = moveStmts(env, from.id, { kind: 'gift', promo: -(s.promo || 0), earned: -s.earned, bought: -s.bought, note: `Gift to ${b.name}` + (msg ? `: ${msg}` : ''), by: u.id, request });
    const inn = moveStmts(env, u.id, { kind: 'gift', promo: amount, note: `Gift from ${a.name}` + (msg ? `: ${msg}` : ''), by: from.id, ref: out.id });
    try {
      await env.DB.batch([...out.stmts, ...inn.stmts, ...(owner ? [] : [limitGuard(env, from.id, SENT_SQL, GIFT.day, t), limitGuard(env, u.id, GOT_SQL, GIFT.inDay, t)])]);
      return { record: out.id, to: { name: b.name, koruId: u.koru_id } };
    } catch (e) {
      const k = why(e);
      if (k === 'again') { const p = await earlier(env, from.id, request); return { again: true, record: p }; }
      if (k === 'short' && !tries) continue;   // spent or sent at the same moment: look again once
      if (k === 'short') return { error: 'That would go over a daily gift limit, or you don\'t have enough Koins to send.', status: 429 };
      throw e;
    }
  }
}

// Currency: what Koins are worth (at the buying price) in the money someone picks. Rates from open.er-api.com, kept 12 hours.
export async function rates(env, ctx) {
  const cache = caches.default, key = new Request('https://koru-koins/rates-v1');
  const hit = await cache.match(key); if (hit) return json(await hit.json(), 200, { 'Cache-Control': 'public, max-age=3600' });   // the kept copy has no CORS headers: send it through json() like a fresh one
  let j = null;
  try { const r = await fetch(env.RATES_API || 'https://open.er-api.com/v6/latest/USD', { headers: { 'User-Agent': 'koru-api' } }); j = r.ok ? await r.json() : null; } catch {}
  if (!j?.rates?.USD) return json({ base: 'USD', perKoin: KOIN_USD, rates: { USD: 1 }, updated: null, stale: true }, 200, { 'Cache-Control': 'no-store' });
  const out = {}; for (const [c, v] of Object.entries(j.rates)) if (/^[A-Z]{3}$/.test(c) && v > 0) out[c] = v;
  const res = json({ base: 'USD', perKoin: KOIN_USD, rates: out, updated: (j.time_last_update_unix || 0) * 1000 || Date.now(), source: 'open.er-api.com' }, 200, { 'Cache-Control': 'public, max-age=3600' });
  ctx.waitUntil(cache.put(key, new Response(res.clone().body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=43200' } })));
  return res;
}

const LOOK_KINDS = { frame: 'frame', name: 'name', theme: 'theme', badge: 'badge' };
const LOOK_EXTRA = { frame: ['frameImg'], badge: ['badgeImg'], name: ['nameColors', 'nameMove'], theme: [] };   // what a creator item brings along (market.js lookFor)
const okLook = (k, v) => typeof v === 'string' && (ITEMS[v]?.kind === LOOK_KINDS[k] || (MK_ID.test(v) && v.startsWith(LOOK_KINDS[k] + '.')));
const HEX = /^#[0-9a-f]{6}$/i;
export const cleanLook = l => {
  const o = {}; if (!l || typeof l !== 'object') return null;
  for (const k of Object.keys(LOOK_KINDS)) if (okLook(k, l[k])) o[k] = l[k];
  if (o.frame && ITEMS[o.frame]?.color && HEX.test(l.frameColor || '')) o.frameColor = l.frameColor.toLowerCase();   // the custom frame's colour
  lookExtra(l, o);   // creator items: their picture or colours
  return Object.keys(o).length ? o : null;
};

// Public routes (no sign-in): the price list and currency rates
export async function koinsPublic({ env, path, M, ctx, url }) {
  if (path === '/koins/rates' && M === 'GET') return rates(env, ctx);
  if (path === '/koins/items' && M === 'GET') return json({ items: Object.entries(ITEMS).map(([id, x]) => ({ id, ...x })), market: url ? await listed(env, url.origin) : [], perKoin: KOIN_USD }, 200, { 'Cache-Control': 'public, max-age=300' });
  return null;
}

// Signed-in routes
export async function koins({ env, req, path, M, me, url, h }) {
  const body = async () => { try { return await req.json(); } catch { return {}; } };
  const owned = async () => Object.fromEntries((await all(env, 'SELECT item, qty FROM koin_owned WHERE user_id = ?', me.id)).map(r => [r.item, r.qty]));

  if (path === '/koins/wallet' && M === 'GET') {
    await refreshEarned(env, me).catch(() => {});   // a card payment earns the Supporter badge (badges.js)
    const gotBonus = await bonus(env, me), w = await walletOf(env, me.id);
    const given = gotBonus || !!(await one(env, "SELECT 1 AS x FROM koin_ledger WHERE user_id = ? AND kind = 'bonus' AND request = 'signup'", me.id));
    const recent = await all(env, 'SELECT * FROM koin_ledger WHERE user_id = ? ORDER BY created DESC, rowid DESC LIMIT 20', me.id);
    const sent = await sentSince(env, me.id, Date.now() - DAY);
    return json({ wallet: viewFor(w, me), records: recent.map(row), owned: await owned(), look: cleanLook(prof(me).look), perKoin: KOIN_USD, bonus: gotBonus ? BONUS : 0, welcome: given ? null : { koins: BONUS, ...welcomeWait(me, env) },
      koruId: await koruId(env, me), gifts: isOwner(me) ? { max: NO_LIMIT, day: NO_LIMIT, left: NO_LIMIT, owner: true } : { max: GIFT.max, day: GIFT.day, left: Math.max(0, GIFT.day - sent) } }, 200, { 'Cache-Control': 'no-store' });
  }
  // who a Koru ID belongs to, so you can check before sending
  if (path === '/koins/gift/check' && M === 'POST') {
    const b = await body(), u = await recipient(env, b.to);
    if (!u || (await h.blocked?.(env, me.id, u.id))) return err(404, 'No one has that Koru ID.');
    if (u.id === me.id) return err(400, 'That\'s your own Koru ID.');
    const p = person(u); return json({ name: p.name, avatar: p.avatar, koruId: u.koru_id }, 200, { 'Cache-Control': 'no-store' });
  }
  if (path === '/koins/gift' && M === 'POST') {
    const b = await body(), request = typeof b.request === 'string' && REQ_RE.test(b.request) ? b.request : null;
    if (!request) return err(400, 'Bad request');
    const r = await gift(env, { from: me, to: b.to, amount: Number(b.amount), note: b.note, request, blocked: h.blocked });
    if (r.error) return err(r.status || 400, r.error);
    const rec = r.record && typeof r.record === 'object' ? r.record : await one(env, 'SELECT * FROM koin_ledger WHERE id = ?', r.record);
    await h.audit(env, me.id, 'koins.gift', rec?.by_user ?? null, { amount: Number(b.amount), record: rec?.id });
    return json({ ok: true, again: !!r.again, record: rec ? row(rec) : null, to: r.to, wallet: viewFor(await walletOf(env, me.id), me) });
  }
  // the wallet's History: the people you sent Koins to (and who sent you some), with their Koru ID for sending again
  if (path === '/koins/people' && M === 'GET') {
    const q = dir => env.DB.prepare(`SELECT l.by_user AS uid, COUNT(*) AS times, SUM(ABS(l.promo + l.earned + l.bought)) AS koins, MAX(l.created) AS last,
        (SELECT l2.note FROM koin_ledger l2 WHERE l2.user_id = l.user_id AND l2.kind = 'gift' AND l2.by_user = l.by_user AND (l2.promo + l2.earned + l2.bought) ${dir} 0 ORDER BY l2.created DESC LIMIT 1) AS note,
        u.login, u.name, u.nick, u.avatar, u.profile, u.koru_id
      FROM koin_ledger l JOIN users u ON u.id = l.by_user
      WHERE l.user_id = ? AND l.kind = 'gift' AND (l.promo + l.earned + l.bought) ${dir} 0
        AND NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.user_id = l.user_id AND k.blocked_id = l.by_user) OR (k.user_id = l.by_user AND k.blocked_id = l.user_id))
      GROUP BY l.by_user ORDER BY last DESC LIMIT 100`).bind(me.id).all().then(r => r.results);
    const out = r => ({ ...person({ id: r.uid, login: r.login, name: r.name, nick: r.nick, avatar: r.avatar, profile: r.profile }), koruId: r.koru_id || null, times: r.times, koins: r.koins, last: r.last,
      note: String(r.note || '').replace(/^Gift (to|from) [^:]*:? ?/, '') });
    const [sent, got] = await Promise.all([q('<'), q('>')]);
    return json({ sent: sent.map(out), got: got.map(out) }, 200, { 'Cache-Control': 'no-store' });
  }
  // tips to the creator of one of Koru's own works (tips.js)
  if (path === '/koins/tip' && M === 'POST') {
    const b = await body(), r = await tip(env, me, b, h.blocked);
    if (r.error) return err(r.status || 400, r.error);
    if (!r.again) await h.audit(env, me.id, 'koins.tip', null, { work: String(b.work), amount: Number(b.amount), record: r.record?.id });
    return json(r);
  }
  // the creator stickers you can send in chat: ones you bought, and your own once the team approved them (market.js)
  if (path === '/koins/stickers' && M === 'GET') {
    const rows = (await env.DB.prepare("SELECT i.id, i.name, i.pic FROM market_items i WHERE i.kind = 'sticker' AND i.status != 'removed' AND i.pic IS NOT NULL AND (EXISTS (SELECT 1 FROM koin_owned o WHERE o.user_id = ?1 AND o.item = i.id) OR (i.creator_id = ?1 AND i.listed_at IS NOT NULL)) ORDER BY i.name LIMIT 200").bind(me.id).all()).results;
    return json({ stickers: rows.map(r => ({ item: r.id, name: r.name, url: picUrl(url.origin, r.pic) })) }, 200, { 'Cache-Control': 'no-store' });
  }
  if (path === '/koins/tips' && M === 'GET') return json(await tipsFor(env, me), 200, { 'Cache-Control': 'no-store' });
  if (path === '/koins/history' && M === 'GET') {
    const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER, limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 50));
    const kind = url.searchParams.get('kind');
    const rows = kind && /^[a-z]{3,12}$/.test(kind) ? await all(env, 'SELECT * FROM koin_ledger WHERE user_id = ? AND kind = ? AND created < ? ORDER BY created DESC, rowid DESC LIMIT ?', me.id, kind, before, limit)
      : await all(env, 'SELECT * FROM koin_ledger WHERE user_id = ? AND created < ? ORDER BY created DESC, rowid DESC LIMIT ?', me.id, before, limit);
    return json({ records: rows.map(row), more: rows.length === limit }, 200, { 'Cache-Control': 'no-store' });
  }
  if (path === '/koins/store' && M === 'GET') {
    const w = await walletOf(env, me.id);
    return json({ items: Object.entries(ITEMS).map(([id, x]) => ({ id, ...x })), market: await listed(env, url.origin), owned: await owned(), wallet: view(w), look: cleanLook(prof(me).look), perKoin: KOIN_USD, me: me.id }, 200, { 'Cache-Control': 'no-store' });
  }
  if (path === '/koins/buy' && M === 'POST') {
    const b = await body(), it = ITEMS[b.item], request = typeof b.request === 'string' && REQ_RE.test(b.request) ? b.request : null;
    if (MK_ID.test(String(b.item || ''))) {   // something a creator made (market.js): the creator is paid, minus Koru's fee
      if (!request) return err(400, 'Bad request');
      const r = await mkBuy(env, me, b.item, request, b.price == null ? null : Number(b.price));
      if (r.error) return err(r.status || 400, r.error);
      if (!r.again) await h.audit?.(env, me.id, 'koins.buy', b.item);
      return json(r);
    }
    if (!it) return err(400, 'That isn\'t in the store.');
    if (!request) return err(400, 'Bad request');
    const prev = await earlier(env, me.id, request); if (prev) return json({ ok: true, again: true, record: row(prev), wallet: view(await walletOf(env, me.id)), owned: await owned() });
    const have = await owned();
    const gives = it.kind === 'bundle' ? it.gives : [b.item];
    if (!it.uses && gives.every(g => have[g])) return err(409, 'You already have that.');
    for (let tries = 0; tries < 2; tries++) {
      const w = await walletOf(env, me.id), s = split(w, it.price);
      if (!s) return err(402, `That costs ${it.price} Koins and you have ${w.promo + w.earned + w.bought}.`);
      const t = Date.now();
      const extra = it.uses ? [st(env, 'INSERT INTO koin_owned (user_id, item, qty, created) VALUES (?, ?, 1, ?) ON CONFLICT (user_id, item) DO UPDATE SET qty = qty + 1', me.id, b.item, t)]
        : gives.filter(g => !have[g]).map(g => st(env, 'INSERT INTO koin_owned (user_id, item, qty, created) VALUES (?, ?, 1, ?)', me.id, g, t));
      const m = moveStmts(env, me.id, { kind: 'buy', promo: -s.promo, earned: -s.earned, bought: -s.bought, item: b.item, note: it.name, request }, extra);
      try { await env.DB.batch(m.stmts); return json({ ok: true, record: row(await one(env, 'SELECT * FROM koin_ledger WHERE id = ?', m.id)), wallet: view(await walletOf(env, me.id)), owned: await owned() }); }
      catch (e) {
        const k = why(e);
        if (k === 'again') { const p = await earlier(env, me.id, request); return json({ ok: true, again: true, record: p ? row(p) : null, wallet: view(await walletOf(env, me.id)), owned: await owned() }); }
        if (k === 'owned') return err(409, 'You already have that.');
        if (k === 'short' && !tries) continue;   // someone spent at the same moment: look again once
        if (k === 'short') return err(402, 'You don\'t have enough Koins for that.');
        throw e;
      }
    }
  }
  // use one of something you use up (a streak restore)
  if (path === '/koins/use' && M === 'POST') {
    const b = await body(); if (!ITEMS[b.item]?.uses) return err(400, 'That can\'t be used up.');
    let r; try { r = await st(env, 'UPDATE koin_owned SET qty = qty - 1 WHERE user_id = ? AND item = ?', me.id, b.item).run(); } catch (e) { if (why(e) === 'short') return err(409, 'You don\'t have any left.'); throw e; }
    if (!r.meta?.changes) return err(409, 'You don\'t have any left.');
    await h.audit(env, me.id, 'koins.use', b.item);
    return json({ ok: true, owned: await owned() });
  }
  // what others see: your frame, name effect and premium theme (only ones you own)
  if (path === '/koins/look' && M === 'POST') {
    const b = await body(), have = await owned(), cur = cleanLook(prof(me).look) || {}, next = { ...cur };
    const drop = k => { delete next[k]; for (const x of LOOK_EXTRA[k]) delete next[x]; };
    for (const k of Object.keys(LOOK_KINDS)) if (k in b) {
      const v = b[k];
      if (v === null) drop(k);
      else if (!okLook(k, v) || !have[v]) return err(403, 'You don\'t own that.');
      else if (ITEMS[v]) { drop(k); next[k] = v; }
      else { const i = await mkItem(env, v); if (!i || i.status === 'removed') return err(403, 'That item was taken down.'); drop(k); Object.assign(next, lookFor(i, url.origin)); }
    }
    // the custom colour frame: any colour, changed as often as you like, once you own it
    if ('frameColor' in b) {
      if (!have['frame.custom']) return err(403, 'You don\'t own the custom colour frame.');
      if (!HEX.test(String(b.frameColor || ''))) return err(400, 'Pick a colour like #ff8800.');
      next.frameColor = String(b.frameColor).toLowerCase();
    }
    const p = { ...prof(me) }; if (Object.keys(next).length) p.look = next; else delete p.look;
    await st(env, 'UPDATE users SET profile = ? WHERE id = ?', JSON.stringify(p), me.id).run();
    await h.tellAll?.(me.id);
    return json({ ok: true, look: cleanLook(p.look) });
  }
  // a premium theme's colours, only for its owner
  let m;
  if ((m = path.match(/^\/koins\/theme\/(theme\.[a-z0-9-]{1,30})$/)) && M === 'GET') {
    if (MK_ID.test(m[1])) {   // a creator's theme
      const i = await mkItem(env, m[1]); if (!i || i.status === 'removed') return err(404, 'Not found');
      const trying = url?.searchParams?.get('try') === '1' && i.status === 'listed';   // try it on before buying (the colours aren't a secret: the shop shows them)
      if (!trying && !(await owned())[m[1]] && i.creator_id !== me.id) return err(403, 'You don\'t own that theme.');
      return json({ id: m[1], name: i.name, by: i.pen_name || null, trying, theme: themeOf(JSON.parse(i.data)) }, 200, { 'Cache-Control': 'private, no-store' });
    }
    if (!THEMES[m[1]]) return err(404, 'Not found');
    if (!(await owned())[m[1]]) return err(403, 'You don\'t own that theme.');
    return json({ id: m[1], name: ITEMS[m[1]].name, theme: THEMES[m[1]] }, 200, { 'Cache-Control': 'private, no-store' });
  }
  // a lead gives Koins (logged forever, in the ledger and the audit log)
  if (path === '/koins/staff/grant' && M === 'POST') {
    const roles = (me.roles || '').split(' ');
    if (!roles.includes('lead')) return err(403, 'Only a team lead can give Koins.');
    const b = await body(), amount = Number(b.amount), note = clean(b.note, 140).trim();
    if (!(Number.isInteger(amount) && amount > 0 && amount <= MAX_GRANT)) return err(400, 'Give between 1 and 1,000,000,000,000 Koins.');
    if (!note) return err(400, 'Say what it\'s for.');
    const who = /^KR-/.test(String(b.to)) ? await one(env, 'SELECT id FROM users WHERE koru_id = ?', String(b.to)) : await one(env, 'SELECT id FROM users WHERE id = ?', Number(b.to));
    if (!who) return err(404, 'No one has that Koru ID.');
    const id = await grant(env, { to: who.id, amount, note, by: me.id });
    await h.audit(env, me.id, 'koins.grant', who.id, { amount, note, record: id });
    return json({ ok: true, record: id });
  }
  // escrow, for tests only until Market opens
  if (path.startsWith('/koins/test/') && env.ENVIRONMENT === 'dev' && M === 'POST') {
    const b = await body();
    if (path === '/koins/test/hold') { const r = await hold(env, { payer: me.id, payee: Number(b.payee), amount: Number(b.amount), ref: clean(b.ref, 40) || null, request: REQ_RE.test(b.request || '') ? b.request : null }); return r.error ? err(r.error === 'short' ? 402 : 400, r.error) : json(r); }
    if (path === '/koins/test/release') { const r = await release(env, String(b.hold), me.id); return r.error ? err(409, r.error) : json(r); }
    if (path === '/koins/test/refund') { const r = await refund(env, String(b.hold), me.id); return r.error ? err(409, r.error) : json(r); }
  }
  return null;
}
