// Koru API: Koru's own backend (sign-in, chat, profiles, media, notifications, account sync).
//
// Every route works at /v1/... (use this from now on) and also at the old unversioned path, so Koru 1.x keeps
// working by only changing the server address. Studio will add its own /v1/studio/... routes on the same
// sign-in and database later.
//
// Where things live:
//  - D1 (SQL, migrations/): people, sessions, crews/DMs and who's in them with their role, invites, blocks,
//    reports, media records, notifications, audit log.
//  - Conversation Durable Object (one per crew or DM): the messages and the live connections.
//  - Vault Durable Object (one per person): account sync files.
//  - R2: uploaded pictures, GIFs and voice messages.
import { chatFull } from './limits.js';
import { studioOn } from './util.js';
import { earnedFor, refreshEarned } from './badges.js';
import { Conversation } from './conversation.js';
import { Vault } from './vault.js';
import { studio } from './studio.js';
import { koruId, teamOf, teamLogin } from './ids.js';
import { catalogue } from './catalogue.js';
import { recruitPublic } from './recruit.js';
import { countOpen, countDay } from './active.js';
import { passwordAuth, myPassword, hasPassword } from './password.js';
import { gate, twofaFinish, myTwofa, twofaState } from './twofa.js';
import { comments, commentList } from './comments.js';
import { koins, koinsPublic } from './koins.js';
import { pic as mkPic } from './market.js';
import { finance, nightly } from './finance.js';
import { pay, payPublic, settlePending } from './pay.js';
import { friends, friendsOf, ensureDm, areFriends, openCard, unfriend, crewsToFriends } from './friends.js';
import { googleOn, googleStart, googlePoll, googleUser, isGoogleDevice, GOOGLE_LOGIN } from './google.js';
import {
  CORS, json, err, HttpError, fail, rand, sha256, clean, person, card, prof, okPicture, makeTicket, readTicket, WS_PROTOCOL,
  CONV_RE, DEV_RE, LOGIN_RE, MEDIA_RE, STATUSES, IMAGE_TYPES, AUDIO_TYPES, MAX_MEDIA
} from './util.js';

export { Conversation, Vault };

const UA = 'Koru-API';
// A session ends after 30 days without use, and after 180 days no matter what (then you sign in again).
const DAY = 86400e3, IDLE_DAYS = 30, MAX_DAYS = 180, TOUCH_MS = 3600e3;
const nextExpiry = (created, now) => Math.min(now + IDLE_DAYS * DAY, created + MAX_DAYS * DAY);
const MAX_CREWS_OWNED = 20, UPLOADS_PER_HOUR = 60;
const NOTIFY_KINDS = ['added', 'removed', 'role', 'joined', 'report', 'studio', 'friend_request', 'friend_accept'];

const ghWeb = env => (env.GH_WEB || 'https://github.com').replace(/\/+$/, '');
const ghApi = env => (env.GH_API || 'https://api.github.com').replace(/\/+$/, '');
const convStub = (env, id) => env.CONV.get(env.CONV.idFromName(id));
const vault = (env, uid) => env.VAULT.get(env.VAULT.idFromName('u' + uid));
const maxMembers = env => Math.max(2, Math.min(1000, Number(env.MAX_MEMBERS) || 100));
const legacy = env => (env.LEGACY_ORIGINS || '').split(/\s+/).filter(Boolean);
const body = async req => { try { return await req.json(); } catch { return {}; } };

async function ghForm(env, path, b) {
  const r = await fetch(ghWeb(env) + path, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA }, body: new URLSearchParams(b) });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, j };
}
async function ghGet(env, path, token) {
  const r = await fetch(ghApi(env) + path, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': UA, ...(token ? { Authorization: 'Bearer ' + token } : {}) } });
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, j };
}

// ---------------- database helpers ----------------
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const run = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).run();
const audit = (env, actor, action, target, data) => run(env, 'INSERT INTO audit_log (actor, action, target, data, at) VALUES (?, ?, ?, ?, ?)', actor, action, String(target ?? ''), data ? JSON.stringify(data) : null, Date.now());

async function notify(env, userId, kind, data) {
  const p = await one(env, 'SELECT prefs FROM notification_prefs WHERE user_id = ?', userId);
  let prefs = {}; try { prefs = JSON.parse(p?.prefs || '{}'); } catch {}
  if (prefs[kind] === false) return;
  await run(env, 'INSERT INTO notifications (user_id, kind, data, created) VALUES (?, ?, ?, ?)', userId, kind, JSON.stringify(data || {}), Date.now());
}

async function saveUser(env, u) {
  const t = Date.now();
  await run(env, 'INSERT INTO users (id, login, name, avatar, joined, updated) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET login = excluded.login, name = excluded.name, avatar = excluded.avatar, updated = excluded.updated',
    u.id, u.login, u.name, u.avatar, t, t);
  return one(env, 'SELECT * FROM users WHERE id = ?', u.id);
}

// who's signed in: a session token in the Authorization header (never in a URL)
async function session(env, token) {
  if (!token || token.length !== 40) return null;
  const hash = await sha256(token);
  const r = await one(env, 'SELECT u.*, s.hash AS s_hash, s.created AS s_created, s.last AS s_last, s.expires AS s_expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ?', hash);
  if (!r) return null;
  const now = Date.now();
  if (r.s_expires < now) { await run(env, 'DELETE FROM sessions WHERE hash = ?', hash); return null; }
  // refreshed at most once an hour (the old server wrote on every single request)
  if (now - r.s_last > TOUCH_MS) await run(env, 'UPDATE sessions SET last = ?, expires = ? WHERE hash = ?', now, nextExpiry(r.s_created, now), hash);
  return r;
}
// a new session after a sign-in that worked, or with two-step sign-in on, a ticket for its code first (twofa.js)
async function newSession(env, user, { label = null, via = null, extra = {}, checked = false } = {}) {
  if (!checked) { const g = await gate(env, user, { via, label, extra }); if (g) return g; }
  const token = rand(40), t = Date.now();
  await run(env, 'INSERT INTO sessions (hash, user_id, label, created, last, expires, via) VALUES (?, ?, ?, ?, ?, ?, ?)', await sha256(token), user.id, label, t, t, nextExpiry(t, t), via);
  return json({ token, user: person(user), ...extra }, 200, { 'Cache-Control': 'no-store' });
}
// ADMIN_IDS: account numbers (a GitHub login can be renamed and taken by someone else, a number can't)
const isAdmin = (env, u) => u.roles?.split(' ').includes('admin') || (env.ADMIN_IDS || '').split(/[\s,]+/).filter(Boolean).includes(String(u.id));

