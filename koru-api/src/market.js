// Koru Market, part one (Koru-plans/11, the owner's idea of 3 December 2026; built when the owner asked on 4 December):
// creators make themes, name effects, frames and badges in Studio, the team checks each one, and anyone can buy them
// with Koins in the Koin Shop. The creator is paid at once: Koins the buyer paid for arrive as earned Koins, free Koins
// arrive as free Koins, and Koru keeps a 10% fee. A theme is only colours from a fixed list and a name effect only
// colours, so neither can carry code; frames and badges are pictures that the team looks at before they're listed.
// Same rule as the rest of Koins: the app only asks. Prices, ownership and pay are worked out here.
import { json, err, clean, rand } from './util.js';
import { walletOf, moveStmts, why, view, row, split } from './koins.js';

export const MK = { min: 5, max: 500, fee: 0.10, items: 30, waiting: 5 };   // price range, Koru's share, items a creator can have, items waiting for the team at once
export const MK_ID = /^(theme|name|frame|badge|sticker)\.mk-[a-z0-9]{10}$/;
export const STICKER_ID = /^sticker\.mk-[a-z0-9]{10}$/;   // stickers aren't a look: people send them in chat (conversation.js checks they own it)
const KINDS = { theme: 'Theme', name: 'Name effect', frame: 'Frame', badge: 'Badge', sticker: 'Sticker' };
const HEX = /^#[0-9a-f]{6}$/i;
const FX = ['', 'petals', 'rain', 'rays', 'snow', 'stars', 'bubbles', 'embers', 'fireflies', 'aurora'];
const THEME_KEYS = ['bg', 'bg2', 'accent', 'accent2', 'text', 'glow'];   // the first, simple themes (still valid)
// Full themes (Studio's theme studio, 5 December 2026): nearly everything Koru Reader's own look editor has (theme.js).
// Only colours, numbers in fixed ranges, on/off switches and words from fixed lists, so a theme can never carry code.
export const T2 = {
  colors: ['bg', 'bg2', 'bg3', 'glow1', 'glow2', 'glow3', 'accent', 'accent2', 'text', 'muted', 'glass', 'glass2', 'edge', 'shine', 'side', 'side2', 'card', 'shadow', 'badge', 'readerBg'],
  nums: { blur: [0, 60], sat: [100, 260], sideBlur: [0, 60], edgeW: [0, 3], shineAmt: [0, 100], orbSize: [20, 110], orbBlur: [0, 200], accentGlow: [0, 60], coverGlow: [0, 70], textGlow: [0, 24],
    bgAngle: [0, 360], accentAngle: [0, 360], glassAngle: [0, 360], bgSpeed: [20, 300], radius: [0, 36], orbMotion: [0, 100] },
  bools: ['bg3On', 'bgMove', 'glassGrad', 'sideGrad', 'titleGrad', 'noise'],
  words: { bgType: ['linear', 'radial', 'conic', 'solid'], accentType: ['gradient', 'solid'], transition: ['fade', 'slide', 'zoom', 'blur', 'rise'], feel: ['smooth', 'springy', 'snappy'],
    font: ['Segoe', 'Bahnschrift', 'Trebuchet', 'Verdana', 'Georgia', 'Cascadia', 'Gabriola', 'Ink Free'], titleFont: ['Segoe', 'Bahnschrift', 'Trebuchet', 'Verdana', 'Georgia', 'Cascadia', 'Gabriola', 'Ink Free'] }
};
const lum = h => { const n = parseInt(h.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const PIC = { frame: 400 * 1024, badge: 200 * 1024, sticker: 500 * 1024 };
const TYPES = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const id36 = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('');

const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const st = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);
const parse = t => { try { return JSON.parse(t || 'null'); } catch { return null; } };

// What a creator sends for each kind, checked and tidied (null if it can't be used)
export function cleanData(kind, d) {
  d = d && typeof d === 'object' ? d : {};
  if (kind === 'theme' && d.v === 2) {   // a full theme from the theme studio
    const c = d.colors && typeof d.colors === 'object' ? d.colors : {}, out = { v: 2, colors: {} };
    for (const k of T2.colors) {
      const v = c[k]; if (!Array.isArray(v) || !HEX.test(v[0] || '') || !Number.isFinite(Number(v[1]))) return null;
      out.colors[k] = [v[0].toLowerCase(), Math.max(0, Math.min(100, Math.round(Number(v[1]))))];
    }
    for (const [k, [lo, hi]] of Object.entries(T2.nums)) if (k in d) { const n = Number(d[k]); if (!Number.isFinite(n)) return null; out[k] = Math.max(lo, Math.min(hi, Math.round(n * 2) / 2)); }
    for (const k of T2.bools) if (k in d) out[k] = d[k] === true;
    for (const [k, list] of Object.entries(T2.words)) if (k in d) { if (!list.includes(d[k])) return null; out[k] = d[k]; }
    out.fx = FX.includes(d.fx) ? d.fx : '';
    // readable: the text on the background (the team still looks at every theme)
    if (out.colors.text[1] < 60 || contrast(out.colors.text[0], out.colors.bg[0]) < 3) return null;
    return out;
  }
  if (kind === 'theme') {
    const c = d.colors && typeof d.colors === 'object' ? d.colors : {};
    if (!THEME_KEYS.every(k => HEX.test(c[k] || ''))) return null;
    return { colors: Object.fromEntries(THEME_KEYS.map(k => [k, c[k].toLowerCase()])), fx: FX.includes(d.fx) ? d.fx : '' };
  }
  if (kind === 'name') {
    const c = Array.isArray(d.colors) ? d.colors.filter(x => HEX.test(x || '')).map(x => x.toLowerCase()) : [];
    if (c.length < 2 || c.length > 3 || c.length !== d.colors.length) return null;
    return { colors: c, move: d.move === true };
  }
  return {};   // frames, badges and stickers are their picture
}
// a creator's theme in the Reader's theme format (the same shape as Koru's own premium themes)
const BASE = { glass: ['#ffffff', 8], edge: ['#ffffff', 16], shine: ['#ffffff', 22], side: ['#ffffff', 7], card: ['#ffffff', 6] };
export const themeOf = d => d.v === 2 ? themeOf2(d) : themeOf1(d);
// a full theme as the Reader applies it: fonts by name (the Reader has the font list), everything else as it is
const themeOf2 = d => { const t = { ...d, v: 2, colors: { ...d.colors } }; return t; };
const themeOf1 = d => { const c = d.colors; return { colors: { ...BASE, bg: [c.bg, 100], bg2: [c.bg2, 100], bg3: [c.bg2, 100], glow1: [c.glow, 60], glow2: [c.accent2, 44], glow3: [c.accent, 46], accent: [c.accent, 100], accent2: [c.accent2, 100], text: [c.text, 100], muted: [c.text, 72], badge: [c.accent2, 100] }, accentGlow: 34, coverGlow: 40, transition: 'fade', fx: d.fx || '' }; };

export const picUrl = (origin, key) => key ? origin + '/v1/market/pic/' + key : null;
// how an item shows in the shop (anyone) and, with `mine`, to its creator in Studio
export function show(i, origin, mine = false) {
  const d = parse(i.data) || {};
  const hx = v => Array.isArray(v) ? v[0] : v;
  const preview = i.kind === 'theme' && d.colors ? { bg: hx(d.colors.bg), bg2: hx(d.colors.bg2), accent: hx(d.colors.accent), accent2: hx(d.colors.accent2), glow: d.v === 2 ? [hx(d.colors.glow1), hx(d.colors.glow2), hx(d.colors.glow3)] : [hx(d.colors.glow)], text: hx(d.colors.text), fx: d.fx || '', full: d.v === 2 } : i.kind === 'name' ? { colors: d.colors || [], move: !!d.move } : null;
  return { id: i.id, kind: i.kind, name: i.name, about: i.about, price: i.price, mk: true, by: { name: i.pen_name || 'A Koru creator', id: i.creator_id }, pic: picUrl(origin, i.pic), preview, sales: i.sales,
    ...(mine ? { status: i.status, note: i.note || null, earned: i.earned, data: d, created: i.created, updated: i.updated, listedAt: i.listed_at } : {}) };
}
const WITH_NAME = 'SELECT i.*, c.pen_name FROM market_items i LEFT JOIN creator_profiles c ON c.user_id = i.creator_id';
export const item = (env, id) => one(env, WITH_NAME + ' WHERE i.id = ?', id);
export async function listed(env, origin) {
  return (await all(env, WITH_NAME + " WHERE i.status = 'listed' ORDER BY i.listed_at DESC LIMIT 300")).map(i => show(i, origin));
}

// What goes into someone's profile look when they show a creator item, so chat can draw it without asking again
const SLOT = { frame: ['frame', 'frameImg', 'frameColor'], badge: ['badge', 'badgeImg'], name: ['name', 'nameColors', 'nameMove'], theme: ['theme'] };
export function lookFor(i, origin) {
  const d = parse(i.data) || {};
  if (i.kind === 'frame') return { frame: i.id, frameImg: picUrl(origin, i.pic) };
  if (i.kind === 'badge') return { badge: i.id, badgeImg: picUrl(origin, i.pic) };
  if (i.kind === 'name') return { name: i.id, nameColors: d.colors, ...(d.move ? { nameMove: true } : {}) };
  if (i.kind === 'theme') return { theme: i.id };
  return null;   // a sticker isn't something you wear
}
export const clearSlot = (look, kind) => { for (const k of SLOT[kind] || []) delete look[k]; };

// Buying a creator item: the buyer pays, the creator is paid (minus Koru's fee) and the buyer owns it, all in one go.
export async function buy(env, me, id, request, expect = null) {
  const owned = async () => Object.fromEntries((await all(env, 'SELECT item, qty FROM koin_owned WHERE user_id = ?', me.id)).map(r => [r.item, r.qty]));
  const done = async (rec, again) => ({ ok: true, again: !!again, record: rec ? row(rec) : null, wallet: view(await walletOf(env, me.id)), owned: await owned() });
  const prev = await one(env, 'SELECT * FROM koin_ledger WHERE user_id = ? AND request = ?', me.id, request);
  if (prev) return done(prev, true);
  const it = await one(env, 'SELECT * FROM market_items WHERE id = ?', id);
  if (!it || it.status !== 'listed') return { status: 404, error: 'That isn\'t in the shop any more.' };
  if (it.creator_id === me.id) return { status: 400, error: 'That\'s your own item. It\'s already yours to use.' };
  if (expect !== null && expect !== it.price) return { status: 409, error: `The price changed to ${it.price} Koins. Look again before buying.`, price: it.price };
  if (await one(env, 'SELECT 1 AS x FROM koin_owned WHERE user_id = ? AND item = ?', me.id, id)) return { status: 409, error: 'You already have that.' };
  await walletOf(env, it.creator_id);
  for (let tries = 0; tries < 2; tries++) {
    const w = await walletOf(env, me.id), s = split(w, it.price);
    if (!s) return { status: 402, error: `That costs ${it.price} Koins and you have ${w.promo + w.earned + w.bought}.` };
    const t = Date.now(), fee = Math.round(it.price * MK.fee), paid = s.earned + s.bought, fromEarned = Math.min(fee, paid), fromPromo = fee - fromEarned;
    const buyer = moveStmts(env, me.id, { kind: 'buy', promo: -s.promo, earned: -s.earned, bought: -s.bought, item: id, note: it.name, request }, [
      st(env, 'INSERT INTO koin_owned (user_id, item, qty, created) VALUES (?, ?, 1, ?)', me.id, id, t),
      // stops everything (held + NULL) if the team took the item down a moment ago
      st(env, "UPDATE koin_wallets SET held = held + (CASE WHEN (SELECT status = 'listed' AND price = ? FROM market_items WHERE id = ?) THEN 0 ELSE NULL END) WHERE user_id = ?", it.price, id, me.id),
      st(env, 'UPDATE market_items SET sales = sales + 1, earned = earned + ? WHERE id = ?', it.price - fee, id)
    ]);
    const seller = moveStmts(env, it.creator_id, { kind: 'release', promo: s.promo - fromPromo, earned: paid - fromEarned, item: id, ref: buyer.id, by: me.id,
      note: `Sold “${it.name}”` + (fee ? ` (Koru's fee: ${fee})` : '') });
    try { await env.DB.batch([...buyer.stmts, ...seller.stmts]); return done(await one(env, 'SELECT * FROM koin_ledger WHERE id = ?', buyer.id)); }
    catch (e) {
      const k = why(e);
      if (k === 'again') return done(await one(env, 'SELECT * FROM koin_ledger WHERE user_id = ? AND request = ?', me.id, request), true);
      if (k === 'owned') return { status: 409, error: 'You already have that.' };
      if (k === 'short' && !tries) { if ((await one(env, 'SELECT status FROM market_items WHERE id = ?', id))?.status !== 'listed') return { status: 404, error: 'That isn\'t in the shop any more.' }; continue; }
      if (k === 'short') return { status: 402, error: 'You don\'t have enough Koins for that.' };
      throw e;
    }
  }
}

// Takes a creator item off everyone's profile (when the team removes it)
async function scrub(env, i) {
  if (!SLOT[i.kind]) return;   // stickers aren't worn: nothing to take off profiles (sending them stops at once)
  const keys = (SLOT[i.kind] || []).map(k => `'$.look.${k}'`).join(', ');
  await st(env, `UPDATE users SET profile = json_remove(profile, ${keys}) WHERE json_valid(profile) AND json_extract(profile, '$.look.${i.kind}') = ?`, i.id).run();
}

// Pictures: anyone can load them (the address is random, like uploaded media)
export async function pic(env, key) {
  const o = await env.MEDIA.get(key);
  if (!o) return err(404, 'Not found');
  const ext = key.split('.').pop();
  return new Response(o.body, { headers: { 'Content-Type': 'image/' + (ext === 'png' ? 'png' : ext === 'gif' ? 'gif' : 'webp'), 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Access-Control-Allow-Origin': '*' } });
}
// what the picture really is, from its first bytes (never trusting the name or the header)
function sniffPic(b) {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const v = new DataView(b.buffer, b.byteOffset); return { ext: 'png', w: v.getUint32(16), h: v.getUint32(20) };
  }
  if (b.length > 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return { ext: 'gif', w: b[6] | b[7] << 8, h: b[8] | b[9] << 8 };
  if (b.length > 30 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') {
    const kind = String.fromCharCode(...b.subarray(12, 16));   // the picture's size, from whichever header it has
    if (kind === 'VP8X') return { ext: 'webp', w: 1 + (b[24] | b[25] << 8 | b[26] << 16), h: 1 + (b[27] | b[28] << 8 | b[29] << 16) };
    if (kind === 'VP8 ') return { ext: 'webp', w: (b[26] | b[27] << 8) & 0x3fff, h: (b[28] | b[29] << 8) & 0x3fff };
    if (kind === 'VP8L') { const v = b[21] | b[22] << 8 | b[23] << 16 | b[24] << 24; return { ext: 'webp', w: 1 + (v & 0x3fff), h: 1 + ((v >>> 14) & 0x3fff) }; }
    return null;
  }
  return null;
}

// ---------- Studio: making and selling (creators), checking (the team) ----------
export async function marketStudio({ env, req, p, M, me, url, ctx, creator, staff, audit, notify }) {
  const body = async () => { try { return await req.json(); } catch { return {}; } };
  const origin = url.origin, now = Date.now(), str = (v, n) => clean(v, n).trim();
  let m;
  const mine = async id => { const i = await item(env, id); if (!i || i.creator_id !== me.id) return null; return i; };
  const out = async id => show(await item(env, id), origin, true);

  if (p === '/market' && M === 'GET') {
    const c = await one(env, 'SELECT status FROM creator_profiles WHERE user_id = ?', me.id);
    const items = (await all(env, WITH_NAME + ' WHERE i.creator_id = ? ORDER BY i.updated DESC', me.id)).map(i => show(i, origin, true));
    const sales = await all(env, "SELECT * FROM koin_ledger WHERE user_id = ? AND kind = 'release' AND item LIKE '%.mk-%' ORDER BY created DESC LIMIT 30", me.id);
    const total = await one(env, "SELECT COUNT(*) AS n, COALESCE(SUM(promo + earned), 0) AS k, COALESCE(SUM(earned), 0) AS e FROM koin_ledger WHERE user_id = ? AND kind = 'release' AND item LIKE '%.mk-%'", me.id);
    return json({ creator: !!c && c.status === 'active', items, sales: sales.map(row), totals: { sales: total.n, koins: total.k, earned: total.e },
      rules: { min: MK.min, max: MK.max, fee: MK.fee, items: MK.items, waiting: MK.waiting, kinds: KINDS, fx: FX, pic: PIC } }, 200, { 'Cache-Control': 'no-store' });
  }
  if (p === '/market' && M === 'POST') {   // a new item, as a draft
    await creator();
    const b = await body(), kind = String(b.kind || '');
    if (!KINDS[kind]) return err(400, 'Pick what you\'re making.');
    if ((await one(env, "SELECT COUNT(*) AS n FROM market_items WHERE creator_id = ? AND status != 'removed'", me.id)).n >= MK.items) return err(429, `You can have up to ${MK.items} items. Delete a draft first.`);
    const name = str(b.name, 40), about = str(b.about, 160), price = Number(b.price), data = cleanData(kind, b.data);
    if (!name) return err(400, 'Give it a name.');
    if (!(Number.isInteger(price) && price >= MK.min && price <= MK.max)) return err(400, `Set a price from ${MK.min} to ${MK.max} Koins.`);
    if (!data) return err(400, kind === 'theme' ? (b.data?.v === 2 ? 'Some of the theme isn\'t right. Check that the text is easy to read on the background.' : 'Pick all six colours.') : 'Pick two or three colours.');
    const id = `${kind}.mk-${id36(10)}`;
    await st(env, 'INSERT INTO market_items (id, creator_id, kind, name, about, price, data, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, me.id, kind, name, about, price, JSON.stringify(data), now, now).run();
    ctx.waitUntil(audit(env, me.id, 'market.create', id));
    return json({ item: await out(id) });
  }
  if ((m = p.match(/^\/market\/([a-z]{4,7}\.mk-[a-z0-9]{10})$/)) && M === 'POST') {   // change it
    await creator();
    const i = await mine(m[1]); if (!i) return err(404, 'Not found');
    if (i.status === 'review') return err(409, 'The team is checking it. Take it back first to change it.');
    if (i.status === 'removed') return err(409, 'The team removed this item.');
    const b = await body(), set = {};
    if ('price' in b) { const v = Number(b.price); if (!(Number.isInteger(v) && v >= MK.min && v <= MK.max)) return err(400, `Set a price from ${MK.min} to ${MK.max} Koins.`); if (i.status === 'listed' && v > i.price) return err(409, 'A listed item\'s price can only go down. Take it out of the shop to raise it.'); set.price = v; }
    if ('about' in b) set.about = str(b.about, 160);
    if (i.status === 'listed' && ('name' in b || 'data' in b)) return err(409, 'A listed item keeps its look and name. Take it out of the shop to change them (the team checks it again).');
    if ('name' in b) { set.name = str(b.name, 40); if (!set.name) return err(400, 'Give it a name.'); }
    if ('data' in b) { const d = cleanData(i.kind, b.data); if (!d) return err(400, i.kind === 'theme' ? (b.data?.v === 2 ? 'Some of the theme isn\'t right. Check that the text is easy to read on the background.' : 'Pick all six colours.') : 'Pick two or three colours.'); set.data = JSON.stringify(d); }
    if (!Object.keys(set).length) return json({ item: await out(i.id) });
    await st(env, `UPDATE market_items SET ${Object.keys(set).map(k => k + ' = ?').join(', ')}, updated = ? WHERE id = ?`, ...Object.values(set), now, i.id).run();
    return json({ item: await out(i.id) });
  }
  if ((m = p.match(/^\/market\/([a-z]{4,7}\.mk-[a-z0-9]{10})\/pic$/)) && M === 'POST') {   // the picture of a frame or badge (the raw file)
    await creator();
    const i = await mine(m[1]); if (!i) return err(404, 'Not found');
    if (!PIC[i.kind]) return err(400, 'Only frames, badges and stickers have a picture.');
    if (!['draft', 'rejected'].includes(i.status)) return err(409, 'Take it out of the shop or back from the team to change the picture.');
    if (i.listed_at) return err(409, 'The team approved this picture, and people may own it. For a new picture, make a new item.');
    if ((await one(env, "SELECT COUNT(*) AS n FROM audit_log WHERE actor = ? AND action = 'market.pic' AND at > ?", me.id, now - 864e5)).n >= 40) return err(429, 'That\'s a lot of pictures today. Try again tomorrow.');
    const buf = new Uint8Array(await req.arrayBuffer());
    if (!buf.length) return err(400, 'Pick a picture.');
    if (buf.length > PIC[i.kind]) return err(413, `That picture is too big. Up to ${PIC[i.kind] / 1024} KB.`);
    const s = sniffPic(buf);
    if (!s || !Object.values(TYPES).includes(s.ext)) return err(400, 'Use a PNG, WebP or GIF picture.');
    if ((s.w < 32 || s.h < 32 || s.w > 1024 || s.h > 1024 || Math.abs(s.w - s.h) > Math.max(s.w, s.h) * 0.1)) return err(400, 'Use a square picture, 32 to 1024 pixels wide.');
    const key = `mk/${i.id}/${rand(12)}.${s.ext}`;
    await env.MEDIA.put(key, buf, { httpMetadata: { contentType: 'image/' + s.ext } });
    await st(env, 'UPDATE market_items SET pic = ?, updated = ? WHERE id = ?', key, now, i.id).run();
    if (i.pic) ctx.waitUntil(env.MEDIA.delete(i.pic));
    ctx.waitUntil(audit(env, me.id, 'market.pic', i.id, { size: buf.length }));
    return json({ item: await out(i.id) });
  }
  if ((m = p.match(/^\/market\/([a-z]{4,7}\.mk-[a-z0-9]{10})\/(submit|back|unlist|delete)$/)) && M === 'POST') {
    await creator();
    const i = await mine(m[1]); if (!i) return err(404, 'Not found');
    const what = m[2];
    if (what === 'submit') {
      if (!['draft', 'rejected'].includes(i.status)) return err(409, 'It\'s already with the team or in the shop.');
      if (PIC[i.kind] && !i.pic) return err(400, 'Add the picture first.');
      if ((await one(env, "SELECT COUNT(*) AS n FROM market_items WHERE creator_id = ? AND status = 'review'", me.id)).n >= MK.waiting) return err(429, `You can have ${MK.waiting} items waiting for the team at once.`);
      await st(env, "UPDATE market_items SET status = 'review', note = NULL, updated = ? WHERE id = ?", now, i.id).run();
    } else if (what === 'back') {
      if (i.status !== 'review') return err(409, 'It isn\'t with the team.');
      await st(env, "UPDATE market_items SET status = 'draft', updated = ? WHERE id = ? AND status = 'review'", now, i.id).run();
    } else if (what === 'unlist') {
      if (i.status !== 'listed') return err(409, 'It isn\'t in the shop.');
      await st(env, "UPDATE market_items SET status = 'draft', updated = ? WHERE id = ? AND status = 'listed'", now, i.id).run();   // people who bought it keep it
    } else {
      if (!['draft', 'rejected'].includes(i.status)) return err(409, 'Only drafts can be deleted. Take it out of the shop first.');
      if (i.sales) return err(409, 'People have bought this, so it stays (out of the shop). They keep what they bought.');
      await st(env, "DELETE FROM market_items WHERE id = ? AND status IN ('draft', 'rejected') AND sales = 0", i.id).run();
      if (i.pic) ctx.waitUntil(env.MEDIA.delete(i.pic));
      ctx.waitUntil(audit(env, me.id, 'market.delete', i.id));
      return json({ ok: true, deleted: i.id });
    }
    ctx.waitUntil(audit(env, me.id, 'market.' + what, i.id));
    return json({ item: await out(i.id) });
  }

  // ---- the team ----
  const team = staff.reviewer || staff.lead || staff.admin;
  if (p === '/staff/market' && M === 'GET') {
    if (!team) return err(403, 'Not allowed');
    const s = url.searchParams.get('status') || 'review';
    if (!['review', 'listed', 'rejected', 'removed'].includes(s)) return err(400, 'Bad status');
    const rows = await all(env, WITH_NAME + ` WHERE i.status = ? ORDER BY i.updated ${s === 'review' ? 'ASC' : 'DESC'} LIMIT 100`, s);
    return json({ items: rows.map(i => ({ ...show(i, origin, true), mineToo: i.creator_id === me.id })) }, 200, { 'Cache-Control': 'no-store' });
  }
  if ((m = p.match(/^\/staff\/market\/([a-z]{4,7}\.mk-[a-z0-9]{10})$/)) && M === 'POST') {
    if (!team) return err(403, 'Not allowed');
    const i = await item(env, m[1]); if (!i) return err(404, 'Not found');
    const b = await body(), act = String(b.action || ''), note = str(b.note, 300);
    if (i.creator_id === me.id && !staff.lead) return err(403, 'You can\'t check your own item. Ask someone else on the team.');
    if (act === 'approve') {
      if (i.status !== 'review') return err(409, 'It isn\'t waiting for the team.');
      await env.DB.batch([
        st(env, "UPDATE market_items SET status = 'listed', note = ?, reviewed_by = ?, reviewed_at = ?, listed_at = COALESCE(listed_at, ?), updated = ? WHERE id = ? AND status = 'review'", note || null, me.id, now, now, now, i.id),
        st(env, 'INSERT OR IGNORE INTO koin_owned (user_id, item, qty, created) VALUES (?, ?, 1, ?)', i.creator_id, i.id, now)   // the creator can use their own item
      ]);
    } else if (act === 'reject') {
      if (i.status !== 'review') return err(409, 'It isn\'t waiting for the team.');
      if (!note) return err(400, 'Tell the creator what to change.');
      await st(env, "UPDATE market_items SET status = 'rejected', note = ?, reviewed_by = ?, reviewed_at = ?, updated = ? WHERE id = ? AND status = 'review'", note, me.id, now, now, i.id).run();
    } else if (act === 'remove') {
      if (i.status === 'removed') return err(409, 'It\'s already removed.');
      if (!note) return err(400, 'Say why it\'s removed.');
      await st(env, "UPDATE market_items SET status = 'removed', note = ?, reviewed_by = ?, reviewed_at = ?, updated = ? WHERE id = ?", note, me.id, now, now, i.id).run();
      await scrub(env, i);
    } else return err(400, 'Approve, reject or remove.');
    ctx.waitUntil(Promise.all([audit(env, me.id, 'market.' + act, i.id, { note }), i.creator_id !== me.id ? notify(env, i.creator_id, 'studio', { market: i.id, name: i.name, status: act, note }) : null]));
    return json({ item: show(await item(env, i.id), origin, true) });
  }
  return null;
}
