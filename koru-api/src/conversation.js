// Conversation: one Durable Object per crew or DM. It keeps the messages (SQLite, kept forever) and the live
// connections. The message protocol is the same one Koru 1.x already speaks, plus read receipts.
//
// What's different from the old Crew object, and why:
//  - Read-together positions live only on the host's connection (serializeAttachment), never in the database.
//    The old server saved every position (up to ~7 a second per host) and that used up the free plan's daily writes.
//  - The member list is only written when it actually changes, not on every connection.
//  - "Lite" connections (crews you aren't looking at) only get new-message events, not positions, typing or presence.
//  - The same message sent twice (a retry after a dropped connection) is stored once, by (user, nonce).
//  - Sending is rate limited per person.
//  - Presence (the whole member list) is gathered up and sent once for many changes. Sent per change, 40 people
//    reconnecting to a crew of 200 meant thousands of full lists, and Cloudflare cut the connections (measured 2026-11-30).
import { STICKER_ID, picUrl } from './market.js';
import { DurableObject } from 'cloudflare:workers';
import { clean, okPicture, WS_PROTOCOL } from './util.js';

const KINDS = ['text', 'share', 'together', 'sticker', 'image', 'voice'];
const PAGE = 60;
const BURST = 15, REFILL_MS = 700;   // 15 messages at once, then one every 0.7 s

const brief = p => { if (!p) return null; const s = v => typeof v === 'string' ? clean(v, 300) : undefined; return { title: s(p.title), chapterName: s(p.chapterName), cover: s(p.cover) || null, provider: s(p.provider), slug: s(p.slug), chapterSlug: s(p.chapterSlug) }; };
const spot = p => p ? `${p.provider}|${p.slug}|${p.chapterSlug}` : '';