// a conversation with its people and their roles
async function convFull(env, id) {
  const c = await one(env, 'SELECT * FROM conversations WHERE id = ?', id);
  if (!c) return null;
  const rows = await all(env, 'SELECT u.*, m.role FROM conversation_members m JOIN users u ON u.id = m.user_id WHERE m.conversation_id = ? ORDER BY m.added', id);
  const out = { id: c.id, kind: c.kind, name: c.name, image: c.image || null, owner: c.owner, members: rows.map(r => ({ ...person(r), role: r.role })) };
  // a direct message is open only while the two are friends (blocking ends that)
  if (c.kind === 'dm') { out.closed = rows.length < 2 || !(await areFriends(one, env, rows[0].id, rows[1].id)); if (out.closed) out.members = out.members.map(x => ({ ...x, status: 'offline', custom: '' })); }
  return out;
}
// how one person sees it: a DM is named after the other person
const viewOf = (c, viewer) => {
  if (c.kind !== 'dm') return c;
  const other = c.members.find(m => m.id !== viewer) || c.members[0];
  return { ...c, name: other?.name || 'Direct message', image: other?.avatar || null };
};
const convsFor = async (env, userId) => (await convsRaw(env, userId)).map(c => viewOf(c, userId));
async function convsRaw(env, userId) {
  const convs = await all(env, 'SELECT c.* FROM conversation_members m JOIN conversations c ON c.id = m.conversation_id WHERE m.user_id = ? ORDER BY c.created', userId);
  if (!convs.length) return [];
  const rows = await all(env, `SELECT m.conversation_id AS cid, m.role, u.* FROM conversation_members m JOIN users u ON u.id = m.user_id
    WHERE m.conversation_id IN (SELECT conversation_id FROM conversation_members WHERE user_id = ?) ORDER BY m.added`, userId);
  const by = new Map();
  for (const r of rows) { if (!by.has(r.cid)) by.set(r.cid, []); by.get(r.cid).push({ ...person(r), role: r.role }); }
  const mine = new Set((await all(env, 'SELECT low, high FROM friends WHERE (low = ?1 OR high = ?1) AND state = \'friends\'', userId)).map(f => f.low + ':' + f.high));
  return convs.map(c => ({ id: c.id, kind: c.kind, ...(c.kind === 'dm' ? { closed: !mine.has(c.dm_key) } : {}), name: c.name, image: c.image || null, owner: c.owner, members: (by.get(c.id) || []).map(x => c.kind === 'dm' && !mine.has(c.dm_key) ? { ...x, status: 'offline', custom: '' } : x) }));
}
const H = { one, all, run, audit, notify, body, tell, blocked };
async function roleIn(env, convId, userId) { return (await one(env, 'SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ?', convId, userId))?.role || null; }
async function tell(env, id, removed = null) {
  const c = await convFull(env, id);
  await convStub(env, id).setMembers(c || { deleted: true }, removed);
  return c;
}
// (a few queries however many chats someone has: a Worker may only make 50)
async function tellAll(env, userId) { for (const c of await convsRaw(env, userId)) await convStub(env, c.id).setMembers(c); }
async function blocked(env, a, b) { return !!(await one(env, 'SELECT 1 AS x FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)', a, b, b, a)); }
async function ghUser(env, login) {
  login = clean(login, 40).trim().replace(/^@/, '');
  if (/^koru_[a-z0-9]{8}$/i.test(login)) return (await one(env, 'SELECT * FROM users WHERE login = ? COLLATE NOCASE', login)) || fail(404, 'Nobody in Koru has that username.');   // a Team ID account
  if (GOOGLE_LOGIN.test(login.toLowerCase())) return (await one(env, 'SELECT * FROM users WHERE login = ?', login.toLowerCase())) || fail(404, 'There\'s nobody called ' + login + '.');
  if (!LOGIN_RE.test(login)) fail(400, 'That isn\'t a GitHub username.');
  const known = await one(env, 'SELECT * FROM users WHERE login = ? COLLATE NOCASE', login);
  if (known) return known;
  const gh = await ghGet(env, '/users/' + encodeURIComponent(login));
  if (gh.status === 404) fail(404, 'There\'s no GitHub user called ' + login + '.');
  if (gh.status !== 200 || !gh.j?.id) fail(502, 'Couldn\'t look that person up on GitHub. Try again.');
  if (gh.j.type !== 'User') fail(400, login + ' is an organisation, not a person.');
  return saveUser(env, { id: gh.j.id, login: gh.j.login, name: gh.j.name || gh.j.login, avatar: gh.j.avatar_url || null });
}

// ---------------- meme stickers (same as the old server) ----------------
const MEME_CATS = { trending: 'trending', speed: ['ishowspeed', 'ishowspeed speed', 'speed meme'], kai: ['kai cenat', 'kaicenat', 'kai cenat stream'], duke: ['duke dennis', 'amp duke dennis'], brainrot: ['brainrot', 'skibidi', 'aura meme', 'john pork'], reactions: ['reaction meme', 'shocked meme', 'side eye meme', 'crying laughing meme'], classics: 'classics' };
const CLASSICS = ['drake', 'distracted boyfriend', 'two buttons', 'woman yelling at cat', 'change my mind', 'expanding brain', 'left exit 12', 'uno draw 25', 'once again asking', 'disaster girl', "gru's plan", 'is this a pigeon', 'waiting skeleton', 'buff doge', 'always has been', 'monkey puppet', 'sad pablo', 'trade offer', 'epic handshake', 'anakin padme', 'batman slapping', 'running away balloon', 'hide the pain', 'this is fine', 'panik kalm', 'spider man pointing', 'spiderman pointing', 'they\'re the same picture', 'surprised pikachu', 'mocking spongebob', 'sleeping shaq', 'two guys on a bus', 'squidward', 'bike fall', 'clown applying makeup', 'think about it', 'boardroom meeting', 'roll safe', 'black girl wat', 'leonardo dicaprio cheers', 'blank nut button', 'grus plan', 'x, x everywhere', 'unsettled tom', 'guy holding cardboard sign', 'flex tape', 'tuxedo winnie'];
async function memes(env, url, origin, ctx) {
  const cat = url.searchParams.get('cat') || 'trending', q = clean(url.searchParams.get('q') || '', 50).trim().toLowerCase();
  const offset = Math.min(450, Math.max(0, Math.floor(Number(url.searchParams.get('offset')) / 50) * 50 || 0));
  if (!q && !MEME_CATS[cat]) return err(400, 'Unknown category');
  if (offset && !q && cat === 'classics') return json({ memes: [] });
  const cache = caches.default, key = new Request(origin + '/memes-cache-v3?' + new URLSearchParams({ ...(q ? { q } : { cat }), offset }));
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json', ...CORS } });
  let list;
  if (!q && cat === 'classics') {
    const r = await fetch('https://api.imgflip.com/get_memes', { headers: { 'User-Agent': UA } });
    const j = await r.json().catch(() => null);
    if (!j?.success) return err(502, 'Couldn\'t load memes right now.');
    list = j.data.memes.filter(x => CLASSICS.some(c => x.name.toLowerCase().includes(c)) && okPicture(x.url, origin, true)).map(x => ({ id: String(x.id), name: x.name, url: x.url, w: x.width, h: x.height }));
  } else {
    if (!env.GIPHY_KEY) return err(503, 'New memes aren\'t set up on the server yet. Classics still work.');
    const api = env.GIPHY_API || 'https://api.giphy.com', page = offset / 50;
    const queries = q ? [q] : MEME_CATS[cat] === 'trending' ? null : MEME_CATS[cat];
    const each = queries ? Math.ceil(50 / queries.length) : 50;
    const targets = queries ? queries.map(x => `${api}/v1/gifs/search?` + new URLSearchParams({ api_key: env.GIPHY_KEY, q: x, limit: String(each), offset: String(page * each), rating: q ? 'r' : 'pg-13', lang: 'en' }))
      : [`${api}/v1/gifs/trending?` + new URLSearchParams({ api_key: env.GIPHY_KEY, limit: '50', offset: String(offset), rating: 'pg-13' })];
    const got = await Promise.all(targets.map(t => fetch(t, { headers: { 'User-Agent': UA } }).then(r => r.ok ? r.json() : null).catch(() => null)));
    if (got.every(x => !Array.isArray(x?.data))) return err(502, 'Couldn\'t load memes right now.');
    const lists = got.map(x => x?.data || []), seen = new Set(), mixed = [];
    for (let i = 0; i < Math.max(...lists.map(l => l.length)); i++) for (const l of lists) { const x = l[i]; if (x && !seen.has(x.id)) { seen.add(x.id); mixed.push(x); } }
    list = mixed.filter(x => /^\w+$/.test(x.id || '')).map(x => { const im = x.images?.fixed_height || {}; return { id: 'g' + x.id, name: String(x.title || '').replace(/\s*GIF( by .*)?$/i, '').slice(0, 80) || 'GIF', url: `https://media.giphy.com/media/${x.id}/200.gif`, w: Number(im.width) || 200, h: Number(im.height) || 200 }; });
  }
  const res = json({ memes: list }, 200, { 'Cache-Control': 'public, max-age=' + (q ? 3600 : cat === 'trending' ? 3 * 3600 : 86400) });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

// ---------------- the router ----------------
export default {
  // every night (wrangler.toml [triggers]): our card payments and Paystack's are checked against each other (finance.js)
  async scheduled(event, env, ctx) { ctx.waitUntil(nightly(env, audit).catch(e => console.error('nightly check', e?.stack || e))); },
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try { return await route(req, env, ctx); }
    catch (e) {
      if (e instanceof HttpError) return err(e.status, e.message);
      console.error('koru-api error', req.method, new URL(req.url).pathname, e?.stack || e);
      return err(500, 'Something went wrong on the server.');
    }
  }
};

