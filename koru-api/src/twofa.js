// Two-step sign-in: after Google, GitHub, a Team ID or a Koru ID and password, a 6-digit code from an authenticator app
// (Google Authenticator, Microsoft Authenticator, 2FAS, Aegis…). Standard TOTP (RFC 6238: SHA-1, 30 seconds, 6 digits).
//
// POST /me/2fa/setup            signed in: a new key to add to the app (not on until a code from it is checked)
// POST /me/2fa/on {code}        turns it on with a code from the app; answers 10 one-time backup codes, shown once
// POST /me/2fa/off {code}       turns it off (a code from the app or a backup code)
// POST /me/2fa/backup {code}    10 new backup codes (the old ones stop working)
// POST /auth/2fa {challenge, code}   finishes a sign-in that answered { twofa: true, challenge }
//
// The key is kept encrypted (AES-GCM, with a key made from PASSWORD_PEPPER, which isn't in the database). A code works once
// (the step it belongs to is remembered), only the hashes of backup codes are kept, and wrong codes are limited per sign-in
// (5) and per account (10 an hour). Waiting sign-ins last 10 minutes and only the hash of their ticket is kept.
import { json, err, clean, sha256, rand } from './util.js';

const STEP = 30, DIGITS = 6, WAIT_MS = 10 * 60e3, HOUR = 3600e3, PER_WAIT = 5, PER_USER = 10, BACKUPS = 10;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', A = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const b32 = bytes => { let bits = 0, v = 0, out = ''; for (const b of bytes) { v = (v << 8) | b; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(v << (5 - bits)) & 31]; return out; };
const unb32 = s => { let bits = 0, v = 0; const out = []; for (const c of s.replace(/[=\s]/g, '').toUpperCase()) { const i = B32.indexOf(c); if (i < 0) continue; v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return new Uint8Array(out); };
const backupCode = () => { const out = []; while (out.length < 10) for (const b of crypto.getRandomValues(new Uint8Array(20))) { if (b < 240 && out.length < 10) out.push(A[b % 30]); } return out.slice(0, 5).join('') + '-' + out.slice(5).join(''); };
const normBackup = s => clean(s, 30).toUpperCase().replace(/[^0-9A-Z]/g, '');
const ready = env => !!env.PASSWORD_PEPPER && env.PASSWORD_PEPPER.length >= 32;

async function aes(env) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.PASSWORD_PEPPER), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('koru-twofa'), info: new TextEncoder().encode('totp key v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const toB64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function seal(env, bytes) { const iv = crypto.getRandomValues(new Uint8Array(12)); return toB64(iv) + '.' + toB64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(env), bytes)); }
async function open(env, s) { const [iv, ct] = String(s).split('.'); return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, await aes(env), fromB64(ct))); }

export async function totp(key, step) {
  const msg = new ArrayBuffer(8), dv = new DataView(msg); dv.setUint32(0, Math.floor(step / 2 ** 32)); dv.setUint32(4, step >>> 0);
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', k, msg)), o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** DIGITS).padStart(DIGITS, '0');
}
export const stepNow = (t = Date.now()) => Math.floor(t / 1000 / STEP);

// the step a code belongs to (this one, or one either side for clocks that are a little off), or 0
async function stepOf(key, code, after, now) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== DIGITS) return 0;
  for (const s of [now, now - 1, now + 1]) if (s > after && await totp(key, s) === c) return s;
  return 0;
}
const row = (env, uid) => env.DB.prepare('SELECT * FROM twofa WHERE user_id = ?').bind(uid).first();
export async function twofaOn(env, uid) { try { return !!(await env.DB.prepare('SELECT on_at FROM twofa WHERE user_id = ? AND on_at IS NOT NULL').bind(uid).first()); } catch { return false; } }