export class Conversation extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user INTEGER NOT NULL, name TEXT NOT NULL,
      kind TEXT NOT NULL, text TEXT NOT NULL, data TEXT, reply INTEGER, edited INTEGER, deleted INTEGER, reacts TEXT, pinned INTEGER, fwd TEXT, nonce TEXT)`);
    this.sql.exec(`CREATE UNIQUE INDEX IF NOT EXISTS msgs_nonce ON msgs (user, nonce) WHERE nonce IS NOT NULL`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS reads (user INTEGER PRIMARY KEY, id INTEGER NOT NULL, at INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS seen (user INTEGER PRIMARY KEY, at INTEGER NOT NULL)`);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.buckets = new Map();   // rate limits (in memory; reset if the object sleeps, which is fine)
  }

  // ---------- small storage helpers ----------
  meta(k) { const r = this.sql.exec('SELECT v FROM meta WHERE k = ?', k).toArray()[0]; return r ? r.v : null; }
  setMeta(k, v) { if (this.meta(k) !== v) this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, v); }
  // kept parsed between messages; read again whenever the stored text changes
  info() { const v = this.meta('conv'); if (v !== this.convText) { this.convText = v; try { this.conv = JSON.parse(v || 'null'); } catch { this.conv = null; } this.allowed = new Set((this.conv?.members || []).map(x => x.id)); } return this.conv; }
  isDm() { return this.info()?.kind === 'dm'; }
  // a direct message whose two people aren't friends any more: still readable, nothing else
  isClosed() { return !!this.info()?.closed; }
  member(user) { return (this.info()?.members || []).find(x => x.id === user) || null; }
  canModerate(user) { const m = this.member(user); return !!m && (m.role === 'owner' || m.role === 'admin'); }
  lastId() { return this.sql.exec('SELECT MAX(id) AS id FROM msgs').toArray()[0]?.id || 0; }
  reads() { const o = {}; for (const r of this.sql.exec('SELECT user, id FROM reads').toArray()) o[r.user] = r.id; return o; }
  // the newest message still there, shortened
  lastMsg() { const r = this.sql.exec('SELECT id, at, user, kind, text FROM msgs WHERE deleted IS NOT 1 ORDER BY id DESC LIMIT 1').toArray()[0]; return r ? { ...r, text: r.text.slice(0, 120) } : null; }
  readOf(user) { return this.sql.exec('SELECT id FROM reads WHERE user = ?', user).toArray()[0]?.id || 0; }

  // ---------- connections ----------
  socks(kind) { return this.ctx.getWebSockets(kind); }   // 'full', 'lite', 'u<id>' or undefined for all
  send(ws, o) { try { ws.send(typeof o === 'string' ? o : JSON.stringify(o)); } catch {} }
  // Only current members ever receive anything: a removed person's connection is skipped even if it hasn't
  // finished closing yet (closing is asynchronous and depends on the other side answering).
  broadcast(o, { except, to = 'full' } = {}) {
    const s = JSON.stringify(o); this.info(); const allowed = this.allowed || new Set();
    for (const ws of to === 'all' ? this.ctx.getWebSockets() : this.socks(to)) {
      if (ws === except || ws.readyState !== 1) continue;
      const a = ws.deserializeAttachment();
      if (!a || !allowed.has(a.user)) continue;
      this.send(ws, s);
    }
  }
  // who's online, idle or away, from the live connections (both kinds count you as online)
  members(except) {
    const on = {}, dm = this.isDm();
    if (this.isClosed()) return this.info().members.map(m => ({ ...m, status: undefined, custom: '', online: false, presence: 'offline', last: 0 }));
    for (const ws of this.ctx.getWebSockets()) if (ws !== except && ws.readyState === 1) { const a = ws.deserializeAttachment(); if (a) (on[a.user] ||= []).push(a); }
    const seen = {}; for (const r of this.sql.exec('SELECT user, at FROM seen').toArray()) seen[r.user] = r.at;
    return (this.info()?.members || []).map(m => {
      const s = on[m.id], live = !!s && m.status !== 'invisible';
      const presence = !live ? 'offline' : m.status === 'dnd' ? 'dnd' : (m.status === 'idle' || s.every(a => a.idle || (a.lite && !dm))) ? 'idle' : 'online';
      return { ...m, status: undefined, online: live, presence, last: seen[m.id] || 0 };
    });
  }
  // everyone's presence, once for many joins and leaves: at most every 0.15 s in a small crew, up to every 2 s in a big one
  presenceSoon() {
    if (this.presenceTimer) return;
    this.presenceTimer = setTimeout(() => { this.presenceTimer = null; this.broadcast({ t: 'presence', members: this.members() }, { to: this.isDm() ? 'all' : 'full' }); }, Math.min(2000, 150 + this.ctx.getWebSockets().length * 8));
  }
  // read-together: each host's latest spot, kept on their own connection
  rt(except) {
    const o = {};
    if (this.isClosed()) return o;
    for (const ws of this.socks('full')) if (ws !== except) { const a = ws.deserializeAttachment(); if (a?.pos && (!o[a.user] || o[a.user].at < a.posAt)) o[a.user] = { name: a.name, pos: a.pos, at: a.posAt, device: a.device }; }
    return o;
  }

  // what each host is reading, without the spot: for friends who don't have this chat open (direct messages only)
  reading(except) { const o = {}; for (const [id, r] of Object.entries(this.rt(except))) o[id] = brief(r.pos); return o; }
  tellReading(user, pos) { if (this.isDm()) this.broadcast({ t: 'reading', user, reading: brief(pos) }, { to: 'lite' }); }
  // what each person is reading right now, alone (direct messages only; never stored): their friend sees it in Chat and
  // can ask to read together. Kept on the connection it came from; someone set to Invisible shows nothing.
  doing(except) {
    const o = {};
    if (!this.isDm() || this.isClosed()) return o;
    for (const ws of this.ctx.getWebSockets()) if (ws !== except && ws.readyState === 1) {
      const a = ws.deserializeAttachment();
      if (a?.doing && this.member(a.user)?.status !== 'invisible' && (!o[a.user] || o[a.user].at < a.doingAt)) o[a.user] = { ...a.doing, at: a.doingAt };
    }
    return o;
  }
  tellDoing(user, except) { this.broadcast({ t: 'doing', user, doing: this.doing(except)[user] || null }, { to: 'all', except }); }
  other(user) { return (this.info()?.members || []).find(x => x.id !== user) || null; }

  // The Worker has already checked the sign-in and membership; it passes who you are and the conversation.
  async fetch(req) {
    const user = JSON.parse(req.headers.get('X-Koru-User'));
    const conv = JSON.parse(req.headers.get('X-Koru-Conv'));
    const view = JSON.parse(req.headers.get('X-Koru-View') || 'null') || conv;   // DMs are named after the other person
    const lite = req.headers.get('X-Koru-Lite') === '1';
    this.setMeta('conv', JSON.stringify(conv));
    this.setMeta('origin', req.headers.get('X-Koru-Origin') || '');
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, ['u' + user.id, lite ? 'lite' : 'full']);
    server.serializeAttachment({ user: user.id, name: user.name, device: req.headers.get('X-Koru-Device'), idle: false, lite });
    if (lite) this.send(server, { t: 'lite', lastId: this.lastId(), read: this.readOf(user.id), ...(this.isDm() ? { members: this.members(), reading: this.reading(), doing: this.doing(), last: this.lastMsg() } : {}) });
    else this.send(server, { t: 'init', me: user, crew: view, members: this.members(), msgs: this.page(null), rt: this.rt(), ...(this.isDm() ? { doing: this.doing() } : {}), reads: this.reads(), lastId: this.lastId() });
    this.presenceSoon();
    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": WS_PROTOCOL } });
  }

  // Someone was added or removed, a role or name changed, or the conversation was deleted.
  async setMembers(conv, removed = null) {
    if (conv.deleted) {
      for (const ws of this.ctx.getWebSockets()) { this.send(ws, { t: 'removed', deleted: true }); try { ws.close(4003, 'deleted'); } catch {} }
      this.sql.exec('DELETE FROM meta WHERE k = ?', 'conv');
      return true;
    }
    const before = this.info();
    this.setMeta('conv', JSON.stringify(conv));
    if (!before || before.name !== conv.name || before.owner !== conv.owner || before.image !== conv.image) this.broadcast({ t: 'crew', name: conv.name, owner: conv.owner, image: conv.image || null });
    if (conv.kind === 'dm' && !!before?.closed !== !!conv.closed) {
      if (conv.closed) for (const ws of this.socks('full')) { const a = ws.deserializeAttachment(); if (a?.pos) { ws.serializeAttachment({ ...a, pos: null, posAt: 0 }); this.broadcast({ t: 'pos', user: a.user, name: a.name, pos: null, at: Date.now() }, { except: ws }); this.tellReading(a.user, null); } }
      this.broadcast({ t: 'closed', closed: !!conv.closed }, { to: 'all' });
    }
    for (const m of conv.members) for (const ws of this.socks('u' + m.id)) { const a = ws.deserializeAttachment(); if (a && a.name !== m.name) ws.serializeAttachment({ ...a, name: m.name }); }
    if (removed) for (const ws of this.socks('u' + removed)) { this.send(ws, { t: 'removed' }); try { ws.close(4003, 'removed'); } catch (e) { console.error('close failed', e?.message); } }
    this.presenceSoon();
    return true;
  }

  // ---------- messages ----------
  out(r, cache = new Map()) {
    let reply = null;
    if (r.reply) {
      if (!cache.has(r.reply)) cache.set(r.reply, this.sql.exec('SELECT id, user, name, kind, text, deleted FROM msgs WHERE id = ?', r.reply).toArray()[0] || null);
      const q = cache.get(r.reply);
      reply = q ? { id: q.id, user: q.user, name: q.name, kind: q.kind, text: q.deleted ? '' : q.text.slice(0, 200), deleted: !!q.deleted } : { id: r.reply, gone: true };
    }
    return { id: r.id, at: r.at, user: r.user, name: r.name, kind: r.kind, text: r.deleted ? '' : r.text, data: r.deleted ? null : (r.data ? JSON.parse(r.data) : null),
      reply, edited: r.edited || null, deleted: !!r.deleted, reacts: r.reacts ? JSON.parse(r.reacts) : null, pinned: r.pinned || null, fwd: r.fwd || null };
  }
  row(id) { return this.sql.exec('SELECT * FROM msgs WHERE id = ?', Number(id) || 0).toArray()[0]; }
  one(id) { const r = this.row(id); return r ? this.out(r) : null; }
  page(before) {
    const rows = before ? this.sql.exec('SELECT * FROM msgs WHERE id < ? ORDER BY id DESC LIMIT ?', before, PAGE).toArray()
      : this.sql.exec('SELECT * FROM msgs ORDER BY id DESC LIMIT ?', PAGE).toArray();
    const cache = new Map();
    return rows.reverse().map(r => this.out(r, cache));
  }
  allow(user) {
    const now = Date.now(), b = this.buckets.get(user) || { n: BURST, t: now };
    b.n = Math.min(BURST, b.n + (now - b.t) / REFILL_MS); b.t = now;
    if (b.n < 1) { this.buckets.set(user, b); return false; }
    b.n -= 1; this.buckets.set(user, b); return true;
  }
  add(me, m, mk = null) {
    if (this.isClosed()) return { error: 'You can only message friends.' };
    const origin = this.meta('origin') || '', legacy = (this.env.LEGACY_ORIGINS || '').split(/\s+/).filter(Boolean);
    const kind = KINDS.includes(m.kind) ? m.kind : 'text';
    const text = clean(m.text, 4000).trim();
    let data = null;
    if (m.data && typeof m.data === 'object') {
      if (kind === 'sticker' && mk) data = JSON.stringify(mk);   // a creator sticker, checked by mkSticker
      else {
        if ((kind === 'sticker' || kind === 'image' || kind === 'voice') && !okPicture(m.data.url, origin, kind === 'sticker', legacy)) return { error: 'That can\'t be sent.' };
        const d = JSON.stringify(m.data); if (d.length <= 4000) data = d;
      }
    }
    if (!text && !data) return { error: 'Empty message' };
    const nonce = m.nonce ? clean(m.nonce, 40) : null;
    if (nonce) {
      const dup = this.sql.exec('SELECT id FROM msgs WHERE user = ? AND nonce = ?', me.user, nonce).toArray()[0];
      if (dup) return { ok: true, id: dup.id, dup: true, nonce };
    }
    const reply = Number(m.reply) > 0 && this.row(m.reply) ? Number(m.reply) : null;
    const fwd = m.fwd ? clean(m.fwd, 60) : null;
    const id = this.sql.exec('INSERT INTO msgs (at, user, name, kind, text, data, reply, fwd, nonce) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
      Date.now(), me.user, me.name, kind, text, data, reply, fwd, nonce).toArray()[0].id;
    const msg = this.one(id);
    // everyone looking at this conversation gets the whole message; lite connections only need to know it exists
    this.broadcast({ t: 'msg', m: { ...msg, nonce } }, { to: 'all' });
    return { ok: true, id };
  }
  // a creator sticker from Koru Market: only someone who bought it (or its creator, once approved) can send it, and the
  // picture address comes from the server, never from the app. undefined: not a creator sticker; null: can't be sent
  async mkSticker(uid, m) {
    const id = m?.kind === 'sticker' && m.data && typeof m.data === 'object' ? m.data.item : undefined;
    if (id === undefined) return undefined;
    if (!STICKER_ID.test(String(id)) || !this.env.DB) return null;
    const i = await this.env.DB.prepare('SELECT id, name, pic, creator_id, status, listed_at FROM market_items WHERE id = ?').bind(id).first().catch(() => null);
    if (!i || i.status === 'removed' || !i.pic) return null;
    const mine = (i.creator_id === uid && i.listed_at) || await this.env.DB.prepare('SELECT 1 AS x FROM koin_owned WHERE user_id = ? AND item = ?').bind(uid, id).first().catch(() => null);
    return mine ? { url: picUrl(this.meta('origin') || '', i.pic), name: i.name, item: i.id, mk: true } : null;
  }
  // a message forwarded in from another conversation (over HTTP)
  async post(user, m) {
    if (!this.member(user.id)) return { error: 'Not in this crew' };
    if (!this.allow(user.id)) return { error: 'Slow down a little.' };
    const mk = await this.mkSticker(user.id, m); if (mk === null) return { error: 'You can only send stickers you have.' };
    return this.add({ user: user.id, name: user.name }, { ...m, reply: null, fwd: m.fwd === null ? null : clean(m.fwd || 'another crew', 60) }, mk);   // fwd: null is a message that was still uploading when its sender opened another chat
  }
  // a snapshot of one message, for reports
  async snapshot(id) { return this.one(id); }
  // backup / restore check: every message row as stored
  async exportAll() { return { at: Date.now(), msgs: this.sql.exec('SELECT id, at, user, name, kind, text, data, reply, edited, deleted, reacts, pinned, fwd FROM msgs ORDER BY id').toArray(), reads: this.sql.exec('SELECT * FROM reads').toArray() }; }
  update(id) { const m = this.one(id); if (m) this.broadcast({ t: 'upd', m }); }

  async webSocketMessage(ws, raw) {
    let m; try { m = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    const me = ws.deserializeAttachment() || {};
    if (!this.member(me.user)) { try { ws.close(4003, 'removed'); } catch {} return; }
    const t = Date.now();
    if (this.isClosed() && ['edit', 'react', 'pin', 'pos', 'typing', 'doing', 'ask', 'ask-reply'].includes(m.t)) return;
    if (m.t === 'send') {
      if (!this.allow(me.user)) { if (m.nonce) this.send(ws, { t: 'fail', nonce: clean(m.nonce, 40), error: 'Slow down a little.' }); return; }
      const mk = await this.mkSticker(me.user, m);
      if (mk === null) { if (m.nonce) this.send(ws, { t: 'fail', nonce: clean(m.nonce, 40), error: 'You can only send stickers you have.' }); return; }
      const r = this.add(me, m, mk);
      if (r.error && m.nonce) this.send(ws, { t: 'fail', nonce: clean(m.nonce, 40), error: r.error });
      else if (r.dup) this.send(ws, { t: 'msg', m: { ...this.one(r.id), nonce: r.nonce } });   // the retry's copy, to the sender only
    } else if (m.t === 'edit') {
      const r = this.row(m.id); const text = clean(m.text, 4000).trim();
      if (!r || r.user !== me.user || r.deleted || r.kind !== 'text' || !text) return;
      this.sql.exec('UPDATE msgs SET text = ?, edited = ? WHERE id = ?', text, t, r.id); this.update(r.id);
    } else if (m.t === 'del') {
      const r = this.row(m.id);
      if (!r || r.deleted || (r.user !== me.user && !this.canModerate(me.user))) return;
      this.sql.exec('UPDATE msgs SET deleted = 1, text = \'\', data = NULL, reacts = NULL, pinned = NULL WHERE id = ?', r.id); this.update(r.id);
    } else if (m.t === 'react') {
      const r = this.row(m.id); const e = clean(m.emoji, 16).trim();
      if (!r || r.deleted || !e) return;
      const reacts = r.reacts ? JSON.parse(r.reacts) : {};
      const who = new Set(reacts[e] || []);
      if (who.has(me.user)) who.delete(me.user); else { if (!reacts[e] && Object.keys(reacts).length >= 20) return; who.add(me.user); }
      if (who.size) reacts[e] = [...who]; else delete reacts[e];
      this.sql.exec('UPDATE msgs SET reacts = ? WHERE id = ?', Object.keys(reacts).length ? JSON.stringify(reacts) : null, r.id); this.update(r.id);
    } else if (m.t === 'pin') {
      const r = this.row(m.id);
      if (!r || r.deleted) return;
      this.sql.exec('UPDATE msgs SET pinned = ? WHERE id = ?', r.pinned ? null : t, r.id); this.update(r.id);
      if (!r.pinned) this.broadcast({ t: 'pinned', by: me.name, id: r.id });
    } else if (m.t === 'pins') {
      const rows = this.sql.exec('SELECT * FROM msgs WHERE pinned IS NOT NULL AND deleted IS NOT 1 ORDER BY pinned DESC LIMIT 50').toArray();
      this.send(ws, { t: 'pins', msgs: rows.map(r => this.out(r)) });
    } else if (m.t === 'search') {
      const q = clean(m.q, 60).trim().replace(/[%_\\]/g, '\\$&');
      if (q.length < 2) return;
      const rows = this.sql.exec('SELECT * FROM msgs WHERE deleted IS NOT 1 AND (text LIKE ? ESCAPE \'\\\' OR data LIKE ? ESCAPE \'\\\') ORDER BY id DESC LIMIT 50', '%' + q + '%', '%' + q + '%').toArray();
      this.send(ws, { t: 'search', q: m.q, msgs: rows.map(r => this.out(r)) });
    } else if (m.t === 'around') {
      const id = Number(m.id) || 0;
      const rows = this.sql.exec('SELECT * FROM msgs WHERE id BETWEEN ? AND ? ORDER BY id', id - 30, id + 30).toArray();
      this.send(ws, { t: 'around', id, msgs: rows.map(r => this.out(r)) });
    } else if (m.t === 'older') {
      this.send(ws, { t: 'older', msgs: this.page(Number(m.before) || 1) });
    } else if (m.t === 'since') {
      // catch-up after a reconnect, 500 at a time: `more` tells the app to ask again from the last id it got
      const rows = this.sql.exec('SELECT * FROM msgs WHERE id > ? ORDER BY id LIMIT 501', Number(m.after) || 0).toArray();
      const more = rows.length > 500;
      this.send(ws, { t: 'since', after: Number(m.after) || 0, more, msgs: rows.slice(0, 500).map(r => this.out(r)) });
    } else if (m.t === 'read') {
      // read receipts: the newest message you've seen (only ever moves forward)
      const id = Math.min(Number(m.id) || 0, this.lastId());
      if (id <= this.readOf(me.user)) return;
      this.sql.exec('INSERT INTO reads (user, id, at) VALUES (?, ?, ?) ON CONFLICT(user) DO UPDATE SET id = excluded.id, at = excluded.at', me.user, id, t);
      this.broadcast({ t: 'read', user: me.user, id });
      if (this.isDm()) for (const x of this.socks('u' + me.user)) if (x.deserializeAttachment()?.lite) this.send(x, { t: 'read', user: me.user, id });   // your other devices
    } else if (m.t === 'pos') {
      // read-together: kept on this connection only, never written to the database
      if (me.lite) return;
      const pos = m.pos && typeof m.pos === 'object' && JSON.stringify(m.pos).length <= 2000 ? m.pos : null;
      ws.serializeAttachment({ ...me, pos, posAt: pos ? t : 0 });
      this.broadcast({ t: 'pos', user: me.user, name: me.name, pos, at: t }, { except: ws });
      if (spot(pos) !== spot(me.pos)) this.tellReading(me.user, pos);
    } else if (m.t === 'doing') {
      // what you're reading on your own (direct messages): told to your friend only when the chapter changes
      if (!this.isDm()) return;
      const doing = m.doing && typeof m.doing === 'object' ? brief(m.doing) : null;
      if (spot(doing) === spot(me.doing)) return;
      ws.serializeAttachment({ ...me, doing, doingAt: doing ? t : 0 });
      this.tellDoing(me.user);
    } else if (m.t === 'ask') {
      // "Ask to read together": a request to the friend who's reading. Nothing is stored; their Koru shows it and answers.
      if (!this.isDm()) return;
      const o = this.other(me.user); if (!o) return;
      const ask = (this.asks ||= new Map()), was = ask.get(me.user) || 0;
      if (t - was < 8000) { this.send(ws, { t: 'ask-no', why: 'wait' }); return; }
      ask.set(me.user, t);
      const to = this.socks('u' + o.id).filter(x => x.readyState === 1);
      if (!to.length || o.status === 'invisible') { this.send(ws, { t: 'ask-no', why: 'offline' }); return; }
      if (o.status === 'dnd') { this.send(ws, { t: 'ask-no', why: 'dnd' }); return; }
      const id = crypto.randomUUID().slice(0, 12);
      for (const x of to) this.send(x, { t: 'ask', id, user: me.user, name: me.name, at: t });
      this.send(ws, { t: 'ask-sent', id });
    } else if (m.t === 'ask-reply') {
      // yes or no, back to the one who asked (all their devices); your other devices put the request away
      if (!this.isDm()) return;
      const o = this.other(me.user); if (!o) return;
      const id = clean(m.id, 12), ok = m.ok === true, why = ok ? undefined : clean(m.why || '', 20) || undefined;
      for (const x of this.socks('u' + o.id)) this.send(x, { t: 'ask-reply', id, user: me.user, name: me.name, ok, why });
      for (const x of this.socks('u' + me.user)) if (x !== ws) this.send(x, { t: 'ask-done', id });
    } else if (m.t === 'typing') {
      this.broadcast({ t: 'typing', user: me.user, name: me.name }, { except: ws });
    } else if (m.t === 'idle') {
      ws.serializeAttachment({ ...me, idle: !!m.on });
      this.presenceSoon();
    }
  }
  async webSocketClose(ws) {
    const me = ws.deserializeAttachment() || {};
    if (me.user) this.sql.exec('INSERT INTO seen (user, at) VALUES (?, ?) ON CONFLICT(user) DO UPDATE SET at = excluded.at', me.user, Date.now());
    // a host who disconnected stops being followed
    if (me.pos) { const pos = this.rt(ws)[me.user]?.pos || null; this.broadcast({ t: 'pos', user: me.user, name: me.name, pos, at: Date.now() }, { except: ws }); if (spot(pos) !== spot(me.pos)) this.tellReading(me.user, pos); }
    if (me.doing) this.tellDoing(me.user, ws);   // closing Koru: what you were reading goes away too
    this.presenceSoon();
  }
  async webSocketError(ws) { return this.webSocketClose(ws); }

  // ---------- migration from the old server (used once, by the import script) ----------
  async importMessages(rows) {
    this.ctx.storage.transactionSync(() => {
      for (const r of rows) this.sql.exec('INSERT OR IGNORE INTO msgs (id, at, user, name, kind, text, data, reply, edited, deleted, reacts, pinned, fwd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        r.id, r.at, r.user, r.name, r.kind, r.text ?? '', r.data ?? null, r.reply ?? null, r.edited ?? null, r.deleted ?? null, r.reacts ?? null, r.pinned ?? null, r.fwd ?? null);
    });
    return { count: this.sql.exec('SELECT COUNT(*) AS n FROM msgs').toArray()[0].n, lastId: this.lastId() };
  }
}
