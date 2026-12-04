// Signing in with a Koru ID and a password the person picks. No GitHub or Google needed.
//
// POST /auth/register {password, adult, label}    makes a new account and its Koru ID, and signs in
// POST /auth/koru {koruId, password, label}        signs in to the account with that Koru ID
// POST /me/password {password, current}           signed in: set a password (any account, so a GitHub or Google one can use its Koru ID too),
//                                                  or change it (then the current one is needed, and the account's other devices are signed out)
//
// The Koru ID stays public (friends use it), so it's the password that opens the account. Only a slow, salted hash of the password is
// kept (PBKDF2, 20,000 rounds: Cloudflare's free plan allows about 10 ms of work a request; each row keeps its own count, so it can rise later),
// mixed with a server secret (PASSWORD_PEPPER) that isn't in the database, so a copy of the database alone isn't enough to try
// passwords. Wrong passwords are limited per Koru ID and per network, and new accounts per network per day.
// There's no email, so a forgotten password can't be reset: the app says so when the account is made.
import { json, err, clean, sha256, network } from './util.js';
import { codeOk } from './twofa.js';

export const PASS_BASE = 905000000000;   // accounts made here have numbers from here up (Team ID ones are 900 to 905 billion, ids.js)
const ITERS = 20000, MIN = 8, MAX = 200, DAY = 864e5, HOUR = 3600e3;
const PER_ID = 10, PER_NET = 40, NEW_PER_NET = 5;   // wrong passwords per Koru ID and per network an hour; new accounts per network a day
const A = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const code = n => { const out = []; while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) { if (b < 240 && out.length < n) out.push(A[b % 30]); } return out.join(''); };
const COMMON = new Set(['password', 'password1', '12345678', '123456789', '1234567890', 'qwertyui', 'qwerty123', '11111111', '00000000', 'iloveyou', 'abcdefgh', 'abc12345', 'koru1234', 'korukoru', 'letmein1', 'welcome1', 'football', 'baseball', 'princess', 'sunshine', 'superman', 'trustno1', 'passw0rd', 'asdfghjk', 'zxcvbnm1', 'manga123', 'anime123', 'naruto12']);
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = s => new Uint8Array(s.match(/../g).map(x => parseInt(x, 16)));

export const normalKoruId = t => { const s = clean(t, 30).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^KR/, ''); return /^[2-9A-HJKMNP-TV-Z]{8}$/.test(s) ? 'KR-' + s.slice(0, 4) + '-' + s.slice(4) : ''; };

// what's wrong with a new password, or ''
export function weak(p, koruId = '') {
  if (typeof p !== 'string' || p.length < MIN) return `Use at least ${MIN} characters.`;
  if (p.length > MAX) return `Use at most ${MAX} characters.`;
  const low = p.toLowerCase();
  if (new Set(p).size < 4 || COMMON.has(low) || /^(.{1,3})\1+$/.test(p)) return 'That password is too easy to guess. Pick another.';
  if (koruId && low.replace(/[^0-9a-z]/g, '').includes(koruId.toLowerCase().replace(/[^0-9a-z]/g, '').slice(2))) return 'Don\'t use your Koru ID in your password.';
  return '';
}

async function derive(env, password, salt, iters) {
  const pepper = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.PASSWORD_PEPPER), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mixed = await crypto.subtle.sign('HMAC', pepper, new TextEncoder().encode(password));
  const key = await crypto.subtle.importKey('raw', mixed, 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iters }, key, 256));
}
async function store(env, userId, password, now) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iters = Number(env.PASS_ITERS) || ITERS;
  return env.DB.prepare('INSERT INTO passwords (user_id, hash, salt, iters, updated) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (user_id) DO UPDATE SET hash = ?2, salt = ?3, iters = ?4, updated = ?5')
    .bind(userId, await derive(env, password, salt, iters), hex(salt), iters, now);
}
// the same time whether or not it's right
async function matches(env, row, password) {
  const got = await derive(env, String(password).slice(0, MAX), unhex(row.salt), row.iters);
  let d = got.length ^ row.hash.length; for (let i = 0; i < got.length; i++) d |= got.charCodeAt(i) ^ row.hash.charCodeAt(i % row.hash.length); return d === 0;
}
const netOf = async (env, req, what, slot) => (await sha256([what, slot, env.TICKET_SECRET || '', network(req.headers.get('CF-Connecting-IP'))].join('|'))).slice(0, 24);
async function tries(env, keys, slot) { const r = await env.DB.prepare(`SELECT k, n FROM pass_tries WHERE slot = ? AND k IN (${keys.map(() => '?').join(',')})`).bind(slot, ...keys).all(); return Object.fromEntries(r.results.map(x => [x.k, x.n])); }
const count = (env, keys, slot) => env.DB.batch([...keys.map(k => env.DB.prepare('INSERT INTO pass_tries (k, slot, n) VALUES (?, ?, 1) ON CONFLICT (k, slot) DO UPDATE SET n = n + 1').bind(k, slot)), env.DB.prepare('DELETE FROM pass_tries WHERE slot < ?').bind(slot - 48)]);