async function route(req, env, ctx) {
  const url = new URL(req.url), origin = url.origin, M = req.method;
  const path = url.pathname.replace(/^\/v1(?=\/)/, '');
  let m;

  if (path === '/' || path === '/health') return json({ ok: true, app: 'koru-api', version: 1, signIn: !!env.GITHUB_CLIENT_ID, teamSignIn: studioOn(env), google: googleOn(env), friends: true, open: env.OPEN === '1' });   // open: Koru moves over to this server by itself (together.js)

  // ---- uploaded files: public by their long random id, cached at the edge ----
  if ((m = path.match(/^\/media\/([a-z2-9]{20})$/)) && M === 'GET') {
    const cache = caches.default, key = new Request(origin + '/media/' + m[1]);
    const hit = await cache.match(key);
    if (hit) return hit;
    const obj = await env.MEDIA.get('m/' + m[1]);
    if (!obj) return err(404, 'Not found');
    const res = new Response(obj.body, { headers: { 'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", ...CORS } });
    ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  }
  if ((m = path.match(/^\/market\/pic\/(mk\/[a-z0-9.-]{1,40}\/[a-z0-9]{8,24}\.(?:png|webp|gif))$/)) && M === 'GET') return mkPic(env, m[1]);   // creator items' pictures (market.js)
  if (path === '/memes' && M === 'GET') return memes(env, url, origin, ctx);
  if (path === '/count/open' && M === 'POST') return countOpen(req, env);
  if (path === '/count/day' && M === 'POST') return countDay(req, env);
  if (path.startsWith('/koins/') && M === 'GET' && (path === '/koins/rates' || path === '/koins/items')) return koinsPublic({ env, path, M, ctx, url });
  if (path.startsWith('/pay/')) { const r = await payPublic({ env, req, path, M, audit }); if (r) return r; }   // Paystack's webhook and the after-payment page (pay.js)   // Koins: prices and currency rates   // how many people use Koru, nothing about them
  if (/^\/v1\/recruit(\/|$)/.test(url.pathname)) return recruitPublic({ env, req, path, M });   // joining the team: closed unless RECRUIT=1

  // ---- GitHub device sign-in ----
  if (!studioOn(env) && (url.pathname.startsWith('/v1/catalogue') || url.pathname.startsWith('/v1/studio') || path.startsWith('/studio') || path === '/auth/team')) return err(404, 'Not found');
  if (url.pathname.startsWith('/v1/catalogue')) return catalogue({ req, env, path, M, url, origin });   // published works, for Koru Reader
  if (path === '/auth/start' && M === 'POST') {
    if ((await body(req)).provider === 'google') return googleStart(env);
    if (!env.GITHUB_CLIENT_ID) return err(503, 'Sign-in isn\'t set up on the server yet.');
    const { status, j } = await ghForm(env, '/login/device/code', { client_id: env.GITHUB_CLIENT_ID, scope: '' });
    if (status !== 200 || !j.device_code) return err(502, j.error_description || 'GitHub didn\'t answer. Try again in a moment.');
    return json({ device: j.device_code, code: j.user_code, url: j.verification_uri, interval: j.interval || 5, expires: j.expires_in || 900 });
  }
  if (path === '/auth/poll' && M === 'POST') {
    const b = await body(req);
    if (typeof b.device !== 'string' || b.device.length > 200) return err(400, 'Bad request');
    if (isGoogleDevice(b.device)) {
      const g = await googlePoll(env, b.device);
      if (g.error) return err(g.status, g.error);
      if (g.wait) return json({ wait: true, ...g.wait });
      const gu = await googleUser(env, g.sub);
      if (!gu) return err(500, 'Couldn\'t make your account. Try again.');
      return newSession(env, gu, { label: clean(b.label || '', 60) || null, extra: { provider: 'google', suggest: gu.nick ? undefined : clean(g.name, 32) || undefined } });
    }
    const { j } = await ghForm(env, '/login/oauth/access_token', { client_id: env.GITHUB_CLIENT_ID, device_code: b.device, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
    if (j.error === 'authorization_pending') return json({ wait: true });
    if (j.error === 'slow_down') return json({ wait: true, interval: j.interval || 10 });
    if (j.error === 'expired_token') return err(410, 'The code ran out. Start again.');
    if (j.error === 'access_denied') return err(403, 'Sign-in was cancelled on GitHub.');
    if (!j.access_token) return err(502, j.error_description || 'GitHub sign-in didn\'t work. Try again.');
    const gh = await ghGet(env, '/user', j.access_token);   // then the GitHub token is dropped: Koru never keeps it
    if (gh.status !== 200 || !gh.j?.id) return err(502, 'Couldn\'t read your GitHub profile. Try again.');
    const u = await saveUser(env, { id: gh.j.id, login: gh.j.login, name: gh.j.name || gh.j.login, avatar: gh.j.avatar_url || null });
    return newSession(env, u, { label: clean(b.label || '', 60) || null });
  }

  // ---- signing in with a Team ID (the Koru team; no GitHub needed) ----
  if (path === '/auth/team' && M === 'POST') {
    const r = await teamLogin({ env, req, ctx, h: { one, run, audit, notify, body } });
    if (r.error) return r.error;
    return newSession(env, r.user, { label: r.label || null, via: 'team', extra: { named: !!r.user.nick, koruId: await koruId(env, r.user), team: teamOf(r.user) } });
  }
  // ---- a Koru ID and a password (password.js): register, or sign in ----
  if ((path === '/auth/register' || path === '/auth/koru') && M === 'POST') {
    const r = await passwordAuth({ env, req, path, h: { one, body }, koruId });
    if (r.error) return r.error;
    return newSession(env, r.user, { label: r.label || null, via: 'koru', extra: { named: !!r.user.nick, koruId: await koruId(env, r.user), team: teamOf(r.user), made: !!r.made } });
  }
  // ---- the second step of a sign-in with two-step sign-in on (twofa.js) ----
  if (path === '/auth/2fa' && M === 'POST') {
    const r = await twofaFinish({ env, req, h: { one, body } });
    if (r.error) return r.error;
    return newSession(env, r.user, { label: r.label, via: r.via, extra: r.extra, checked: true });
  }

  // ---- test sign-in: ONLY on the test server (ENVIRONMENT=dev plus the TEST_LOGIN_KEY secret). Makes fake people
  // "testerN" with ids from 9,000,000,000 up. The live server has neither setting, so this answers 404 there. ----
  if (path === '/test/login' && M === 'POST') {
    const k = req.headers.get('X-Test-Key') || '', want = env.TEST_LOGIN_KEY || '';
    if (env.ENVIRONMENT !== 'dev' || want.length < 32 || k !== want) return err(404, 'Not found');
    const b = await body(req), mm = /^tester(\d{1,6})$/.exec(b.login || '');
    if (!mm) return err(400, 'Bad test login');
    const u = await saveUser(env, { id: 9e9 + Number(mm[1]), login: b.login, name: 'Tester ' + mm[1], avatar: null });
    // staff roles for test people, only here on the test server
    if ('roles' in b) await run(env, 'UPDATE users SET roles = ? WHERE id = ?', ['reviewer', 'rights', 'legal', 'publisher', 'recruiter', 'member', 'finance', 'lead', 'owner'].filter(x => (Array.isArray(b.roles) ? b.roles : []).includes(x)).join(' '), u.id);
    const token = rand(40), t = Date.now();
    await run(env, 'INSERT INTO sessions (hash, user_id, label, created, last, expires) VALUES (?, ?, ?, ?, ?, ?)', await sha256(token), u.id, 'test', t, t, nextExpiry(t, t));
    return json({ token, user: person(u) });
  }

  // ---- WebSocket: needs a ticket (or, from Koru 1.x, the token) ----
  if ((m = path.match(/^\/crews\/([a-z2-9]{8})\/ws$/))) {
    if (req.headers.get('Upgrade') !== 'websocket') return err(426, 'Expected a WebSocket');
    // The ticket comes as a subprotocol: new WebSocket(url, ['koru.v1', 'ticket.' + ticket]). Tokens in URLs aren't accepted.
    const protos = (req.headers.get('Sec-WebSocket-Protocol') || '').split(',').map(s => s.trim());
    const ticket = protos.find(p => p.startsWith('ticket.'))?.slice(7);
    if (!protos.includes(WS_PROTOCOL) || !ticket || !env.TICKET_SECRET) return err(401, 'Sign in again.');
    const tk = await readTicket(env.TICKET_SECRET, ticket);
    const me = tk ? await one(env, 'SELECT * FROM users WHERE id = ?', tk.user) : null;
    if (!me) return err(401, 'Sign in again.');
    const device = tk.device;
    const c = await convFull(env, m[1]);
    if (!c || !c.members.some(x => x.id === me.id)) return err(403, 'You\'re not in this crew.');
    const fwd = new Request('https://conv/ws', { headers: req.headers });
    fwd.headers.set('X-Koru-User', JSON.stringify(person(me)));
    fwd.headers.set('X-Koru-Device', device);
    fwd.headers.set('X-Koru-Conv', JSON.stringify(c));
    fwd.headers.set('X-Koru-View', JSON.stringify(viewOf(c, me.id)));
    fwd.headers.set('X-Koru-Origin', origin);
    if (url.searchParams.get('lite') === '1') fwd.headers.set('X-Koru-Lite', '1');
    return convStub(env, m[1]).fetch(fwd);
  }

  // ---- comments on a chapter: anyone can read them; signed in, without people you blocked (comments.js) ----
  if ((m = path.match(/^\/comments\/([a-z2-9]{12})\/([a-z2-9]{12}|work)$/)) && M === 'GET') return commentList({ env, url, work: m[1], chapter: m[2], viewer: await session(env, (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')), h: { isAdmin } });

  // ---- everything else needs a session in the Authorization header ----
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const me = await session(env, token);
  if (!me) return err(401, 'Sign in again.');
  if (path === '/comments' || path.startsWith('/comments/')) return comments({ env, req, path, M, me, ctx, h: { body, audit, isAdmin } });

  // Koru Studio: only under /v1 (the unversioned aliases are for Koru 1.x)
  if (url.pathname.startsWith('/v1/studio/')) {
    const r = await studio({ env, req, path, M, me, url, ctx, h: { one, all, run, audit, notify, body, isAdmin, vault, sniff: (b, t) => sniff(b.subarray(0, 16), t) } });
    return r || err(404, 'Not found');
  }
  if (path === '/koins/wallet' && M === 'GET') await settlePending(env, me, audit).catch(() => {});   // card payments not confirmed yet
  if (path === '/koins/packs' || path.startsWith('/koins/pay')) { const r = await pay({ env, req, path, M, me, url, ctx, audit }); if (r) return r; }   // buying Koins with a card (pay.js)
  if (path.startsWith('/koins/staff/') && path !== '/koins/staff/grant') { const r = await finance({ env, req, path, M, me, url, h: { audit } }); if (r) return r; }   // the finance team (finance.js)
  if (path.startsWith('/koins/')) { const r = await koins({ env, req, path, M, me, url, h: { audit, blocked, tellAll: id => ctx.waitUntil(tellAll(env, id)) } }); return r || err(404, 'Not found'); }   // Koins (koins.js)
  if (path === '/auth/signout' && M === 'POST') { await run(env, 'DELETE FROM sessions WHERE hash = ?', me.s_hash); return json({ ok: true }); }
  if (path === '/ws-ticket' && M === 'POST') {
    if (!env.TICKET_SECRET) return err(503, 'Tickets aren\'t set up on the server yet.');
    const device = String((await body(req)).device || '');
    if (!DEV_RE.test(device)) return err(400, 'Bad device');
    return json({ ticket: await makeTicket(env.TICKET_SECRET, me.id, device), protocol: WS_PROTOCOL, expires: 60 });
  }
  // token rotation: swap this session's token for a new one (the old one stops working at once)
  if (path === '/auth/rotate' && M === 'POST') {
    const fresh = rand(40), t = Date.now();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO sessions (hash, user_id, label, created, last, expires, via) SELECT ?, user_id, label, created, ?, ?, via FROM sessions WHERE hash = ?').bind(await sha256(fresh), t, nextExpiry(me.s_created, t), me.s_hash),
      env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(me.s_hash)
    ]);
    return json({ token: fresh });
  }

  // ---- you ----
  if (path === '/me' && M === 'GET') await refreshEarned(env, me).catch(() => {});   // earned badges (badges.js)
  if (path === '/me' && M === 'GET') return json({ user: person(me), profile: card(me), ...(await friendsOf(H, env, me)), crews: await convsFor(env, me.id), admin: isAdmin(env, me) || undefined, koruId: studioOn(env) ? await koruId(env, me) : undefined, team: studioOn(env) ? teamOf(me) : undefined, password: await hasPassword(env, me), twofa: await twofaState(env, me.id) });
  if (path === '/me/password' && M === 'POST') return myPassword({ env, req, me, h: { one, body, koruId } });
  if (path.startsWith('/me/2fa/') && M === 'POST') return myTwofa({ env, req, me, path, h: { body } });
  if (path === '/me/sessions' && M === 'GET') {
    const rows = await all(env, 'SELECT hash, label, created, last FROM sessions WHERE user_id = ? ORDER BY last DESC', me.id);
    return json({ sessions: rows.map(r => ({ id: r.hash.slice(0, 12), label: r.label, created: r.created, last: r.last, current: r.hash === me.s_hash })) });
  }
  if (path === '/me/sessions/others' && M === 'DELETE') { await run(env, 'DELETE FROM sessions WHERE user_id = ? AND hash != ?', me.id, me.s_hash); return json({ ok: true }); }
  if ((m = path.match(/^\/me\/sessions\/([0-9a-f]{12})$/)) && M === 'DELETE') {
    await run(env, 'DELETE FROM sessions WHERE user_id = ? AND substr(hash, 1, 12) = ?', me.id, m[1]);
    return json({ ok: true });
  }

  if (path === '/me/sync' && M === 'GET') return json({ files: await vault(env, me.id).list() });
  if ((m = path.match(/^\/me\/sync\/([A-Za-z0-9_-]{4,64})$/))) {
    if (M === 'PUT') {
      const text = await req.text();
      if (text.length > 12 * 1024 * 1024) return err(413, 'Too much to save at once.');
      try { const o = JSON.parse(text); if (!o || o.v !== 1) throw 0; } catch { return err(400, 'Bad data'); }
      const r = await vault(env, me.id).put(m[1], text);
      return json({ ok: true, at: r.at, unchanged: r.unchanged || undefined });
    }
    if (M === 'DELETE') { await vault(env, me.id).drop(m[1]); return json({ ok: true }); }
  }

  if ((path === '/me/name' || path === '/me/profile') && M === 'POST') {
    const b = await body(req), p = {};
    let nick = null;
    if ('name' in b || path === '/me/name') { nick = clean(b.name, 32).trim(); if (!nick) return err(400, 'Type a name.'); }
    if (path === '/me/profile') {
      if ('bio' in b) p.bio = clean(b.bio, 300);
      if ('pronouns' in b) p.pronouns = clean(b.pronouns, 30).trim();
      if ('custom' in b) p.custom = clean(b.custom, 80).trim();
      if ('status' in b) { if (!STATUSES.includes(b.status)) return err(400, 'Bad status'); p.status = b.status; }
      if ('color' in b) { if (b.color !== null && !/^#[0-9a-f]{6}$/i.test(b.color)) return err(400, 'Bad colour'); p.color = b.color; }
      if ('theme' in b) { if (b.theme !== null && !(Array.isArray(b.theme) && b.theme.length === 2 && b.theme.every(c => /^#[0-9a-f]{6}$/i.test(c)))) return err(400, 'Bad theme'); p.theme = b.theme; }
      for (const k of ['avatar', 'banner']) if (k in b) { if (b[k] !== null && !okPicture(b[k], origin, false, legacy(env))) return err(400, 'That picture can\'t be used.'); p[k] = b[k]; }
      if ('stats' in b) p.stats = cleanStats(b.stats);
    }
    if (nick) await run(env, 'UPDATE users SET nick = ? WHERE id = ?', nick, me.id);
    const merged = { ...prof(me), ...p };
    if ('stats' in p) merged.earned = await earnedFor(env, me, merged.stats).catch(() => merged.earned);   // new reading stats can earn a badge (badges.js)
    if (Object.keys(p).length) await run(env, 'UPDATE users SET profile = ? WHERE id = ?', JSON.stringify(merged), me.id);
    // stats alone don't change how you look in member lists, so the crews aren't told
    if (nick || Object.keys(p).some(k => k !== 'stats')) ctx.waitUntil(tellAll(env, me.id));
    const u = await one(env, 'SELECT * FROM users WHERE id = ?', me.id);
    return json({ user: person(u), profile: card(u), crews: await convsFor(env, me.id) });
  }
  if ((m = path.match(/^\/users\/(\d{1,12})\/profile$/)) && M === 'GET') {
    const id = Number(m[1]);
    const u = await one(env, 'SELECT * FROM users WHERE id = ?', id);
    if (!u || (id !== me.id && await blocked(env, me.id, id))) return err(404, 'Not found');
    // the whole card for you, friends and people in one of your crews; everyone else sees the open part
    const near = id === me.id || await areFriends(one, env, me.id, id) || await one(env, 'SELECT 1 AS x FROM conversation_members a JOIN conversation_members b ON a.conversation_id = b.conversation_id JOIN conversations c ON c.id = a.conversation_id WHERE a.user_id = ? AND b.user_id = ? AND c.kind = \'crew\' LIMIT 1', me.id, id);
    return json(near ? card(u) : openCard(u));
  }

  // ---- uploads ----
  if (path === '/media' && M === 'POST') {
    const type = (req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (!IMAGE_TYPES.includes(type) && !AUDIO_TYPES.includes(type)) return err(415, 'Only pictures, GIFs and voice messages.');
    if (Number(req.headers.get('Content-Length') || 0) > MAX_MEDIA) return err(413, 'That file is too big (14 MB at most).');
    const recent = await one(env, 'SELECT COUNT(*) AS n FROM media WHERE owner = ? AND created > ?', me.id, Date.now() - 3600e3);
    if (recent.n >= UPLOADS_PER_HOUR) return err(429, 'That\'s a lot of uploads. Try again in a bit.');
    const buf = await req.arrayBuffer();
    if (!buf.byteLength) return err(400, 'Empty file');
    if (buf.byteLength > MAX_MEDIA) return err(413, 'That file is too big (14 MB at most).');
    if (!sniff(new Uint8Array(buf, 0, Math.min(16, buf.byteLength)), type)) return err(415, 'That file isn\'t what it says it is.');
    const full = await chatFull(env, buf.byteLength); if (full) return full;
    const id = rand(20);
    await env.MEDIA.put('m/' + id, buf, { httpMetadata: { contentType: type }, customMetadata: { owner: String(me.id) } });
    await run(env, 'INSERT INTO media (id, owner, type, size, purpose, created) VALUES (?, ?, ?, ?, ?, ?)', id, me.id, type, buf.byteLength, clean(url.searchParams.get('purpose') || 'chat', 20), Date.now());
    return json({ id, url: origin + '/media/' + id, type, size: buf.byteLength });
  }

  // ---- friends ----
  if (path === '/people' || path === '/me/friends' || path.startsWith('/friends/')) return (await friends({ env, req, path, M, me, url, ctx, h: H })) || err(404, 'Not found');

  // ---- crews ----
  if (path === '/crews' && M === 'POST') {
    const b = await body(req);
    const owned = await one(env, 'SELECT COUNT(*) AS n FROM conversations WHERE owner = ? AND kind = \'crew\'', me.id);
    if (owned.n >= MAX_CREWS_OWNED) return err(400, `You already have ${MAX_CREWS_OWNED} crews.`);
    const id = rand(8), t = Date.now();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO conversations (id, kind, name, owner, created) VALUES (?, \'crew\', ?, ?, ?)').bind(id, clean(b.name, 40).trim() || 'Crew', me.id, t),
      env.DB.prepare('INSERT INTO conversation_members (conversation_id, user_id, role, added, added_by) VALUES (?, ?, \'owner\', ?, ?)').bind(id, me.id, t, me.id)
    ]);
    ctx.waitUntil(audit(env, me.id, 'crew.create', id));
    return json(await convFull(env, id));
  }
  if (path === '/dms' && M === 'POST') {
    const b = await body(req);
    const other = b.userId ? await one(env, 'SELECT * FROM users WHERE id = ?', Number(b.userId)) : await ghUser(env, b.login);
    if (!other) return err(404, 'Not found');
    if (other.id === me.id) return err(400, 'That\'s you.');
    if (await blocked(env, me.id, other.id)) return err(403, 'You can\'t message this person.');
    if (!(await areFriends(one, env, me.id, other.id))) return err(403, 'You can only message friends. Send a friend request first.');
    return json(viewOf(await convFull(env, await ensureDm(H, env, me.id, other.id)), me.id));
  }
  if ((m = path.match(/^\/crews\/([a-z2-9]{8})$/))) {
    const c = await convFull(env, m[1]);
    const role = c ? await roleIn(env, c.id, me.id) : null;
    if (!c || !role) return err(404, 'No such crew');
    if (M === 'GET') return json(viewOf(c, me.id));
    if (c.kind === 'dm') return err(400, 'That\'s a direct message.');
    if (M === 'POST') {   // rename / picture (owner or admin)
      if (role === 'member') return err(403, 'Only the crew\'s owner or admins can change it.');
      const b = await body(req);
      const name = 'name' in b ? clean(b.name, 40).trim() : c.name;
      if (!name) return err(400, 'Type a name.');
      const image = 'image' in b ? (b.image === null ? null : okPicture(b.image, origin, false, legacy(env)) ? b.image : fail(400, 'That picture can\'t be used.')) : c.image;
      await run(env, 'UPDATE conversations SET name = ?, image = ? WHERE id = ?', name, image, c.id);
      ctx.waitUntil(audit(env, me.id, 'crew.update', c.id, { name, image }));
      return json(await tell(env, c.id));
    }
    if (M === 'DELETE') {
      if (role !== 'owner') return err(403, 'Only the crew\'s owner can delete it.');
      await run(env, 'DELETE FROM conversations WHERE id = ?', c.id);   // members and invites go with it
      await convStub(env, c.id).setMembers({ deleted: true });
      ctx.waitUntil(audit(env, me.id, 'crew.delete', c.id, { name: c.name }));
      return json({ deleted: true, members: [] });
    }
  }
  if ((m = path.match(/^\/crews\/([a-z2-9]{8})\/members$/)) && M === 'POST') {
    const c = await convFull(env, m[1]);
    const role = c ? await roleIn(env, c.id, me.id) : null;
    if (!c || !role) return err(404, 'No such crew');
    if (c.kind === 'dm') return err(400, 'That\'s a direct message.');
    if (role === 'member') return err(403, 'Only the crew\'s owner or admins can add people.');
    if (c.members.length >= maxMembers(env)) return err(400, 'This crew is full.');
    const u = await ghUser(env, (await body(req)).login);
    if (await blocked(env, me.id, u.id)) return err(403, 'You can\'t add this person.');
    await run(env, 'INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role, added, added_by) VALUES (?, ?, \'member\', ?, ?)', c.id, u.id, Date.now(), me.id);
    ctx.waitUntil(Promise.all([audit(env, me.id, 'member.add', c.id, { user: u.id }), notify(env, u.id, 'added', { crew: c.id, name: c.name, by: person(me).name })]));
    return json(await tell(env, c.id));
  }
  if ((m = path.match(/^\/crews\/([a-z2-9]{8})\/members\/(\d{1,12})(\/role)?$/))) {
    const c = await convFull(env, m[1]), target = Number(m[2]);
    const role = c ? await roleIn(env, c.id, me.id) : null;
    if (!c || !role) return err(404, 'No such crew');
    if (c.kind === 'dm') return err(400, 'That\'s a direct message.');
    const theirs = c.members.find(x => x.id === target)?.role;
    if (!theirs) return err(404, 'They aren\'t in this crew.');
    if (m[3] && M === 'POST') {   // make someone an admin or a member again (owner only)
      const want = (await body(req)).role;
      if (role !== 'owner') return err(403, 'Only the crew\'s owner can change roles.');
      if (!['admin', 'member'].includes(want) || target === me.id) return err(400, 'Bad role');
      await run(env, 'UPDATE conversation_members SET role = ? WHERE conversation_id = ? AND user_id = ?', want, c.id, target);
      ctx.waitUntil(Promise.all([audit(env, me.id, 'member.role', c.id, { user: target, role: want }), notify(env, target, 'role', { crew: c.id, name: c.name, role: want })]));
      return json(await tell(env, c.id));
    }
    if (!m[3] && M === 'DELETE') {
      const self = target === me.id;
      if (!self && !(role === 'owner' || (role === 'admin' && theirs === 'member'))) return err(403, 'You can\'t remove this person.');
      await run(env, 'DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?', c.id, target);
      if (theirs === 'owner') {   // the owner left: the longest-standing admin, else member, takes over
        const next = await one(env, 'SELECT user_id FROM conversation_members WHERE conversation_id = ? ORDER BY (role = \'admin\') DESC, added LIMIT 1', c.id);
        if (!next) {
          await run(env, 'DELETE FROM conversations WHERE id = ?', c.id);
          await convStub(env, c.id).setMembers({ deleted: true });
          return json({ deleted: true, members: [] });
        }
        await env.DB.batch([
          env.DB.prepare('UPDATE conversations SET owner = ? WHERE id = ?').bind(next.user_id, c.id),
          env.DB.prepare('UPDATE conversation_members SET role = \'owner\' WHERE conversation_id = ? AND user_id = ?').bind(c.id, next.user_id)
        ]);
      }
      ctx.waitUntil(Promise.all([audit(env, me.id, self ? 'member.leave' : 'member.remove', c.id, { user: target }), self ? null : notify(env, target, 'removed', { crew: c.id, name: c.name })]));
      return json(await tell(env, c.id, target) || { deleted: true, members: [] });
    }
  }
  // invite links
  if ((m = path.match(/^\/crews\/([a-z2-9]{8})\/invites$/)) && M === 'POST') {
    const role = await roleIn(env, m[1], me.id);
    if (!role) return err(404, 'No such crew');
    if (role === 'member') return err(403, 'Only the crew\'s owner or admins can make invites.');
    const b = await body(req), code = rand(10), t = Date.now();
    const days = Math.max(1, Math.min(30, Number(b.days) || 7)), uses = b.maxUses ? Math.max(1, Math.min(100, Number(b.maxUses))) : null;
    await run(env, 'INSERT INTO invites (code, conversation_id, created_by, created, expires, max_uses) VALUES (?, ?, ?, ?, ?, ?)', code, m[1], me.id, t, t + days * DAY, uses);
    return json({ code, expires: t + days * DAY, maxUses: uses });
  }
  if ((m = path.match(/^\/invites\/([a-z2-9]{10})(\/join)?$/))) {
    const inv = await one(env, 'SELECT i.*, c.name, c.kind FROM invites i JOIN conversations c ON c.id = i.conversation_id WHERE i.code = ?', m[1]);
    if (!inv || inv.kind !== 'crew' || inv.expires < Date.now() || (inv.max_uses && inv.uses >= inv.max_uses)) return err(404, 'That invite has run out or doesn\'t exist.');
    if (!m[2] && M === 'GET') return json({ crew: inv.conversation_id, name: inv.name });
    if (m[2] && M === 'POST') {
      const c = await convFull(env, inv.conversation_id);
      if (c.members.some(x => x.id === me.id)) return json(viewOf(c, me.id));
      if (c.members.length >= maxMembers(env)) return err(400, 'This crew is full.');
      await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role, added, added_by) VALUES (?, ?, \'member\', ?, ?)').bind(c.id, me.id, Date.now(), inv.created_by),
        env.DB.prepare('UPDATE invites SET uses = uses + 1 WHERE code = ?').bind(m[1])
      ]);
      ctx.waitUntil(Promise.all([audit(env, me.id, 'member.join', c.id, { invite: m[1] }), notify(env, c.owner, 'joined', { crew: c.id, name: c.name, who: person(me).name })]));
      return json(viewOf(await tell(env, c.id), me.id));
    }
  }
  // forward a message into another of your crews
  if ((m = path.match(/^\/crews\/([a-z2-9]{8})\/messages$/)) && M === 'POST') {
    if (!(await roleIn(env, m[1], me.id))) return err(403, 'You\'re not in that crew.');
    const r = await convStub(env, m[1]).post(person(me), await body(req));
    return r.error ? err(400, r.error) : json(r);
  }

  // ---- blocking and reporting ----
  if (path === '/me/blocks' && M === 'GET') return json({ blocks: (await all(env, 'SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ?', me.id)).map(person) });
  if ((m = path.match(/^\/users\/(\d{1,12})\/block$/))) {
    const id = Number(m[1]);
    if (id === me.id) return err(400, 'That\'s you.');
    if (M === 'POST') { await run(env, 'INSERT OR IGNORE INTO blocks (user_id, blocked_id, created) VALUES (?, ?, ?)', me.id, id, Date.now()); await unfriend(H, env, me.id, id); ctx.waitUntil(audit(env, me.id, 'user.block', id)); return json({ ok: true }); }
    if (M === 'DELETE') { await run(env, 'DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?', me.id, id); return json({ ok: true }); }
  }
  if (path === '/reports' && M === 'POST') {
    const b = await body(req), reason = clean(b.reason, 500).trim();
    if (!reason) return err(400, 'Say what\'s wrong.');
    let snapshot = null, target = Number(b.userId) || null;
    if (b.crew) {
      if (!CONV_RE.test(b.crew) || !(await roleIn(env, b.crew, me.id))) return err(403, 'You\'re not in that crew.');
      if (b.messageId) { const s = await convStub(env, b.crew).snapshot(Number(b.messageId)); if (s) { snapshot = JSON.stringify(s); target ||= s.user; } }
    }
    await run(env, 'INSERT INTO reports (reporter, target_user, conversation_id, message_id, reason, snapshot, created) VALUES (?, ?, ?, ?, ?, ?, ?)', me.id, target, b.crew || null, Number(b.messageId) || null, reason, snapshot, Date.now());
    return json({ ok: true });
  }

  // ---- notifications ----
  if (path === '/notifications' && M === 'GET') {
    const rows = await all(env, 'SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50', me.id);
    const unread = await one(env, 'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', me.id);
    return json({ unread: unread.n, items: rows.map(r => ({ id: r.id, kind: r.kind, data: JSON.parse(r.data || '{}'), at: r.created, read: !!r.read_at })) });
  }
  if (path === '/notifications/read' && M === 'POST') {
    const upTo = Number((await body(req)).upTo) || Number.MAX_SAFE_INTEGER;
    await run(env, 'UPDATE notifications SET read_at = ? WHERE user_id = ? AND id <= ? AND read_at IS NULL', Date.now(), me.id, upTo);
    return json({ ok: true });
  }
  if (path === '/me/notification-prefs') {
    if (M === 'GET') { const p = await one(env, 'SELECT prefs FROM notification_prefs WHERE user_id = ?', me.id); return json({ prefs: JSON.parse(p?.prefs || '{}'), kinds: NOTIFY_KINDS }); }
    if (M === 'PUT') {
      const b = await body(req), prefs = {};
      for (const k of NOTIFY_KINDS) if (typeof b[k] === 'boolean') prefs[k] = b[k];
      await run(env, 'INSERT INTO notification_prefs (user_id, prefs) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET prefs = excluded.prefs', me.id, JSON.stringify(prefs));
      return json({ prefs });
    }
  }

  // ---- Koru staff only ----
  if (path.startsWith('/admin/')) {
    if (!isAdmin(env, me)) return err(403, 'Not allowed');
    if (path === '/admin/reports' && M === 'GET') return json({ reports: await all(env, 'SELECT * FROM reports WHERE status = ? ORDER BY id DESC LIMIT 100', url.searchParams.get('status') || 'open') });
    if ((m = path.match(/^\/admin\/reports\/(\d+)$/)) && M === 'POST') {
      const s = (await body(req)).status;
      if (!['reviewed', 'dismissed', 'actioned'].includes(s)) return err(400, 'Bad status');
      await run(env, 'UPDATE reports SET status = ? WHERE id = ?', s, Number(m[1]));
      ctx.waitUntil(audit(env, me.id, 'report.' + s, m[1]));
      return json({ ok: true });
    }
    // read-only exports: used to verify a restore, and for regular backups of this server
    if (path === '/admin/export/hub' && M === 'GET') return json({ at: Date.now(), users: await all(env, 'SELECT * FROM users ORDER BY id'), conversations: await all(env, 'SELECT * FROM conversations ORDER BY created'), members: await all(env, 'SELECT * FROM conversation_members ORDER BY conversation_id, added'), media: await all(env, 'SELECT * FROM media ORDER BY created') });
    if ((m = path.match(/^\/admin\/export\/crew\/([a-z2-9]{8})$/)) && M === 'GET') return json(await convStub(env, m[1]).exportAll());
    if ((m = path.match(/^\/admin\/export\/vault\/(\d{1,12})$/)) && M === 'GET') return json({ files: await vault(env, Number(m[1])).list() });
    if (path === '/admin/export/studio' && M === 'GET') {
      const out = { at: Date.now() };
      for (const t of ['creator_profiles', 'series', 'chapters', 'studio_files', 'submissions', 'submission_events', 'rights_records', 'contracts', 'contract_versions', 'publications', 'publication_files', 'stats_daily', 'team_ids', 'workspace_prefs', 'forge_projects', 'forge_revs', 'forge_parts']) out[t] = await all(env, 'SELECT * FROM ' + t);
      return json(out);
    }
    if ((m = path.match(/^\/admin\/export\/studio-file\/([a-z2-9]{20})$/)) && M === 'GET') { const o = await env.MEDIA.get('studio/' + m[1]); return o ? new Response(o.body, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' } }) : err(404, 'Not found'); }
    // one-time move from the old koru-together server (scripts/restore.mjs)
    if (path === '/admin/import/hub' && M === 'POST') return json(await importHub(env, await body(req)));
    // afterwards: the people of the moved crews become friends
    if (path === '/admin/import/friends' && M === 'POST') return json(await crewsToFriends(H, env, ((await body(req)).crews || []).filter(x => CONV_RE.test(x))));
    if ((m = path.match(/^\/admin\/import\/messages\/([a-z2-9]{8})$/)) && M === 'POST') return json(await convStub(env, m[1]).importMessages((await body(req)).rows || []));
    if ((m = path.match(/^\/admin\/import\/media\/([a-z2-9]{20})$/)) && M === 'PUT') {
      const type = (req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase(), owner = Number(url.searchParams.get('owner')) || me.id;
      const buf = await req.arrayBuffer();
      await env.MEDIA.put('m/' + m[1], buf, { httpMetadata: { contentType: type }, customMetadata: { owner: String(owner) } });
      await run(env, 'INSERT OR IGNORE INTO media (id, owner, type, size, purpose, created) VALUES (?, ?, ?, ?, \'import\', ?)', m[1], owner, type, buf.byteLength, Date.now());
      return json({ ok: true });
    }
    if ((m = path.match(/^\/admin\/import\/vault\/(\d{1,12})$/)) && M === 'POST') {
      const files = (await body(req)).files || [];
      // each file exactly as the old server stored it: { device: <the key it was saved under>, text: <the JSON text> }
      for (const f of files) if (typeof f?.device === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(f.device) && typeof f.text === 'string') await vault(env, Number(m[1])).put(f.device, f.text);
      return json({ ok: true, count: files.length });
    }
  }
  return err(404, 'Not found');
}

// Old sign-in sessions are never imported: everyone signs in once on the new server.
async function importHub(env, { users = [], crews = [], members = [] }) {
  const st = [];
  for (const u of users) st.push(env.DB.prepare('INSERT OR IGNORE INTO users (id, login, name, nick, avatar, profile, joined, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(u.id, u.login, u.name ?? null, u.nick ?? null, u.avatar ?? null, u.profile ?? null, u.joined || u.updated || Date.now(), u.updated || Date.now()));
  for (const c of crews) st.push(env.DB.prepare('INSERT OR IGNORE INTO conversations (id, kind, name, owner, created) VALUES (?, \'crew\', ?, ?, ?)').bind(c.id, c.name, c.owner, c.created));
  const owners = new Map(crews.map(c => [c.id, c.owner]));
  for (const x of members) st.push(env.DB.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role, added) VALUES (?, ?, ?, ?)').bind(x.crew, x.user, owners.get(x.crew) === x.user ? 'owner' : 'member', x.added));
  for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
  const count = async t => (await one(env, `SELECT COUNT(*) AS n FROM ${t}`)).n;
  return { users: await count('users'), sessions: await count('sessions'), crews: await count('conversations'), members: await count('conversation_members') };
}

// does the file start the way its type says it should?
function sniff(b, type) {
  const at = (s, o = 0) => [...s].every((c, i) => b[o + i] === c.charCodeAt(0));
  switch (type) {
    case 'image/png': return b[0] === 0x89 && at('PNG', 1);
    case 'image/jpeg': return b[0] === 0xff && b[1] === 0xd8;
    case 'image/gif': return at('GIF8');
    case 'image/webp': return at('RIFF') && at('WEBP', 8);
    case 'audio/webm': return b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
    case 'audio/ogg': return at('OggS');
    case 'audio/mp4': return at('ftyp', 4);
    case 'audio/mpeg': return at('ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);
    default: return false;
  }
}

function cleanStats(s) {
  if (!s || typeof s !== 'object') return null;
  const n = v => Math.max(0, Math.min(1e9, Math.round(Number(v) || 0)));
  return {
    streak: n(s.streak), best: n(s.best), chapters: n(s.chapters), hours: n(s.hours), series: n(s.series),
    badges: (Array.isArray(s.badges) ? s.badges : []).slice(0, 40).map(b => ({ e: clean(b.e, 8), name: clean(b.name, 40) })).filter(b => b.e),
    top: (Array.isArray(s.top) ? s.top : []).slice(0, 3).map(t => ({ title: clean(t.title, 80), cover: typeof t.cover === 'string' && /^https:\/\//.test(t.cover) ? t.cover.slice(0, 400) : null, provider: clean(t.provider, 30), slug: clean(t.slug, 200) })),
    reading: s.reading && typeof s.reading === 'object' ? { title: clean(s.reading.title, 80), chapterName: clean(s.reading.chapterName, 60) } : null
  };
}
