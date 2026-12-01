// Sign in with Google (device flow: Koru shows a code, you type it on google.com/device), next to GitHub's.
//
// Set GOOGLE_CLIENT_ID (public) and the GOOGLE_CLIENT_SECRET secret to turn it on; without both it isn't offered.
// Koru keeps only Google's anonymous account number ("sub"). The email isn't asked for, and the Google name is
// handed to the app once, as a suggestion for the name field; it isn't stored. The Google token is dropped.
//
// A Google account is a Koru account of its own. It's never joined to a GitHub one by email or name.
import { json, err, rand } from './util.js';

const PREFIX = 'g.';   // marks our device codes, so /auth/poll knows who to ask
export const googleOn = env => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const isGoogleDevice = d => typeof d === 'string' && d.startsWith(PREFIX);
// Google people get a login GitHub can't hand out (it has a dot), so it can never be mistaken for a GitHub person
export const GOOGLE_LOGIN = /^google\.[a-z2-9]{10}$/;

const oauth = env => (env.GOOGLE_OAUTH || 'https://oauth2.googleapis.com').replace(/\/+$/, '');
const info = env => (env.GOOGLE_INFO || 'https://openidconnect.googleapis.com').replace(/\/+$/, '');
async function form(url, b) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(b) });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, j };
}

export async function googleStart(env) {
  if (!googleOn(env)) return err(503, 'Google sign-in isn\'t set up on this server yet.');
  const { status, j } = await form(oauth(env) + '/device/code', { client_id: env.GOOGLE_CLIENT_ID, scope: 'openid profile' });
  if (status !== 200 || !j.device_code || !j.user_code) { console.error('google start', status, j.error || ''); return err(502, 'Google didn\'t answer. Try again in a moment.'); }
  return json({ device: PREFIX + j.device_code, code: j.user_code, url: 'https://www.google.com/device', interval: j.interval || 5, expires: j.expires_in || 1800, provider: 'google' });
}

// -> { wait } | { error, status } | { sub, name }
export async function googlePoll(env, device) {
  if (!googleOn(env)) return { status: 503, error: 'Google sign-in isn\'t set up on this server yet.' };
  const { j } = await form(oauth(env) + '/token', { client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, device_code: device.slice(PREFIX.length), grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
  if (j.error === 'authorization_pending') return { wait: {} };
  if (j.error === 'slow_down') return { wait: { interval: 10 } };
  if (j.error === 'expired_token' || j.error === 'invalid_grant') return { status: 410, error: 'The code ran out. Start again.' };
  if (j.error === 'access_denied') return { status: 403, error: 'Sign-in was cancelled on Google.' };
  if (!j.access_token) { console.error('google poll', j.error || 'no token'); return { status: 502, error: 'Google sign-in didn\'t work. Try again.' }; }
  const r = await fetch(info(env) + '/v1/userinfo', { headers: { Authorization: 'Bearer ' + j.access_token } });
  let p = {}; try { p = await r.json(); } catch {}
  if (r.status !== 200 || !/^\d{5,40}$/.test(String(p.sub || ''))) return { status: 502, error: 'Couldn\'t read your Google account. Try again.' };
  return { sub: String(p.sub), name: typeof p.name === 'string' ? p.name : '' };
}

// the Koru person behind a Google account, made on the first sign-in
export async function googleUser(env, sub) {
  const find = () => env.DB.prepare('SELECT u.* FROM identities i JOIN users u ON u.id = i.user_id WHERE i.provider = ? AND i.subject = ?').bind('google', sub).first();
  let u = await find();
  for (let i = 0; !u && i < 5; i++) {
    const t = Date.now(), n = crypto.getRandomValues(new Uint32Array(2));
    const id = 1e11 + ((n[0] * 1024 + (n[1] & 1023)) % 8e11);   // GitHub ids are far below this, and ids stay within 12 digits
    try {
      await env.DB.batch([
        env.DB.prepare('INSERT INTO users (id, login, name, avatar, joined, updated) VALUES (?, ?, NULL, NULL, ?, ?)').bind(id, 'google.' + rand(10), t, t),
        env.DB.prepare('INSERT INTO identities (provider, subject, user_id, created) VALUES (?, ?, ?, ?)').bind('google', sub, id, t)
      ]);
    } catch (e) { if (!/UNIQUE|constraint/i.test(String(e?.message))) throw e; }   // the same person twice at once, or a taken id: look again
    u = await find();
  }
  return u;
}