// checks a code from the app, or a backup code (used up); true if it's right
async function check(env, r, code) {
  const now = stepNow(), s = await stepOf(await open(env, r.secret), code, r.last_step || 0, now);
  if (s) { const u = await env.DB.prepare('UPDATE twofa SET last_step = ?, updated = ? WHERE user_id = ? AND last_step < ?').bind(s, Date.now(), r.user_id, s).run(); return (u.meta?.changes || 0) === 1; }
  const b = normBackup(code); if (b.length !== 10) return false;
  const list = JSON.parse(r.backup || '[]'), h = await sha256('koru-backup|' + b), i = list.indexOf(h);
  if (i < 0) return false;
  list.splice(i, 1);
  const u = await env.DB.prepare("UPDATE twofa SET backup = ?, updated = ? WHERE user_id = ? AND COALESCE(backup, '[]') = ?").bind(JSON.stringify(list), Date.now(), r.user_id, r.backup || '[]').run();
  return (u.meta?.changes || 0) === 1;
}
const userKey = uid => 'tf:' + uid, hourSlot = () => Math.floor(Date.now() / HOUR);
// for other places that ask again (adding a first password): true when two-step sign-in is off, or the code is right
export async function codeOk(env, uid, code) {
  if (!ready(env)) return true;
  const r = await row(env, uid).catch(() => null); if (!r?.on_at) return true;
  if (!code || await wrongSoFar(env, uid) >= PER_USER) return false;
  if (await check(env, r, code)) return true;
  await env.DB.prepare('INSERT INTO pass_tries (k, slot, n) VALUES (?, ?, 1) ON CONFLICT (k, slot) DO UPDATE SET n = n + 1').bind(userKey(uid), hourSlot()).run();
  return false;
}
async function wrongSoFar(env, uid) { const r = await env.DB.prepare('SELECT n FROM pass_tries WHERE k = ? AND slot = ?').bind(userKey(uid), hourSlot()).first(); return r?.n || 0; }
const countWrong = (env, uid) => env.DB.prepare('INSERT INTO pass_tries (k, slot, n) VALUES (?, ?, 1) ON CONFLICT (k, slot) DO UPDATE SET n = n + 1').bind(userKey(uid), hourSlot()).run();
async function newBackups(env) { const codes = Array.from({ length: BACKUPS }, backupCode); return { codes, hashes: await Promise.all(codes.map(c => sha256('koru-backup|' + normBackup(c)))) }; }

// after a sign-in that worked: with two-step sign-in on, a ticket for the code instead of a session. null when it's off.
export async function gate(env, user, { via = null, label = null, extra = {} } = {}) {
  if (!await twofaOn(env, user.id)) return null;
  const challenge = rand(40), now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM twofa_wait WHERE created < ?').bind(now - WAIT_MS),
    env.DB.prepare('INSERT INTO twofa_wait (hash, user_id, via, label, extra, created) VALUES (?, ?, ?, ?, ?, ?)').bind(await sha256(challenge), user.id, via, label, JSON.stringify(extra || {}), now)
  ]);
  return json({ twofa: true, challenge, name: user.nick || user.name || null }, 200, { 'Cache-Control': 'no-store' });
}

// POST /auth/2fa: gives { user, via, label, extra } or { error }
export async function twofaFinish({ env, req, h }) {
  if (!ready(env)) return { error: err(503, 'Two-step sign-in isn\'t set up on the server yet.') };
  const b = await h.body(req);
  if (typeof b.challenge !== 'string' || b.challenge.length > 80) return { error: err(400, 'Bad request') };
  const hash = await sha256(b.challenge), w = await env.DB.prepare('SELECT * FROM twofa_wait WHERE hash = ?').bind(hash).first();
  if (!w || w.created < Date.now() - WAIT_MS) return { error: err(410, 'That sign-in ran out. Start again.') };
  const r = await row(env, w.user_id);
  if (!r?.on_at) { await env.DB.prepare('DELETE FROM twofa_wait WHERE hash = ?').bind(hash).run(); return { error: err(410, 'Start the sign-in again.') }; }
  if (await wrongSoFar(env, w.user_id) >= PER_USER) return { error: err(429, 'Too many wrong codes. Wait an hour and try again.') };
  if (!await check(env, r, b.code)) {
    await countWrong(env, w.user_id);
    if (w.tries + 1 >= PER_WAIT) { await env.DB.prepare('DELETE FROM twofa_wait WHERE hash = ?').bind(hash).run(); return { error: err(403, 'Too many wrong codes. Start the sign-in again.') }; }
    await env.DB.prepare('UPDATE twofa_wait SET tries = tries + 1 WHERE hash = ?').bind(hash).run();
    return { error: err(403, 'That code isn\'t right. Use the newest code in your app.') };
  }
  await env.DB.prepare('DELETE FROM twofa_wait WHERE hash = ?').bind(hash).run();   // a ticket works once
  const user = await h.one(env, 'SELECT * FROM users WHERE id = ?', w.user_id);
  if (!user) return { error: err(410, 'Start the sign-in again.') };
  let extra = {}; try { extra = JSON.parse(w.extra || '{}') || {}; } catch {}
  return { user, via: w.via, label: w.label, extra };
}

