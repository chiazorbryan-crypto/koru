// The chat profile of whoever is signed in to Koru Reader on this computer: name, bio, picture and banner, nothing else.
// Reader keeps it in chat-card.json in its own data folder (no sign-in or chat is in it). Studio only reads it, and gets the pictures without signing in.
import fs from 'node:fs';

const MAX = 14 * 1024 * 1024, TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const HOSTS = ['koru-api.koru-app.workers.dev', 'koru-api-dev.koru-app.workers.dev', 'koru-together.clippilot-api.workers.dev'];
const text = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const json = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// Koru's own picture links and GitHub's profile pictures only
export function pictureOk(u, test = false) {
  try {
    const x = new URL(u); if (x.username || x.password) return false;
    if (test && x.protocol === 'http:' && x.hostname === '127.0.0.1') return true;
    if (x.protocol !== 'https:' || x.port) return false;
    return x.hostname === 'avatars.githubusercontent.com' || (HOSTS.includes(x.hostname) && /^(\/v1)?\/media\/[a-z0-9]{20}$/.test(x.pathname));
  } catch { return false; }
}
export function readCard(file) {
  let j; try { if (fs.statSync(file).size > 20000) return null; j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  if (!Number.isSafeInteger(j?.id) || j.id < 1) return null;
  const url = u => typeof u === 'string' && /^https?:\/\//.test(u) && u.length <= 300 ? u : null;
  return { id: j.id, login: text(j.login, 60), name: text(j.name, 60), bio: text(j.bio, 300), avatar: url(j.avatar), banner: url(j.banner), server: text(j.server, 100) };
}
export function chatRoute({ file, fetchImpl, test = false }) {
  return async (request, p) => {
    if (p === '/k/chat-profile' && request.method === 'GET') return json(200, { card: readCard(file()) });
    if (p === '/k/chat-picture' && request.method === 'POST') {
      let url = ''; try { url = String(JSON.parse((await request.text()).slice(0, 1000)).url || ''); } catch {}
      if (!pictureOk(url, test)) return json(400, { error: 'That picture can\'t be used.' });
      try {
        const r = await fetchImpl(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(60000) }), type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (!r.ok || !TYPES.includes(type) || Number(r.headers.get('content-length')) > MAX) return json(502, { error: 'The picture from your chat profile didn\'t load.' });
        const buf = await r.arrayBuffer(); if (!buf.byteLength || buf.byteLength > MAX) return json(502, { error: 'The picture from your chat profile didn\'t load.' });
        return new Response(buf, { headers: { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
      } catch { return json(502, { error: 'The picture from your chat profile didn\'t load.' }); }
    }
    return json(404, { error: 'Not found' });
  };
}