// signed out: register or sign in. Gives { user, label } or { error }
export async function passwordAuth({ env, req, path, h, koruId }) {
  if (!env.PASSWORD_PEPPER || env.PASSWORD_PEPPER.length < 32) return { error: err(503, 'Koru ID sign-in isn\'t set up on the server yet.') };
  const { one, body } = h, b = await body(req), now = Date.now(), label = clean(b.label || '', 60);
  if (path === '/auth/register') {
    if (b.adult !== true) return { error: err(400, 'You need to be 13 or over for a Koru account.') };
    const bad = weak(b.password); if (bad) return { error: err(400, bad) };
    const day = Math.floor(now / DAY) + 1e6, net = 'new|' + await netOf(env, req, 'new', day);   // its own slot range, so hours and days don't mix
    if (((await tries(env, [net], day))[net] || 0) >= (Number(env.NEW_PER_NET) || NEW_PER_NET)) return { error: err(429, 'Too many new accounts from this network today. Try again tomorrow.') };
    let id;
    for (let i = 0; i < 5 && !id; i++) {
      const n = PASS_BASE + crypto.getRandomValues(new Uint32Array(1))[0];
      try { await env.DB.prepare('INSERT INTO users (id, login, name, joined, updated) VALUES (?, ?, \'\', ?, ?)').bind(n, 'koru_' + code(8).toLowerCase(), now, now).run(); id = n; } catch {}
    }
    if (!id) return { error: err(500, 'Couldn\'t make the account. Try again.') };
    await env.DB.batch([await store(env, id, b.password, now), env.DB.prepare('INSERT INTO pass_tries (k, slot, n) VALUES (?, ?, 1) ON CONFLICT (k, slot) DO UPDATE SET n = n + 1').bind(net, day), env.DB.prepare('DELETE FROM pass_tries WHERE slot >= 1000000 AND slot < ?').bind(day - 2)]);
    const user = await one(env, 'SELECT * FROM users WHERE id = ?', id); await koruId(env, user);
    return { user: await one(env, 'SELECT * FROM users WHERE id = ?', id), label, made: true };
  }
  // sign in
  // wrong tries for an ID are counted per network, so a stranger can't lock the owner out; a higher cap counts every network
  const kid = normalKoruId(b.koruId), hour = Math.floor(now / HOUR), net = 'net|' + await netOf(env, req, 'koru', hour), idk = 'id|' + kid + '|' + net.slice(4, 16), ida = 'ida|' + kid;
  const t = await tries(env, kid ? [net, idk, ida] : [net], hour);
  if ((t[net] || 0) >= PER_NET || (t[idk] || 0) >= PER_ID || (t[ida] || 0) >= PER_ID * 10) return { error: err(429, 'Too many wrong tries. Wait an hour, then try again.') };
  const row = kid ? await one(env, 'SELECT u.id, p.hash, p.salt, p.iters FROM users u JOIN passwords p ON p.user_id = u.id WHERE u.koru_id = ?', kid) : null;
  const ok = row ? await matches(env, row, b.password || '') : (await derive(env, String(b.password || ''), new Uint8Array(16), Number(env.PASS_ITERS) || ITERS), false);   // as slow either way
  if (!ok) { await count(env, kid ? [net, idk, ida] : [net], hour); return { error: err(400, 'That Koru ID and password don\'t match.') }; }
  return { user: await one(env, 'SELECT * FROM users WHERE id = ?', row.id), label };
}

// signed in: is there a password, set it, change it
export async function myPassword({ env, req, me, h }) {
  if (!env.PASSWORD_PEPPER || env.PASSWORD_PEPPER.length < 32) return err(503, 'Koru ID sign-in isn\'t set up on the server yet.');
  const { one, body } = h, b = await body(req), now = Date.now(), hour = Math.floor(now / HOUR), k = 'me|' + me.id;
  const row = await one(env, 'SELECT hash, salt, iters FROM passwords WHERE user_id = ?', me.id);
  if (row) {
    if (((await tries(env, [k], hour))[k] || 0) >= PER_ID) return err(429, 'Too many wrong tries. Wait an hour, then try again.');
    if (!(await matches(env, row, b.current || ''))) { await count(env, [k], hour); return err(400, 'Your current password isn\'t right.'); }
  }
  // adding a first password to a Google or GitHub account: with two-step sign-in on, its code too (a stolen session can't add a way back in)
  if (!row && !(await codeOk(env, me.id, b.code))) return json({ error: b.code ? 'That code isn\'t right.' : 'Type the 6-digit code from your authenticator app too.', needCode: true }, 403);
  const kid = await h.koruId(env, me), bad = weak(b.password, kid); if (bad) return err(400, bad);
  await env.DB.batch([await store(env, me.id, b.password, now), ...(row ? [env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND hash != ?').bind(me.id, me.s_hash)] : [])]);
  return json({ ok: true, koruId: kid, changed: !!row });
}
export const hasPassword = async (env, me) => !!(await env.DB.prepare('SELECT 1 AS x FROM passwords WHERE user_id = ?').bind(me.id).first('x'));