// /me/2fa/…: set up, turn on, turn off, new backup codes
export async function myTwofa({ env, req, me, path, h }) {
  if (!ready(env)) return err(503, 'Two-step sign-in isn\'t set up on the server yet.');
  const now = Date.now(), r = await row(env, me.id), b = await h.body(req);
  if (path === '/me/2fa/setup') {
    if (r?.on_at) return err(409, 'Two-step sign-in is already on. Turn it off first to use a new app.');
    const key = crypto.getRandomValues(new Uint8Array(20)), secret = b32(key);
    await env.DB.prepare('INSERT INTO twofa (user_id, secret, on_at, last_step, backup, updated) VALUES (?1, ?2, NULL, 0, \'[]\', ?3) ON CONFLICT (user_id) DO UPDATE SET secret = ?2, on_at = NULL, last_step = 0, backup = \'[]\', updated = ?3').bind(me.id, await seal(env, key), now).run();
    const who = clean(me.nick || me.name || me.login || 'Koru', 40);
    return json({ secret: secret.replace(/(.{4})/g, '$1 ').trim(), uri: `otpauth://totp/${encodeURIComponent('Koru:' + who)}?secret=${secret}&issuer=Koru&digits=${DIGITS}&period=${STEP}` }, 200, { 'Cache-Control': 'no-store' });
  }
  if (await wrongSoFar(env, me.id) >= PER_USER) return err(429, 'Too many wrong codes. Wait an hour and try again.');
  if (path === '/me/2fa/on') {
    if (!r) return err(409, 'Start the setup first.');
    if (r.on_at) return err(409, 'Two-step sign-in is already on.');
    const s = await stepOf(await open(env, r.secret), b.code, 0, stepNow());
    if (!s) { await countWrong(env, me.id); return err(403, 'That code isn\'t right. Check the time on your phone is set automatically, and use the newest code.'); }
    const { codes, hashes } = await newBackups(env);
    await env.DB.prepare('UPDATE twofa SET on_at = ?, last_step = ?, backup = ?, updated = ? WHERE user_id = ?').bind(now, s, JSON.stringify(hashes), now, me.id).run();
    return json({ on: true, backup: codes }, 200, { 'Cache-Control': 'no-store' });
  }
  if (path === '/me/2fa/off' || path === '/me/2fa/backup') {
    if (!r?.on_at) return err(409, 'Two-step sign-in is off.');
    if (!await check(env, r, b.code)) { await countWrong(env, me.id); return err(403, 'That code isn\'t right.'); }
    if (path === '/me/2fa/off') { await env.DB.prepare('DELETE FROM twofa WHERE user_id = ?').bind(me.id).run(); return json({ on: false }); }
    const { codes, hashes } = await newBackups(env);
    await env.DB.prepare('UPDATE twofa SET backup = ?, updated = ? WHERE user_id = ?').bind(JSON.stringify(hashes), now, me.id).run();
    return json({ backup: codes }, 200, { 'Cache-Control': 'no-store' });
  }
  return err(404, 'Not found');
}
// for /me: on or off, and how many backup codes are left
export async function twofaState(env, uid) { try { const r = await row(env, uid); return r?.on_at ? { on: true, backupLeft: JSON.parse(r.backup || '[]').length } : { on: false }; } catch { return { on: false }; } }
