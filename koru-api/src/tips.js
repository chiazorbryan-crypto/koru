// Tips: a reader sends Koins to the creator of one of Koru's own published works, from the work's page in the Reader.
// Like a Market sale (market.js): free Koins reach the creator as free Koins, Koins that were bought or earned reach them
// as earned Koins, and Koru keeps a 10% fee. So free Koins can never be turned into earned ones by tipping yourself.
//
// POST /v1/koins/tip {work, amount, note?, request}   signed in: tip the work's creator (1 to 1,000 Koins, 5,000 a day)
// GET  /v1/koins/tips                                 signed in: tips you got for your works (newest 50) and the totals
import { walletOf, moveStmts, why, view, row, split, isOwner } from './koins.js';
import { LIVE } from './catalogue.js';
import { person, clean } from './util.js';

export const TIP = { min: 1, max: 1000, day: 5000, fee: 0.10 };
const DAY = 864e5, WORK = /^[a-z2-9]{12}$/, REQ = /^[A-Za-z0-9_-]{8,64}$/;
const st = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);
const one = (env, sql, ...a) => st(env, sql, ...a).first();

export async function tip(env, me, b, blocked) {
  const amount = Number(b.amount), work = String(b.work || ''), request = typeof b.request === 'string' && REQ.test(b.request) ? b.request : null;
  if (!request || !WORK.test(work)) return { status: 400, error: 'Bad request' };
  if (!(Number.isInteger(amount) && amount >= TIP.min)) return { status: 400, error: 'Tip a whole number of Koins.' };
  if (amount > TIP.max && !isOwner(me)) return { status: 400, error: `You can tip up to ${TIP.max} Koins at a time.` };
  const done = async (rec, again) => ({ ok: true, again: !!again, record: rec ? row(rec) : null, wallet: view(await walletOf(env, me.id)) });
  const prev = await one(env, 'SELECT * FROM koin_ledger WHERE user_id = ? AND request = ?', me.id, request);
  if (prev) return done(prev, true);
  const w = await one(env, `SELECT p.title, s.owner FROM publications p JOIN series s ON s.id = p.series_id WHERE ${LIVE.replace(/status|publish_at|rights_until/g, 'p.$&')} AND p.series_id = ?2`, Date.now(), work);
  if (!w) return { status: 404, error: 'That work isn\'t on Koru any more.' };
  if (w.owner === me.id) return { status: 400, error: 'That\'s your own work.' };
  if (blocked && await blocked(env, me.id, w.owner)) return { status: 403, error: 'You can\'t tip this creator.' };
  const today = (await one(env, "SELECT COALESCE(-SUM(promo + earned + bought), 0) AS n FROM koin_ledger WHERE user_id = ? AND kind = 'spend' AND item LIKE 'tip.%' AND created > ?", me.id, Date.now() - DAY))?.n || 0;
  if (today + amount > TIP.day && !isOwner(me)) return { status: 429, error: `You can tip ${TIP.day} Koins a day. You have ${Math.max(0, TIP.day - today)} left today.` };
  await walletOf(env, w.owner);
  const msg = clean(b.note, 140).trim(), from = person(me).name, title = clean(w.title, 80);
  for (let tries = 0; tries < 2; tries++) {
    const wal = await walletOf(env, me.id), s = split(wal, amount);
    if (!s) return { status: 402, error: `You have ${wal.promo + wal.earned + wal.bought} Koins.` };
    const fee = Math.round(amount * TIP.fee), paid = s.earned + s.bought, fromEarned = Math.min(fee, paid), fromPromo = fee - fromEarned;
    const out = moveStmts(env, me.id, { kind: 'spend', promo: -s.promo, earned: -s.earned, bought: -s.bought, item: 'tip.' + work, by: w.owner, request,
      note: `Tip for “${title}”` + (msg ? `: ${msg}` : '') });
    const inn = moveStmts(env, w.owner, { kind: 'release', promo: s.promo - fromPromo, earned: paid - fromEarned, item: 'tip.' + work, ref: out.id, by: me.id,
      note: `Tip from ${from} for “${title}”` + (msg ? `: ${msg}` : '') + (fee ? ` (Koru's fee: ${fee})` : '') });
    try { await env.DB.batch([...out.stmts, ...inn.stmts]); return { ...(await done(await one(env, 'SELECT * FROM koin_ledger WHERE id = ?', out.id))), creator: true }; }
    catch (e) {
      const k = why(e);
      if (k === 'again') return done(await one(env, 'SELECT * FROM koin_ledger WHERE user_id = ? AND request = ?', me.id, request), true);
      if (k === 'short' && !tries) continue;   // spent at the same moment: look again once
      if (k === 'short') return { status: 402, error: 'You don\'t have enough Koins for that.' };
      throw e;
    }
  }
}

// the tips a creator got: newest first, with who sent them, for which work, and the totals
export async function tipsFor(env, me) {
  const rows = (await st(env, `SELECT l.id, l.promo, l.earned, l.note, l.item, l.created, l.by_user, u.login, u.name, u.nick, u.avatar, u.profile, p.title
    FROM koin_ledger l LEFT JOIN users u ON u.id = l.by_user LEFT JOIN publications p ON p.series_id = substr(l.item, 5)
    WHERE l.user_id = ? AND l.kind = 'release' AND l.item LIKE 'tip.%' ORDER BY l.created DESC LIMIT 50`, me.id).all()).results;
  const sum = await one(env, "SELECT COUNT(*) AS n, COALESCE(SUM(promo + earned), 0) AS koins, COALESCE(SUM(CASE WHEN created > ? THEN promo + earned ELSE 0 END), 0) AS month FROM koin_ledger WHERE user_id = ? AND kind = 'release' AND item LIKE 'tip.%'", Date.now() - 30 * DAY, me.id);
  const words = n => { const m = /”: (.*?)(?: \(Koru's fee: \d+\))?$/.exec(n || ''); return m ? m[1] : ''; };
  return {
    tips: rows.map(r => ({ id: r.id, koins: r.promo + r.earned, earned: r.earned, at: r.created, work: r.item.slice(4), workTitle: r.title || '',
      from: r.by_user ? person({ id: r.by_user, login: r.login, name: r.name, nick: r.nick, avatar: r.avatar, profile: r.profile }) : null, note: words(r.note) })),
    count: sum?.n || 0, koins: sum?.koins || 0, month: sum?.month || 0
  };
}
