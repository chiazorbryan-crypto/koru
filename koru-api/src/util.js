// Small helpers shared by the Worker and the Durable Objects.

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization'
};
export const json = (o, status = 200, extra = {}) =>
  new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', ...CORS, ...extra } });
export const err = (status, error) => json({ error }, status);

// Thrown inside handlers to answer with an error straight away.
export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export const fail = (status, msg) => { throw new HttpError(status, msg); };

const ALPHA = 'abcdefghijkmnpqrstuvwxyz23456789';
export const rand = n => { const b = crypto.getRandomValues(new Uint8Array(n)); return [...b].map(x => ALPHA[x % ALPHA.length]).join(''); };
// an IPv6 home gets a whole range of addresses (a /64): limits count the range, not one address
export const network = ip => { ip = String(ip || ''); if (!ip.includes(':')) return ip; const [a, b] = ip.split('%')[0].split('::'), A = a ? a.split(':') : [], B = b ? b.split(':') : [];
  return (b === undefined ? A : [...A, ...Array(Math.max(0, 8 - A.length - B.length)).fill('0'), ...B]).slice(0, 4).map(x => (parseInt(x, 16) || 0).toString(16)).join(':'); };
export const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
export const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);

export const CONV_RE = /^[a-z2-9]{8}$/, DEV_RE = /^[a-zA-Z0-9_-]{6,40}$/, LOGIN_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/, MEDIA_RE = /^[a-z2-9]{20}$/;
export const STATUSES = ['online', 'idle', 'dnd', 'invisible'];
export const ROLES = ['owner', 'admin', 'member'];
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
export const AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg'];
export const MAX_MEDIA = 14 * 1024 * 1024;

export const prof = u => { try { return JSON.parse(u.profile || '{}') || {}; } catch { return {}; } };
// the Koin store's frame, name effect and premium theme someone shows (set only through koins.js, which checks they own it)
const LOOK_RE = { frame: /^frame\.[a-z0-9-]{1,30}$/, name: /^name\.[a-z0-9-]{1,30}$/, theme: /^theme\.[a-z0-9-]{1,30}$/ };
// creator items (market.js) carry what's needed to draw them; one whose picture or colours don't check out is dropped
const MK_RE = /^(theme|name|frame|badge)\.mk-[a-z0-9]{10}$/, MK_PIC = /^(https:\/\/koru-api(-dev)?\.koru-app\.workers\.dev|http:\/\/(127\.0\.0\.1|localhost):\d{2,5})\/v1\/market\/pic\/mk\/[a-z0-9.-]{1,40}\/[a-z0-9]{8,24}\.(png|webp|gif)$/;
export const lookExtra = (l, o) => {
  if (o.frame && MK_RE.test(o.frame)) { if (MK_PIC.test(l.frameImg || '')) o.frameImg = l.frameImg; else delete o.frame; }
  if (typeof l.badge === 'string' && MK_RE.test(l.badge) && l.badge.startsWith('badge.') && MK_PIC.test(l.badgeImg || '')) { o.badge = l.badge; o.badgeImg = l.badgeImg; } else delete o.badge;
  if (o.name && MK_RE.test(o.name)) { const c = Array.isArray(l.nameColors) ? l.nameColors.filter(x => /^#[0-9a-f]{6}$/i.test(x || '')).slice(0, 3) : []; if (c.length >= 2) { o.nameColors = c.map(x => x.toLowerCase()); if (l.nameMove === true) o.nameMove = true; } else delete o.name; }
  return o;
};
const lookOf = l => { const o = {}; if (l && typeof l === 'object') { for (const k of Object.keys(LOOK_RE)) if (typeof l[k] === 'string' && LOOK_RE[k].test(l[k])) o[k] = l[k]; if (o.frame === 'frame.custom' && /^#[0-9a-f]{6}$/i.test(l.frameColor || '')) o.frameColor = l.frameColor.toLowerCase(); lookExtra(l, o); } return Object.keys(o).length ? o : null; };   // the custom frame's colour comes with it
// how someone shows up in lists
// earned badges (badges.js), in the order they're shown; anything else in a profile's `earned` is ignored
export const EARNED_IDS = ['team', 'creator', 'supporter', 'early', 'streak365', 'streak100', 'streak30', 'streak7', 'ch5000', 'ch1000', 'ch100'];
const earnedOf = e => Array.isArray(e) ? EARNED_IDS.filter(id => e.includes(id)) : [];
export const person = u => {
  const p = prof(u), earned = earnedOf(p.earned);
  return { id: u.id, login: u.login, name: u.nick || u.name || u.login, avatar: p.avatar || u.avatar || null, status: STATUSES.includes(p.status) ? p.status : 'online', custom: p.custom || '', color: p.color || null, ...(lookOf(p.look) ? { look: lookOf(p.look) } : {}), ...(earned.length ? { earned } : {}) };
};
// the full profile card
export const card = u => { const p = prof(u); return { ...person(u), bio: p.bio || '', pronouns: p.pronouns || '', banner: p.banner || null, theme: p.theme || null, joined: u.joined || null, stats: p.stats || null }; };

// a picture people may use: one uploaded here (or on the old server, until it's retired), a GitHub picture,
// or a meme picture (stickers only)
export const okPicture = (url, origin, memes, legacy = []) => typeof url === 'string' && url.length <= 300 && (
  url.startsWith(origin + '/media/') || legacy.some(o => url.startsWith(o + '/media/')) ||
  url.startsWith('https://avatars.githubusercontent.com/') ||
  (memes && (/^https:\/\/i\.imgflip\.com\/[\w.]+$/.test(url) || /^https:\/\/media\.giphy\.com\/media\/\w+\/200\.gif$/.test(url))));

// ---- short-lived WebSocket tickets (so the long-lived sign-in token never goes in a URL) ----
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}
// A ticket is bound to one person and one device and lasts 60 s. Koru sends it as a WebSocket subprotocol
// ("ticket.<ticket>"), so it never appears in a URL or a log line.
export async function makeTicket(secret, userId, device, ttlMs = 60_000) {
  const body = `${userId}.${Date.now() + ttlMs}.${device}`;
  return `${body}.${await hmac(secret, body)}`;
}
export async function readTicket(secret, ticket) {
  const m = /^(\d{1,12})\.(\d{10,16})\.([A-Za-z0-9_-]{6,40})\.([\w-]{43})$/.exec(ticket || '');
  if (!m || Number(m[2]) < Date.now()) return null;
  const want = await hmac(secret, `${m[1]}.${m[2]}.${m[3]}`);
  let diff = want.length ^ m[4].length;
  for (let i = 0; i < Math.min(want.length, m[4].length); i++) diff |= want.charCodeAt(i) ^ m[4].charCodeAt(i);
  return diff === 0 ? { user: Number(m[1]), device: m[3] } : null;
}
export const WS_PROTOCOL = 'koru.v1';

// Studio, published works and Team IDs: the test server, and live with STUDIO=1
export const studioOn = env => env.ENVIRONMENT === 'dev' || env.STUDIO === '1';
