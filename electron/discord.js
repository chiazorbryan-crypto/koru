// Shows what you're reading (Koru) or making (Koru Studio) on your Discord profile. Used by both apps.
// It talks to the Discord app on this computer through its own local pipe; nothing is sent to Koru's servers.
// Off until you turn it on. Cleared when you turn it off, go incognito, stop reading or close the app.
import net from 'node:net';

// Koru's applications on discord.com/developers (public numbers, not secrets). Empty = not set up.
export const DISCORD_ID = { reader: '1577056755517493268', studio: '1577057482918854717' };
const LINK = 'https://koru-reader.github.io/';   // Koru's website (downloads), not a personal GitHub page
const ICON = 'https://raw.githubusercontent.com/chiazorbryan-crypto/koru/main/build/icon.png';   // Koru's own picture, when there's no cover
const PIPES = Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`);
const text = (s, max = 128) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > max ? t.slice(0, max - 1) + '…' : t.length === 1 ? t + ' ' : t; };   // Discord wants 2 to 128 letters
const https = u => { try { const x = new URL(String(u)); return x.protocol === 'https:' && x.href.length <= 256 ? x.href : ''; } catch { return ''; } };

// what Discord gets, from what the page sends: only these fields, checked
export function activity(a, now = Date.now()) {
  if (!a || typeof a !== 'object' || !text(a.details)) return null;
  const image = https(a.image), start = Number(a.start);
  return {
    type: 3, status_display_type: 2,   // "Watching <title>" in the member list (Discord has no "Reading")
    details: text(a.details), ...(text(a.state) ? { state: text(a.state) } : {}),
    ...(start > 0 && start <= now + 60000 ? { timestamps: { start: Math.round(start) } } : {}),
    assets: { large_image: image || ICON, large_text: text(a.details), ...(image ? { small_image: ICON, small_text: 'Koru' } : {}) },
    ...(a.button === false ? {} : { buttons: [{ label: 'Get Koru', url: LINK }] }),
    instance: false
  };
}

export function createDiscord(id, { pipes = PIPES, gap = 5000, retry = 30000 } = {}) {
  let sock = null, ready = false, connecting = false, want = null, sent = '', last = 0, timer = null, again = null, buf = Buffer.alloc(0), n = 0, stopped = false, why = '';
  const frame = (op, o) => { const b = Buffer.from(JSON.stringify(o)), h = Buffer.alloc(8); h.writeInt32LE(op, 0); h.writeInt32LE(b.length, 4); return Buffer.concat([h, b]); };
  function drop(msg) { if (msg) why = msg; const s = sock; sock = null; ready = false; connecting = false; sent = ''; buf = Buffer.alloc(0); s?.destroy(); if (want && !stopped) { clearTimeout(again); again = setTimeout(connect, retry); again.unref?.(); } }
  function connect(i = 0) {
    if (stopped || !id || sock || connecting) return;
    connecting = true;
    const s = net.connect(pipes[i]);
    s.once('error', () => { if (sock === s) return; s.destroy(); connecting = false; if (i + 1 < pipes.length) connect(i + 1); else drop('Discord isn\'t open on this computer.'); });
    s.once('connect', () => {
      sock = s; connecting = false;
      s.on('error', () => drop('Discord closed.')); s.on('close', () => { if (sock === s) drop('Discord closed.'); }); s.on('data', read);
      s.write(frame(0, { v: 1, client_id: id }));
    });
  }
  function read(d) {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 8) {
      const op = buf.readInt32LE(0), len = buf.readInt32LE(4);
      if (len < 0 || len > 1e6) return drop('Discord answered strangely.');
      if (buf.length < 8 + len) return;
      const body = buf.subarray(8, 8 + len); buf = buf.subarray(8 + len);
      let j = {}; try { j = JSON.parse(body.toString('utf8')); } catch {}
      if (op === 3) sock?.write(frame(4, j));
      else if (op === 2) return drop(j.message || 'Discord refused.');
      else if (j.evt === 'READY') { ready = true; why = ''; flush(); }
      else if (j.evt === 'ERROR') why = j.data?.message || 'Discord refused that.';
    }
  }
  function flush() {
    if (!ready || !sock) return;
    const k = JSON.stringify(want); if (k === sent) return;
    const wait = last + gap - Date.now();   // Discord takes a few updates per 20 seconds
    if (wait > 0 && want) { clearTimeout(timer); timer = setTimeout(flush, wait); timer.unref?.(); return; }
    sent = k; last = Date.now();
    sock.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: want || undefined }, nonce: String(++n) }));
  }
  return {
    set(a) { want = activity(a); if (want && !sock) connect(); flush(); if (!want) { clearTimeout(again); clearTimeout(timer); } },
    state: () => ({ setUp: !!id, connected: ready, showing: !!want && ready, why: !id ? 'Koru isn\'t registered with Discord yet.' : ready || !want ? '' : why }),
    stop() { stopped = true; clearTimeout(timer); clearTimeout(again); want = null; try { flush(); sock?.end(); } catch {} }
  };
}

// the pages' one route: GET = state, POST = what to show (or null)
export function discordRoute(d) {
  const reply = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  return async request => {
    if (request.method === 'GET') return reply(200, d.state());
    if (request.method !== 'POST') return reply(405, { error: 'Not allowed' });
    let b = null; try { const t = await request.text(); if (t.length > 4000) throw 0; b = JSON.parse(t); } catch { return reply(400, { error: 'Bad request' }); }
    d.set(b?.show || null);
    return reply(200, d.state());
  };
}
