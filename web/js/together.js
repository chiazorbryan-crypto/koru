// Koru Together: a mini Discord inside Koru for you and a couple of friends. Read together, chat, profiles.
// The crew lives on the Koru Together server (together-server/, a Cloudflare Worker).
//  - Sign in with GitHub (device sign-in: Koru shows a code, you enter it on github.com/login/device), then
//    type the name your crew sees. Your PC and phone are the same person.
//  - Friends (friends.js): search a username, send a request, and once it's accepted the two of you have a direct chat.
//    Servers without friends (the old one) still show crews instead, where the owner adds people by GitHub username.
//  - Reader: "Read together" shares where you are; friends tap "Read with them" and their Koru follows your page
//    as you scroll, into the next chapter too. Both can turn the pages: whoever scrolls moves everyone (the one who
//    started can switch that off, then touching the pages yourself pauses following and "Catch up" jumps back).
//  - Chat: replies, emoji reactions, edit/delete, pins, bookmarks, reminders, forward, search, emoji picker,
//    meme stickers, pictures and GIFs, voice messages. Messages travel over one live WebSocket: they show the
//    moment they're sent, a dead connection is noticed within seconds and re-opened, and anything missed while
//    away is fetched on reconnect.
//  - Profiles like Discord's: picture and banner (GIFs too), about me, pronouns, status, plus Koru's reading
//    info (streak, badges, chapters, top series, what they're reading now).
'use strict';
(function () {
  const { el, icon } = K;
  const DEFAULT_SERVER = 'https://koru-together.clippilot-api.workers.dev';
  // Koru team members (Team ID sign-in) use the new server, the one Koru Studio uses. Everyone else stays on the one above.
  const TEAM_SERVER = 'https://koru-api.koru-app.workers.dev';
  // Koru's own server. Koru moves there by itself once it says it's open (checkMove), and back if it ever says it isn't.
  const NEW_SERVER = 'https://koru-api.koru-app.workers.dev';
  const SEEN = 'koru-tg-seen', CACHE = 'koru-tg-cache', RECENT = 'koru-tg-recent', BM = 'koru-tg-bookmarks', REM = 'koru-tg-reminders';
  const cfg = () => K.data.settings.together || {};
  const setCfg = patch => { K.data.settings.together = { ...cfg(), ...patch }; K.save('settings'); };
  const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

  const T = K.together = { ws: null, state: 'off', crews: null, crew: null, members: [], msgs: ls.get(CACHE, []), rt: {}, typing: {}, hosting: false, follow: null, paused: false, hasOlder: true, view: null, replyTo: null, editing: null, detached: false, profile: null,
    friends: [], incoming: [], outgoing: [], live: new Map(), kept: new Map(), links: new Map(), doing: new Map(), asking: null };   // doing: what each friend is reading on their own; asking: your "Ask to read together" waiting for an answer   // live: what's known of each chat that isn't open; kept: messages of chats opened before; links: friends you're reading together with
  const plain = u => String(u || '').trim().replace(/\/+$/, '');
  const ownServer = () => { const s = plain(cfg().server); return s && s !== DEFAULT_SERVER && s !== NEW_SERVER ? s : ''; };   // one you typed yourself stays
  const server = () => ownServer() || (cfg().team ? TEAM_SERVER : cfg().moved ? NEW_SERVER : DEFAULT_SERVER);
  const device = () => { let d = cfg().device; if (!d) { d = 'd' + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : String(Math.random()).slice(2) + Date.now()).slice(0, 22); setCfg({ device: d }); } return d; };
  const me = () => cfg().user || null;
  const meId = () => cfg().user?.id;
  const signedIn = () => !!(cfg().token && cfg().user);
  const inCrew = () => signedIn() && !!cfg().crew;
  const dms = () => signedIn() && !!cfg().dms;            // the server has friends and direct chats
  const tickets = () => !!(cfg().team || cfg().api2);     // the new server: one-minute tickets for live connections
  const isDm = () => T.crew?.kind === 'dm';
  const member = id => T.members.find(m => m.id === Number(id)) || (Number(id) === meId() ? { ...me(), presence: 'online' } : null);
  const nameOf = id => member(id)?.name || T.rt[id]?.name || 'Someone';
  const lastId = () => T.msgs.reduce((a, m) => Math.max(a, m.id || 0), 0);
  const seenKey = () => dms() ? SEEN + ':' + cfg().crew : SEEN;   // each direct chat has its own
  const seen = () => ls.get(seenKey(), 0);
  const unread = () => T.msgs.filter(m => m.id > seen() && m.user !== meId() && !m.deleted).length;
  const chatOpen = () => !!T.view?.list?.isConnected && !document.hidden;
  const send = o => { if (T.ws?.readyState === 1) { T.ws.send(JSON.stringify(o)); return true; } return false; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const phone = () => document.documentElement.classList.contains('android');
  const openLink = url => (K.native?.() ? K.api.post('/k/open-external', { url }).catch(() => window.open(url, '_blank')) : window.open(url, '_blank'));
  const nonce = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const copy = (t, msg = 'Copied') => navigator.clipboard?.writeText(t).then(() => K.toast(msg, 'ok'), () => K.toast('Couldn\'t copy', 'error'));
  const recent = () => ls.get(RECENT, ['😂', '🥹', '😭', '❤️', '🔥', '💀']);
  const useEmoji = e => ls.set(RECENT, [e, ...recent().filter(x => x !== e)].slice(0, 16));

  // ---------- talking to the server ----------
  async function api(path, { method = 'GET', body, raw, type } = {}) {
    let r;
    try { r = await fetch(server() + path, { method, headers: { 'Content-Type': type || 'application/json', ...(cfg().token ? { Authorization: 'Bearer ' + cfg().token } : {}) }, body: raw || (body ? JSON.stringify(body) : undefined) }); }
    catch { throw new Error('Couldn\'t reach the Koru Together server. Check your connection.'); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && cfg().token && !path.startsWith('/auth/')) { signOutLocal(); K.toast('Sign in again.', 'error'); K.account?.repaint(); route(); }
    if (!r.ok) { const e = new Error(j.error || 'Something went wrong (' + r.status + ')'); e.status = r.status; throw e; }
    if (j.twofa && j.challenge && path.startsWith('/auth/') && path !== '/auth/2fa' && K.twofa) return K.twofa.ask(j);   // two-step sign-in: the code, then what the sign-in answers (twofa.js)
    return j;
  }
  T.api = api;
  // the one GitHub sign-in: Settings → Your Koru account uses the same session (account.js)
  Object.assign(T, { cfg, setCfg, device, signedIn, me, refresh: () => refresh(), signOut: () => signOutLocal() });
  async function refresh() {
    if (!signedIn()) return null;
    const j = await api('/me'); if (!signedIn()) return null;
    if (cfg().again) setCfg({ again: undefined });
    setCfg({ api2: 'koruId' in j || Array.isArray(j.friends), dms: Array.isArray(j.friends) });
    if (dms()) takeFriends(j);
    T.koruId = j.koruId || null; T.team = Array.isArray(j.team) ? j.team : null;   // only the new server knows teams
    T.password = j.password === true;   // the account can sign in with its Koru ID and a password
    T.twofa = j.twofa || { on: false };   // two-step sign-in (twofa.js)
    setCfg({ user: j.user });
    // a crew you weren't in before: someone added you
    const had = T.crews ? new Set(T.crews.map(x => x.id)) : null;
    const fresh = had ? j.crews.filter(x => !had.has(x.id)) : [];
    T.crews = j.crews; T.profile = j.profile;
    for (const c of fresh) if (c.owner !== meId() && c.kind !== 'dm') {
      const by = c.members.find(x => x.id === c.owner)?.name || 'Someone';
      K.toast(by + ' added you to ' + c.name + '. Open it in Chat.', 'ok');
      K.setNavBadge?.('chat', true);
      try { if ((document.hidden || !document.hasFocus()) && typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('Koru', { body: by + ' added you to ' + c.name }).onclick = () => { window.focus?.(); setCfg({ crew: c.id }); K.go('/chat'); }; } catch {}
    }
    // added to a crew while you had none open: open it
    if (fresh.length && !cfg().crew && !dms()) setCfg({ crew: fresh[0].id });
    const c = j.crews.find(x => x.id === cfg().crew) || (dms() ? null : j.crews[0]) || null;
    if ((c?.id || null) !== (cfg().crew || null)) { setCfg({ crew: c?.id || null }); T.msgs = []; ls.set(CACHE, []); ls.set(SEEN, 0); }
    T.crew = c;
    if (c && T.state === 'off') connect();
    if (!c) disconnect();
    syncLite();
    pushStats();
    badge();
    return j;
  }
  T.refresh = refresh;
  // your friends and requests, from /me or from anything you did to one of them
  let known = null;
  function takeFriends(j) {
    if (!Array.isArray(j.friends)) return;
    const was = known; known = { f: new Set(j.friends.map(x => x.id)), i: new Set(j.incoming.map(x => x.id)), o: new Set(j.outgoing.map(x => x.id)) };
    T.friends = j.friends; T.incoming = j.incoming; T.outgoing = j.outgoing;
    if (was) {
      for (const x of j.incoming) if (!was.i.has(x.id)) tellMe(x.name + ' wants to be your friend.', 'Friend request', '/chat');
      for (const x of j.friends) if (was.o.has(x.id)) tellMe(x.name + ' accepted your friend request.', 'Friend request', x.conv ? '/chat/' + x.conv : '/chat');
    }
    K.friends?.paint(); badge();
  }
  function tellMe(text, title, to) {
    K.toast(text, 'ok');
    if (T.profile?.status === 'dnd') return;
    try { if ((document.hidden || !document.hasFocus()) && typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification(title, { body: text }).onclick = () => { window.focus?.(); K.go(to); }; } catch {}
  }
  // open another chat. What was on screen is kept, and everything of the old one is let go first
  function open(id) {
    id = id || null;
    if (id === (cfg().crew || null)) return;
    if (T.follow) stopFollow(true);
    stopVoice(true);
    if (cfg().crew && !T.detached) { T.kept.set(cfg().crew, T.msgs.slice(-200)); if (T.kept.size > 30) T.kept.delete(T.kept.keys().next().value); }
    const old = cfg().crew, lm = [...T.msgs].reverse().find(x => x.id && !x.deleted), was = { members: T.members, last: lm || null, reading: null, unread: false, lastId: lastId() };
    disconnect(); asking++;
    setCfg({ crew: id });
    T.msgs = T.kept.get(id) || []; T.members = []; T.rt = {}; T.typing = {}; T.replyTo = null; T.editing = null; T.detached = false; T.hasOlder = true; lastIdKnown = 0; tries = 0;
    T.crew = (T.crews || []).find(x => x.id === id) || null;
    cache(); syncLite(); if (old && (T.crews || []).some(c => c.id === old && !c.closed)) T.live.set(old, was);
    badge(); if (id) connect();
  }
  T.open = open;
  function signOutLocal() {
    disconnect();
    const s = { ...cfg() }; delete s.token; delete s.user; delete s.crew; delete s.team; delete s.by; delete s.suggest; delete s.dms; delete s.api2; for (const x of Object.keys(localStorage).filter(x => x.startsWith(SEEN + ':'))) localStorage.removeItem(x); queue = []; known = null; T.friends = []; T.incoming = []; T.outgoing = []; T.live.clear(); T.kept.clear(); stopHosting(); T.koruId = null; T.team = null; K.data.settings.together = s; K.save('settings');
    T.crews = null; T.crew = null; T.msgs = []; ls.set(CACHE, []); K.setNavBadge?.('chat', false); syncLite(); T.profile = null;
  }

  // ---------- moving to Koru's own server ----------
  let moveAt = 0;
  async function checkMove(url = T.moveUrl || NEW_SERVER) {
    if (ownServer() || cfg().team || T.hosting || T.follow || Date.now() - moveAt < 60000) return;
    moveAt = Date.now();
    let j; try { const r = await fetch(url + '/health', { cache: 'no-store', signal: AbortSignal.timeout(8000) }); if (!r.ok) return; j = await r.json(); } catch { return; }
    if (j?.app !== 'koru-api' || typeof j.open !== 'boolean' || j.open === !!cfg().moved || ownServer() || cfg().team || T.hosting || T.follow) return;
    const was = signedIn();
    signOutLocal();   // sign-ins aren't moved. Your library stays on this device, and is in your account there too
    setCfg({ moved: j.open, server: undefined, again: was || undefined });
    if (was) { K.toast('Koru moved to its own server. Sign in once more: your friends, chats and library are there.', 'ok'); K.setNavBadge?.('chat', true); }
    K.account?.repaint(); route();
  }
  T.checkMove = checkMove;
  setTimeout(() => checkMove(), 6000); setInterval(() => { if (!document.hidden) checkMove(); }, 10 * 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - moveAt > 5 * 60e3) checkMove(); });
  T.againNote = () => cfg().again ? el('p.tg-again', { text: 'Koru moved to its own server. Sign in once more with the same account as before (GitHub), and your friends, chats and library are all there.' }) : null;

  // ---------- the live connection ----------
  // One WebSocket. A ping every 20 s; if no pong comes back within 8 s the connection is treated as dead and
  // re-opened at once (a half-dead socket never sits there silently). Re-opening is immediate the first time,
  // then backs off a little. Coming back to Koru or getting the network back re-opens it straight away.
  let pingT = 0, pongT = 0, retryT = 0, tries = 0;
  function disconnect() { clearTimeout(retryT); clearInterval(pingT); clearTimeout(pongT); const w = T.ws; T.ws = null; T.state = 'off'; try { w?.close(); } catch {} }
  // the new server takes a one-minute ticket instead of the sign-in itself in the address
  const getTicket = () => api('/ws-ticket', { method: 'POST', body: { device: device() } }).then(j => j.ticket);
  const socket = (crew, ticket, extra = {}) => ticket ? new WebSocket(server().replace(/^http/, 'ws') + `/crews/${crew}/ws?` + new URLSearchParams(extra), ['koru.v1', 'ticket.' + ticket]) : new WebSocket(server().replace(/^http/, 'ws') + `/crews/${crew}/ws?` + new URLSearchParams({ token: cfg().token, device: device(), ...extra }));
  let asking = 0;
  function connect(ticket) {
    clearTimeout(retryT);
    if (!inCrew()) return;
    if (tickets() && typeof ticket !== 'string') {
      const mine = ++asking; T.state = 'connecting'; paint();
      getTicket().then(t => { if (mine === asking) connect(t); }, () => { if (mine !== asking) return; T.state = 'off'; paint(); if (inCrew()) retryT = setTimeout(connect, Math.min(15000, 1000 * 2 ** ++tries)); });
      return;
    }
    const old = T.ws; T.ws = null; try { old?.close(); } catch {}
    let ws;
    try { ws = socket(cfg().crew, ticket); }
    catch { T.state = 'off'; paint(); return; }
    let opened = false;
    T.ws = ws; T.state = 'connecting'; paint();
    ws.onopen = () => {
      if (T.ws !== ws) return;
      opened = true; tries = 0; T.state = 'on';
      clearInterval(pingT);
      pingT = setInterval(() => {
        if (ws.readyState !== 1) return;
        ws.send('ping');
        clearTimeout(pongT);
        pongT = setTimeout(() => { if (T.ws === ws) { try { ws.close(); } catch {} ws.onclose?.({ code: 1006 }); } }, 8000);
      }, 20000);
      if (idleNow) send({ t: 'idle', on: true });
      if (doingNow && isDm()) send({ t: 'doing', doing: doingNow });
      flushQueue();
      paint();
    };
    ws.onmessage = e => {
      if (T.ws !== ws) return;
      if (e.data === 'pong') { clearTimeout(pongT); return; }
      clearTimeout(pongT);
      let m; try { m = JSON.parse(e.data); } catch { return; } on(m);
    };
    ws.onclose = e => {
      if (T.ws !== ws) return;
      T.ws = null; clearInterval(pingT); clearTimeout(pongT); T.state = 'off'; paint();
      if (e?.code === 4003) { removed(); return; }
      if (!opened && tries >= 2) refresh().catch(() => {});
      if (inCrew()) retryT = setTimeout(connect, tries++ === 0 ? 300 : Math.min(15000, 1000 * 2 ** tries));
    };
  }
  T.connect = connect;
  document.addEventListener('visibilitychange', () => { if (!document.hidden && inCrew() && T.state === 'off') { tries = 0; connect(); } if (!document.hidden) markSeen(); });
  window.addEventListener('online', () => { if (inCrew() && T.state !== 'on') { tries = 0; connect(); } });
  // messages typed while the connection is re-opening go out the moment it's back
  let queue = [];
  function sendOrQueue(o) { if (!send(o)) { queue.push({ o, to: cfg().crew }); if (T.state === 'off') { tries = 0; connect(); } } }
  function flushQueue() { const q = queue; queue = []; for (const x of q) if (x.to === cfg().crew) send(x.o); else queue.push(x); }   // only ever into the chat they were typed in
  function removed(deleted) {
    if (T.leaving) { T.leaving = false; return; }
    K.toast(deleted ? (T.crew?.name || 'The crew') + ' was deleted by its owner.' : 'You were removed from ' + (T.crew?.name || 'the crew') + '.', 'error');
    setCfg({ crew: null }); T.crew = null; T.msgs = []; ls.set(CACHE, []);
    if (T.follow) stopFollow(true);
    if (T.hosting) { T.hosting = false; clearInterval(posT); paintPill(); }
    refresh().catch(() => {}).finally(route);
  }

  // You show as online whenever Koru is running with internet (also in the tray), not only in Chat.
  // Idle is only when you pick it yourself.
  const idleNow = false;
  // the crews you aren't looking at get a light connection too, so you're online in all of them and hear about new messages
  const lite = new Map();
  function syncLite() {
    const want = new Set(signedIn() ? (T.crews || []).filter(c => !c.closed).map(c => c.id).filter(id => id !== cfg().crew).slice(-80) : []);
    for (const [id, l] of lite) if (!want.has(id)) { l.stop = true; clearTimeout(l.retry); clearInterval(l.ping); try { l.ws?.close(); } catch {} lite.delete(id); }
    for (const id of [...T.live.keys()]) if (!want.has(id)) T.live.delete(id);
    for (const id of want) if (!lite.has(id)) openLite(id, { tries: 0 });
  }
  function openLite(id, l) {
    lite.set(id, l);
    if (tickets() && !l.ticket) { getTicket().then(t => { if (l.stop || lite.get(id) !== l) return; l.ticket = t; openLite(id, l); }, () => { if (!l.stop && lite.get(id) === l) l.retry = setTimeout(() => openLite(id, l), Math.min(30000, 1000 * 2 ** ++l.tries)); }); return; }
    let ws; try { ws = socket(id, l.ticket, { lite: '1' }); } catch { return; }
    l.ticket = null;
    l.ws = ws;
    ws.onopen = () => { l.tries = 0; clearInterval(l.ping); l.ping = setInterval(() => { if (ws.readyState === 1) ws.send('ping'); }, 30000); if (doingNow && dms()) ws.send(JSON.stringify({ t: 'doing', doing: doingNow })); };
    ws.onmessage = e => {
      if (e.data === 'pong') return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (side(id, m)) return;
      if (m.t === 'lite') {
        l.last = Math.max(l.last || 0, m.lastId || 0);
        if (dms() && m.members) takeDoing(id, m.doing);
        if (dms() && m.members) { const r = Object.entries(m.reading || {}).find(([u]) => Number(u) !== meId()); setLive(id, { members: m.members, reading: r ? r[1] : null, lastId: m.lastId, read: m.read, last: m.last, unread: !!m.last && m.last.user !== meId() && m.last.id > Math.max(m.read || 0, ls.get(SEEN + ':' + id, 0)) }); }
        return;
      }
      if (m.t === 'presence') { if (dms()) setLive(id, { members: m.members }); return; }
      if (m.t === 'closed') { refresh().catch(() => {}); return; }
      if (m.t === 'read') { if (dms() && m.id >= (T.live.get(id)?.lastId || 0)) setLive(id, { unread: false }); return; }
      if (m.t === 'reading') {
        if (!dms() || m.user === meId()) return;
        const was = T.live.get(id)?.reading; setLive(id, { reading: m.reading });
        if (m.reading && !was) inviteFrom(id, m.user, m.reading);
        return;
      }
      const x = m.t === 'msg' ? m.m : null;
      if (x?.id && x.id > (l.last || 0)) l.last = x.id; else return;   // only brand-new messages, not edits or reactions
      if (dms()) setLive(id, { lastId: x.id, last: { id: x.id, at: x.at, user: x.user, kind: x.kind, text: String(x.text || '').slice(0, 120) }, unread: x.user !== meId() });
      if (dms() && T.profile?.status === 'dnd') { badge(); return; }
      if (x.user !== meId() && !x.deleted) {
        const c = T.crews?.find(y => y.id === id);
        K.setNavBadge?.('chat', true);
        const body = x.text || ({ sticker: 'sent a meme', image: 'sent a picture', voice: 'sent a voice message', together: 'is reading', share: 'shared a series' }[x.kind] || 'sent a message');
        const title = (x.name || 'Someone') + (c && c.kind !== 'dm' ? ' · ' + c.name : '');
        if (reading()) { if (readNotify()) sysNote(title, body, '/chat/' + id); }   // a Windows or phone notification while you read
        else if (K.info?.platform === 'android' && document.hidden) sysNote(title, body, '/chat/' + id);
        else try { if ((document.hidden || !document.hasFocus()) && typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification((x.name || 'Someone') + ' · ' + (c?.name || 'Koru'), { body }).onclick = () => { window.focus?.(); setCfg({ crew: id }); disconnect(); T.msgs = []; ls.set(CACHE, []); ls.set(SEEN, 0); refresh().then(() => K.go('/chat')); }; } catch {}
      }
    };
    ws.onclose = e => { clearInterval(l.ping); if (l.stop || lite.get(id) !== l) return; if (e.code === 4003) { lite.delete(id); refresh().catch(() => {}); return; } l.retry = setTimeout(() => openLite(id, l), Math.min(30000, 1000 * 2 ** ++l.tries)); };
  }
  T.syncLite = syncLite;
  function setLive(id, patch) { T.live.set(id, { ...(T.live.get(id) || {}), ...patch }); K.friends?.paint(); badge(); }

  // ---------- what the server sends ----------
  function upsert(x) {
    const i = T.msgs.findIndex(y => (y.id && y.id === x.id) || (x.nonce && y.nonce === x.nonce && !y.id));
    if (i >= 0) T.msgs[i] = x; else { T.msgs.push(x); T.msgs.sort((a, b) => (a.id || 1e15) - (b.id || 1e15)); }
    return i < 0;
  }
  function on(m) {
    if (side(cfg().crew, m)) return;
    if (m.t === 'init') {
      T.members = m.members || []; T.rt = m.rt || {}; if (isDm()) { takeDoing(cfg().crew, m.doing); K.friends?.paint(); }
      if (m.crew) T.crew = { ...T.crew, ...m.crew };
      if (m.me) setCfg({ user: { ...me(), ...m.me } });
      const have = T.detached ? 0 : lastId();
      if (have && have < m.lastId && (!m.msgs.length || m.msgs[0].id > have + 1)) {
        // missed more than a page while away: keep what we have and fetch the gap
        for (const x of m.msgs) upsert(x);
        send({ t: 'since', after: have });
      } else if (!have) { T.msgs = m.msgs; T.detached = false; }
      else for (const x of m.msgs) upsert(x);
      T.hasOlder = (T.msgs[0]?.id || 0) > 1;
      if (T.hosting) sharePos(true);
      cache(); paintAll(); badge();
    } else if (m.t === 'msg') {
      const x = m.m;
      if (T.detached) { if (x.user === meId()) jumpPresent(); return; }
      const isNew = upsert(x);
      delete T.typing[x.user];
      cache(); paintList(); badge(); if (dms()) K.friends?.paint();
      if (isNew && x.user !== meId()) notify(x);
    } else if (m.t === 'since') {
      for (const x of m.msgs) upsert(x);
      if (m.more && m.msgs.length) send({ t: 'since', after: m.msgs[m.msgs.length - 1].id });   // it comes 500 at a time
      cache(); paintList(); badge();
    } else if (m.t === 'upd') {
      const i = T.msgs.findIndex(y => y.id === m.m.id);
      if (i >= 0) { T.msgs[i] = m.m; cache(); paintOne(m.m); }
      for (const p of [T.view?.panelList]) if (p) p.dispatchEvent(new CustomEvent('upd', { detail: m.m }));
    } else if (m.t === 'closed') {
      if (T.crew) T.crew.closed = !!m.closed;
      if (m.closed) { T.rt = {}; if (T.follow) stopFollow(true); }
      refresh().catch(() => {}).finally(route);
    } else if (m.t === 'fail') {
      T.msgs = T.msgs.filter(y => y.nonce !== m.nonce || y.id); paintList(); K.toast(m.error, 'error');
    } else if (m.t === 'pinned') {
      if (m.by !== me()?.name) K.toast(m.by + ' pinned a message');
    } else if (m.t === 'older') {
      const ids = new Set(T.msgs.map(x => x.id));
      T.msgs = [...m.msgs.filter(x => !ids.has(x.id)), ...T.msgs];
      T.hasOlder = m.msgs.length >= 60 && (T.msgs[0]?.id || 0) > 1;
      paintList(true);
    } else if (m.t === 'around') {
      T.msgs = m.msgs; T.detached = m.msgs.length && m.msgs[m.msgs.length - 1].id < lastIdKnown;
      T.hasOlder = (T.msgs[0]?.id || 0) > 1;
      paintList(); flash(m.id);
    } else if (m.t === 'pins' || m.t === 'search') {
      showPanel(m.t === 'pins' ? 'Pinned messages' : 'Search: ' + m.q, m.msgs.slice().reverse(), m.t === 'pins' ? 'Nothing pinned yet. Pin a message from its menu.' : 'Nothing found.');
    } else if (m.t === 'presence') {
      T.members = m.members || []; if (T.crew) T.crew.members = T.members; paintHead(); paintPill(); if (isDm()) K.friends?.paint();
    } else if (m.t === 'pos') {
      const key = String(m.user);
      if (m.user === meId()) return;   // your other device
      if (m.pos?.drive) { driven(m); return; }   // someone reading with you turned the page
      const was = !!T.rt[key];
      if (m.pos) T.rt[key] = { name: m.name, pos: m.pos, at: m.at }; else delete T.rt[key];
      if (T.follow === key) { if (m.pos) { if (!T.paused && !driving()) { quietUntil = Date.now() + 700; K.readerGoto?.(m.pos); } } else { K.toast(m.name + ' stopped reading together'); stopFollow(true); } }
      else if (m.pos && !was) invite(key);
      paintReading(); paintPill(); if (isDm()) K.friends?.paint();
    } else if (m.t === 'typing') {
      T.typing[m.user] = Date.now(); paintTyping(); setTimeout(paintTyping, 4200);
    } else if (m.t === 'removed') removed(m.deleted);
    else if (m.t === 'crew') {
      if (!m.name || !T.crew) return;
      const ownerChanged = T.crew.owner !== m.owner;
      T.crew.name = m.name; T.crew.owner = m.owner;
      const c = (T.crews || []).find(x => x.id === T.crew.id); if (c) { c.name = m.name; c.owner = m.owner; }
      if (ownerChanged && m.owner === meId()) K.toast('You own ' + m.name + ' now.', 'ok');
      route();
    }
  }
  let lastIdKnown = 0;
  function cache() { if (!T.detached) { lastIdKnown = Math.max(lastIdKnown, lastId()); ls.set(CACHE, T.msgs.filter(x => x.id).slice(-200)); } }
  function markSeen() { if (chatOpen() && !T.detached && lastId() > seen()) { ls.set(seenKey(), lastId()); if (dms()) send({ t: 'read', id: lastId() }); else K.setNavBadge?.('chat', false); } }
  function badge() { markSeen(); K.setNavBadge?.('chat', unread() > 0 || (dms() && (T.incoming.length > 0 || [...T.live.values()].some(x => x.unread)))); }

  // a message while you're elsewhere: a toast in Koru, a Windows notification when Koru is in the background
  const preview = x => x.deleted ? 'deleted a message' : x.kind === 'share' ? 'shared ' + (x.data?.title || 'a series') : x.kind === 'together' ? 'is reading ' + (x.data?.title || '') + ' together'
    : x.kind === 'sticker' ? 'sent a sticker' : x.kind === 'image' ? 'sent a picture' : x.kind === 'voice' ? 'sent a voice message' : x.text;
  function notify(x) {
    if (chatOpen()) return;
    if (T.profile?.status === 'dnd') return;
    const text = preview(x), title = x.name + (T.crew && !isDm() ? ' · ' + T.crew.name : '');
    if (reading()) { if (readNotify()) sysNote(title, text, '/chat/' + (cfg().crew || '')); }
    else if (document.hidden || !document.hasFocus()) sysNote(title, text, '/chat/' + (cfg().crew || ''));
    else K.toast(x.name + ': ' + String(text).slice(0, 80));
  }
  // A message while you read: a Windows notification on a PC, a phone notification on Android (who sent it and the
  // message), so the page isn't covered. Settings → Reading → While you read → "Message notifications while reading"
  // turns them off for reading without interruptions.
  const reading = () => document.documentElement.classList.contains('reading') && !document.hidden;
  const readNotify = () => K.readerSettings?.().msgNotify !== false;
  function sysNote(title, body, go) {
    body = String(body || '').slice(0, 300);
    if (K.info?.platform === 'android') { K.api.post('/k/notify', { title: String(title).slice(0, 80), body, go }).catch(() => {}); return; }
    try {
      if (typeof Notification !== 'undefined' && Notification.permission !== 'denied') {
        const n = new Notification(String(title).slice(0, 80), { body: body.slice(0, 140), silent: false });
        n.onclick = () => { window.focus?.(); K.go(go || '/chat'); };
      }
    } catch {}
  }
  T.sysNote = sysNote;

  // someone started reading: a small card that lets you join
  function invite(key) {
    if (T.follow || joining === String(key)) return;
    const r = T.rt[key]; if (!r?.pos) return;
    document.querySelector('.tg-invite')?.remove();
    const card = el('div.tg-invite.glass',
      r.pos.cover ? el('img', { src: r.pos.cover, alt: '', loading: 'lazy' }) : null,
      el('div.tg-it', el('b', { text: r.name + ' is reading' }), el('span', { text: r.pos.title + ' · ' + r.pos.chapterName })),
      el('button.btn.small.primary', { onclick: () => { card.remove(); follow(key); } }, 'Read with them'),
      el('button.btn.small.icon', { title: 'Not now', onclick: () => card.remove() }, icon('x')));
    document.body.append(card);
    setTimeout(() => card.remove(), 20000);
  }

  // the same, from a friend whose chat isn't open
  function inviteFrom(conv, user, r) {
    if (T.follow || joining === String(user) || T.profile?.status === 'dnd') return;
    const f = T.friends.find(x => x.id === user); if (!f) return;
    document.querySelector('.tg-invite')?.remove();
    const card = el('div.tg-invite.glass', r.cover ? el('img', { src: r.cover, alt: '', loading: 'lazy' }) : null,
      el('div.tg-it', el('b', { text: f.name + ' is reading' }), el('span', { text: r.title + ' · ' + r.chapterName })),
      el('button.btn.small.primary', { onclick: () => { card.remove(); joinFriend(conv, user); } }, 'Read with them'),
      el('button.btn.small.icon', { title: 'Not now', onclick: () => card.remove() }, icon('x')));
    document.body.append(card); setTimeout(() => card.remove(), 20000);
  }
  // open their chat's connection, then follow them
  let joining = null;
  async function joinFriend(conv, user, ms = 8000) {
    if (conv !== cfg().crew) open(conv);
    joining = String(user);
    try {
      for (let i = 0; i < ms / 200 && cfg().crew === conv; i++) { if (T.rt[String(user)]?.pos) { follow(user); return; } await wait(200); }
      if (cfg().crew === conv) K.toast("They aren't reading right now.");
    } finally { if (joining === String(user)) joining = null; }
  }
  T.joinFriend = joinFriend;

  // ---------- what friends are reading on their own, and "Ask to read together" ----------
  // While you read a chapter, your friends see its name in Chat (Settings: your status menu, "Show friends what I'm
  // reading"). They can ask to read together; you get a pop-up, and if you say yes you become the host and they follow
  // your page. You choose whether they can turn the pages too (and can change it any time from the bar).
  let doingNow = null, doingKey = '', askT = 0, askCard = null;
  const shareDoing = () => cfg().showReading !== false;
  const brief = p => p ? { title: p.title, chapterName: p.chapterName, cover: p.cover || null, provider: p.provider, slug: p.slug, chapterSlug: p.chapterSlug } : null;
  function tellDoing(force) {
    if (!signedIn() || !dms()) return;
    const on = shareDoing() && T.profile?.status !== 'invisible' && !K.incognito?.() && document.documentElement.classList.contains('reading');
    const p = on ? brief(K.readerPos?.()) : null;
    if (on && !p) return;   // a chapter is loading: keep the last one
    const k = p ? p.provider + '|' + p.slug + '|' + p.chapterSlug : '';
    if (!force && k === doingKey) return;
    doingKey = k; doingNow = p;
    const o = JSON.stringify({ t: 'doing', doing: p });
    for (const l of lite.values()) if (l.ws?.readyState === 1) l.ws.send(o);
    if (isDm() && T.ws?.readyState === 1) T.ws.send(o);
  }
  T.tellDoing = tellDoing;
  setInterval(() => tellDoing(), 2500);
  window.addEventListener('hashchange', () => setTimeout(() => tellDoing(), 500));
  // the friend in a direct chat, from its id
  const friendOf = conv => T.friends.find(f => f.conv === conv) || null;
  function takeDoing(conv, map) {
    const f = friendOf(conv); if (!f) return;
    const d = map?.[f.id] || map?.[String(f.id)];
    if (d) T.doing.set(f.id, d); else T.doing.delete(f.id);
  }
  const sockOf = conv => conv === cfg().crew ? T.ws : lite.get(conv)?.ws;
  function paintAsk() { K.friends?.paint(); paintReading(); paintHead(); }
  // things both kinds of connection can bring; true when it was one of them
  function side(conv, m) {
    if (m.t === 'doing') { if (m.user !== meId()) { if (m.doing) T.doing.set(m.user, m.doing); else T.doing.delete(m.user); paintAsk(); } return true; }
    if (m.t === 'ask') { asked(conv, m); return true; }
    if (m.t === 'ask-done') { if (askCard?.id === m.id) askCard.close(); return true; }
    if (m.t === 'ask-sent') return true;
    if (m.t === 'ask-no') {
      if (T.asking?.conv === conv) { const n = T.asking.name; T.asking = null; clearTimeout(askT); paintAsk(); K.toast(m.why === 'wait' ? 'Wait a moment before asking again.' : m.why === 'dnd' ? n + ' is on Do Not Disturb.' : n + " isn't on Koru right now."); }
      return true;
    }
    if (m.t === 'ask-reply') { answered(conv, m); return true; }
    return false;
  }
  function askRead(f) {
    if (!f?.conv) return;
    if (T.asking && Date.now() - T.asking.at < 60000) { K.toast('Waiting for ' + T.asking.name + ' to answer…'); return; }
    const ws = sockOf(f.conv);
    if (ws?.readyState !== 1) { K.toast('Not connected yet. Try again in a moment.', 'error'); return; }
    ws.send(JSON.stringify({ t: 'ask' }));
    T.asking = { conv: f.conv, user: f.id, name: f.name, at: Date.now() };
    clearTimeout(askT); askT = setTimeout(() => { if (T.asking?.conv === f.conv) { T.asking = null; paintAsk(); K.toast(f.name + " didn't answer."); } }, 60000);
    K.toast('Asked ' + f.name + ' to read together. Waiting for them…', 'ok');
    paintAsk();
  }
  T.askRead = askRead;
  // the button: in the friends list (just the icon), the direct chat and profiles
  T.askBtn = (f, small) => { const w = T.asking?.user === f.id; return el('button.btn.small.tg-askbtn' + (small ? '.icon' : '.primary'), { type: 'button', disabled: w, title: w ? 'Asked ' + f.name + '. Waiting for them…' : 'Ask ' + f.name + ' to read together', 'aria-label': 'Ask ' + f.name + ' to read together', onclick: e => { e.stopPropagation(); askRead(f); } }, icon('users'), small ? null : w ? 'Asked…' : 'Ask to read together'); };
  function answered(conv, m) {
    if (!T.asking || T.asking.user !== m.user) return;
    const n = T.asking.name; T.asking = null; clearTimeout(askT); paintAsk();
    if (!m.ok) { K.toast(m.why === 'notreading' ? n + ' stopped reading. Ask again when they open a chapter.' : n + " can't read together right now."); return; }
    K.toast(n + ' said yes! Joining…', 'ok');
    joinFriend(conv, m.user, 20000);
  }
  // a friend asks you: a pop-up, wherever you are in Koru (also on your other devices; answering on one puts it away on all)
  function asked(conv, m) {
    const f = T.friends.find(x => x.id === m.user) || { id: m.user, name: m.name, conv };
    const reply = (ok, why) => { try { sockOf(conv)?.send(JSON.stringify({ t: 'ask-reply', id: m.id, ok, why })); } catch {} };
    if (T.profile?.status === 'dnd') { reply(false, 'busy'); return; }
    if (T.links.has(conv)) { reply(true); return; }   // already reading together with them
    askCard?.close();
    document.querySelector('.tg-invite')?.remove();
    const p = K.readerPos?.();
    const letBoth = el('input', { type: 'checkbox', checked: both() });
    const card = el('div.tg-invite.tg-askc.glass', { role: 'alertdialog', 'aria-label': f.name + ' wants to read with you' },
      face({ ...f, presence: 'online' }, '', false),
      el('div.tg-it', el('b', { text: f.name + ' wants to read with you' }), el('span', { text: p ? p.title + ' · ' + p.chapterName : 'Open a chapter to read together' }),
        el('label.tg-askboth', letBoth, el('span', { text: 'Let ' + f.name + ' turn the pages too' }))),
      el('div.tg-askbtns', el('button.btn.small.primary', { onclick: () => yes() }, icon('users'), 'Read together'), el('button.btn.small', { onclick: () => no() }, 'Not now')));
    let t = 0;
    const close = () => { clearTimeout(t); card.remove(); if (askCard === me2) askCard = null; };
    const me2 = askCard = { id: m.id, close };
    const yes = () => { close(); if (!K.readerPos?.()) { reply(false, 'notreading'); K.toast('Open a chapter first, then ask ' + f.name + ' to try again.'); return; } reply(true); hostWith(f, letBoth.checked); };
    const no = () => { close(); reply(false); };
    t = setTimeout(() => { close(); reply(false, 'missed'); }, 45000);
    document.body.append(card);
    try { navigator.vibrate?.(30); } catch {}
    try { if ((document.hidden || !document.hasFocus()) && typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification(f.name + ' wants to read with you', { body: 'Open Koru to say yes' }).onclick = () => window.focus?.(); } catch {}
  }
  // say yes: you host, they follow; `letBoth`: they can turn the pages too
  function hostWith(f, letBoth) {
    setCfg({ both: !!letBoth });
    if (T.follow) stopFollow(true);
    if (!T.hosting) { T.hosting = true; lastSent = ''; clearInterval(posT); posT = setInterval(() => sharePos(), 150); }
    if (!T.links.has(f.conv)) linkUp(f.conv, f.name); else sharePos(true);
    K.toast('Reading together with ' + f.name + (letBoth ? ' · you both turn the pages' : ' · only you turn the pages'), 'ok');
    paintPill(); paintReaderBtn(); pushStats(true);
  }

  // ---------- reading together ----------
  let posT = 0, lastSent = '', driveUntil = 0, quietUntil = 0, drove = false, driveT = 0;
  const both = () => cfg().both !== false;   // both can turn the pages (the one who started decides)
  const driving = () => Date.now() < driveUntil;   // you're scrolling yourself right now
  function sharePos(force) {
    if (!T.hosting) return;
    if (!force && Date.now() < quietUntil) return;   // you were just moved by them: don't send it back
    const r = K.readerPos?.();
    if (!r) return;
    const p = { ...r, both: both() };   // a chapter is loading: keep sharing the last spot (stopping is only ever on purpose)
    const s = JSON.stringify(p);
    if (!force && s === lastSent) return;
    if (dms()) { lastSent = s; for (const l of T.links.values()) if (l.ws?.readyState === 1) l.ws.send(JSON.stringify({ t: 'pos', pos: p })); return; }
    if (send({ t: 'pos', pos: p })) lastSent = s;
  }
  // Direct chats: your spot goes to the friends you picked, each over a connection of its own, so opening another
  // chat meanwhile doesn't end it
  function linkUp(conv, name) {
    const l = { name, tries: 0, hello: true, ws: null, stop: false }; T.links.set(conv, l);
    const go = async () => {
      let ws; try { ws = socket(conv, await getTicket()); } catch { if (!l.stop) l.retry = setTimeout(go, Math.min(15000, 1000 * 2 ** ++l.tries)); return; }
      if (l.stop) { try { ws.close(); } catch {} return; }
      l.ws = ws;
      ws.onopen = () => {
        l.tries = 0; clearInterval(l.ping); l.ping = setInterval(() => { if (ws.readyState === 1) ws.send('ping'); }, 20000);
        const p = K.readerPos?.(); if (!p) return;
        if (l.hello) { l.hello = false; ws.send(JSON.stringify({ t: 'send', kind: 'together', text: 'started reading together', data: p, nonce: nonce() })); }
        ws.send(JSON.stringify({ t: 'pos', pos: p }));
      };
      ws.onmessage = e => {
        if (e.data === 'pong') return;
        if (/^\{"t":"closed","closed":true/.test(e.data)) { unlink(conv); return; }
        if (/^\{"t":"pos"/.test(e.data)) { try { const m = JSON.parse(e.data); if (m.pos?.drive && m.user !== meId()) driven(m); } catch {} }
      };
      ws.onclose = () => { clearInterval(l.ping); if (l.stop) return; l.retry = setTimeout(go, Math.min(15000, 500 * 2 ** ++l.tries)); };
    };
    go();
  }
  function unlink(conv) {
    const l = T.links.get(conv); if (!l) return;
    l.stop = true; clearTimeout(l.retry); clearInterval(l.ping); T.links.delete(conv);
    try { if (l.ws?.readyState === 1) l.ws.send(JSON.stringify({ t: 'pos', pos: null })); l.ws?.close(); } catch {}
    if (T.hosting && !T.links.size) { stopHosting(); paintReaderBtn(); K.toast('Stopped reading together'); } else paintPill();
  }
  function stopHosting() { for (const c of [...T.links.keys()]) { const l = T.links.get(c); l.stop = true; clearTimeout(l.retry); clearInterval(l.ping); try { if (l.ws?.readyState === 1) l.ws.send(JSON.stringify({ t: 'pos', pos: null })); l.ws?.close(); } catch {} } T.links.clear(); if (T.hosting) { T.hosting = false; clearInterval(posT); lastSent = ''; paintPill(); paintReaderBtn(); } }
  async function hostFriends() {
    if (T.hosting) { stopHosting(); K.toast('Stopped reading together'); paintReaderBtn(); pushStats(true); return; }
    const list = T.friends.filter(f => f.conv);
    if (!list.length) { K.toast('Add a friend in the Chat tab first.'); return; }
    const pick = list.length === 1 ? list : await K.friends.pick('Read together with', { many: true, last: 'koru-tg-readwith', go: 'Start' });
    if (!pick?.length || T.hosting || !dms()) return;
    T.hosting = true; stopFollow(true); lastSent = '';
    for (const f of pick) linkUp(f.conv, f.name);
    posT = setInterval(() => sharePos(), 150);
    K.toast(pick.map(f => f.name).join(', ') + ' can follow along now', 'ok');
    paintPill(); paintReaderBtn(); pushStats(true);
  }
  T.toggleHost = () => {
    if (dms()) { hostFriends(); return; }
    if (!inCrew()) { K.toast('Sign in and make or join a crew in the Chat tab first.'); return; }
    T.hosting = !T.hosting;
    if (T.hosting) {
      stopFollow(true);
      lastSent = ''; sharePos(true);
      const p = K.readerPos?.();
      if (p) send({ t: 'send', kind: 'together', text: 'started reading together', data: p, nonce: nonce() });
      posT = setInterval(() => sharePos(), 150);   // only sends when your spot moved
      K.toast('Reading together: your crew can follow along now', 'ok');
    } else { clearInterval(posT); send({ t: 'pos', pos: null }); lastSent = ''; K.toast('Stopped reading together'); }
    paintPill(); paintReaderBtn(); pushStats(true);
  };
  function follow(key) {
    key = String(key);
    const r = T.rt[key]; if (!r?.pos) { K.toast(nameOf(key) + ' isn\'t reading right now.'); return; }
    if (T.hosting) T.toggleHost();
    T.follow = key; T.paused = false;
    document.querySelector('.tg-invite:not(.tg-askc)')?.remove();
    K.readerGoto?.(r.pos);
    paintPill(); paintReaderBtn();
  }
  T.followUser = follow;
  function stopFollow(quiet) { if (!T.follow) return; T.follow = null; T.paused = false; clearInterval(driveT); driveT = 0; if (drove) { drove = false; send({ t: 'pos', pos: null }); } paintPill(); paintReaderBtn(); if (!quiet) K.toast('Stopped following'); }
  // can the person you follow be moved by you? (they started with both turning the pages)
  const shared = () => !!(T.follow && T.rt[T.follow]?.pos?.both);
  // you scrolled, tapped or pressed a key in the pages
  const touched = () => {
    if (T.hosting) { driveUntil = Date.now() + 1500; return; }   // their page turns wait while you scroll
    if (!T.follow || T.paused) return;
    if (!shared()) { T.paused = true; paintPill(); return; }
    driveUntil = Date.now() + 1500;
    if (!driveT) driveT = setInterval(() => {   // while you scroll, everyone comes along
      const r = K.readerPos?.();
      if (r && T.follow) { const s = JSON.stringify(r); if (s !== lastSent) { lastSent = s; if (send({ t: 'pos', pos: { ...r, drive: 1 } })) drove = true; } }
      if (!driving()) { clearInterval(driveT); driveT = 0; }
    }, 150);
  };
  const pause = e => { if (e.target?.closest?.('.reader .pages')) touched(); };
  for (const ev of ['wheel', 'touchstart', 'pointerdown']) document.addEventListener(ev, pause, { passive: true, capture: true });
  document.addEventListener('keydown', e => { if (document.documentElement.classList.contains('reading') && /Arrow|Page|Space|^ $/.test(e.key + e.code)) touched(); }, true);
  // someone reading with you turned the page: come along, unless you're scrolling yourself right now
  function driven(m) {
    const key = String(m.user);
    if (T.hosting) {
      if (!both() || driving()) return;
      quietUntil = Date.now() + 700; lastSent = '';
      K.readerGoto?.(m.pos);
    } else if (T.follow === key && !T.paused && !driving()) { quietUntil = Date.now() + 700; K.readerGoto?.(m.pos); }
  }
  window.addEventListener('hashchange', () => setTimeout(() => {
    if (document.documentElement.classList.contains('reading')) return;
    if (T.hosting) T.toggleHost();
    if (T.follow) stopFollow(true);
  }, 300));
  // On phones the bar fades away after 5 seconds (it covers the pages); it comes back when something changes, and stays
  // while you're paused so "Catch up" is there. Stopping is in the hold-the-page menu: "Stop read together".
  let pillSig = '', pillT = 0;
  function pillFade(pill) {
    if (!document.documentElement.classList.contains('android')) return;
    const sig = pill.textContent + (T.paused ? '|p' : '');
    if (sig === pillSig) return;
    pillSig = sig; clearTimeout(pillT); pill.classList.remove('tg-hide');
    if (!T.paused) pillT = setTimeout(() => pill.classList.add('tg-hide'), 5000);
  }
  function paintPill() {
    let pill = document.querySelector('.tg-pill');
    if (!T.hosting && !T.follow) { pill?.remove(); pillSig = ''; clearTimeout(pillT); return; }
    if (!pill) { pill = el('div.tg-pill.glass'); document.body.append(pill); }
    const others = T.members.filter(m => m.online && m.id !== meId()).map(m => m.name);
    const bothBtn = () => el('button.btn.small.tg-both' + (both() ? '.on' : ''), { title: both() ? 'Both of you can turn the pages. Click so only you can.' : 'Only you turn the pages. Click so both of you can.', 'aria-pressed': String(both()), onclick: () => { setCfg({ both: !both() }); sharePos(true); paintPill(); K.toast(both() ? 'Both of you can turn the pages' : 'Only you turn the pages now', 'ok'); } }, icon('users'), both() ? 'Both turn pages' : 'Only me');
    if (T.hosting && dms()) pill.replaceChildren(el('i.tg-live'), el('span', { text: 'Reading together with ' + [...T.links.values()].map(l => l.name).join(', ') }), bothBtn(), el('button.btn.small', { onclick: () => T.toggleHost() }, 'Stop'));
    else if (T.hosting) pill.replaceChildren(el('i.tg-live'), el('span', { text: 'Reading together' + (others.length ? ' · ' + others.join(', ') + ' online' : '') }),
      bothBtn(), el('button.btn.small', { onclick: () => T.toggleHost() }, 'Stop'));
    else if (shared() && !T.paused) pill.replaceChildren(el('i.tg-live'), el('span', { text: 'Reading with ' + nameOf(T.follow) + ' · you both turn the pages' }), el('button.btn.small', { onclick: () => stopFollow() }, 'Stop'));
    else pill.replaceChildren(...[el('i.tg-live' + (T.paused ? '.off' : '')), el('span', { text: (T.paused ? 'Paused · ' : 'Following ') + nameOf(T.follow) }),
      T.paused ? el('button.btn.small.primary', { onclick: () => { T.paused = false; const r = T.rt[T.follow]; if (r?.pos) K.readerGoto?.(r.pos); paintPill(); } }, 'Catch up') : null,
      el('button.btn.small', { onclick: () => stopFollow() }, 'Stop')].filter(Boolean));
    pillFade(pill);
  }
  // while reading together (hosting or following) it's "Stop read together" (also in the phone's hold-the-page menu)
  const together = () => !!(T.hosting || T.follow);
  const rbTitle = () => together() ? 'Stop read together' : 'Read together: ' + (dms() ? 'friends you pick' : 'your crew') + ' can follow your page';
  T.readerButton = () => inCrew() || dms() ? el('button.btn.icon.tg-rbtn' + (together() ? '.on' : ''), { title: rbTitle(), onclick: () => { if (T.follow && !T.hosting) stopFollow(); else T.toggleHost(); paintReaderBtn(); } }, icon('users')) : null;
  function paintReaderBtn() { document.querySelectorAll('.tg-rbtn').forEach(b => { b.classList.toggle('on', together()); b.title = rbTitle(); }); }

  // ---------- your Koru info on your profile (streak, badges, chapters, top series) ----------
  let statsSent = '';
  function pushStats(force) {
    if (!signedIn() || !K.data?.stats) return;
    if (K.sync?.account?.on() && !K.sync.ranOnce) return;   // a device that hasn't heard from the others yet would send an old streak
    try {
      const st = (K.statsAll?.() || K.data.stats) || {}, days = st.days || {};
      let ch = 0, ms = 0; for (const d of Object.values(days)) { ch += d.ch || 0; ms += d.ms || 0; }
      const got = st.badges || {};
      const badges = (K.lively?.BADGES || []).filter(b => got[b.id]).map(b => ({ e: b.e, name: b.name }));
      const top = Object.values(st.series || {}).filter(s => K.providers?.[s.provider]).sort((a, b) => (b.ms || 0) - (a.ms || 0)).slice(0, 3)
        .map(s => ({ title: s.title, cover: typeof s.cover === 'string' && /^https:\/\//.test(s.cover) ? s.cover : null, provider: s.provider, slug: s.slug }));
      const p = T.hosting ? K.readerPos?.() : null;
      const cur = K.lively?.streak?.().n || 0;
      const stats = { streak: cur, best: Math.max(cur, K.lively?.bestStreak?.(days) || 0), chapters: ch, hours: Math.round(ms / 3600e3), series: Object.keys(st.series || {}).length, badges, top,
        reading: p ? { title: p.title, chapterName: p.chapterName } : null };
      const s = JSON.stringify(stats);
      if (!force && s === statsSent) return;
      statsSent = s;
      api('/me/profile', { method: 'POST', body: { stats } }).then(j => { T.profile = j.profile; }).catch(() => {});
    } catch {}
  }
  setInterval(() => pushStats(), 10 * 60e3);
  document.addEventListener('koru-synced', () => pushStats());

  // ---------- small UI pieces ----------
  const timeOf = at => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dayOf = at => { const d = new Date(at), t = new Date(); if (d.toDateString() === t.toDateString()) return 'Today'; t.setDate(t.getDate() - 1); if (d.toDateString() === t.toDateString()) return 'Yesterday'; return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); };
  const readLink = d => d?.provider && d.slug ? (d.chapterSlug ? `/read/${d.provider}/${encodeURIComponent(d.slug)}/${encodeURIComponent(d.chapterSlug)}${d.page ? '?page=' + d.page : ''}` : `/series/${d.provider}/${encodeURIComponent(d.slug)}`) : null;
  const hue = id => (Number(id) * 137.508) % 360;
  const PRESENCE = { online: 'Online', idle: 'Idle', dnd: 'Do Not Disturb', offline: 'Offline', invisible: 'Invisible' };
  function face(p, size = '', withDot) {
    const f = el('span.tg-face' + size + (K.koinLook?.face(p) || ''), { style: { '--h': hue(p.id), ...(K.koinLook?.vars?.(p) || {}) }, title: p.name, onclick: e => { e.stopPropagation(); showProfile(p.id, e.currentTarget); } },
      p.avatar ? el('img', { src: p.avatar, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : el('b', { text: (p.name || '?').trim().charAt(0).toUpperCase() }));
    if (withDot) f.append(el('i.tg-dot.' + (p.presence || 'offline'), { title: PRESENCE[p.presence || 'offline'] }));
    return f;
  }
  function card(d, label) {
    const go = readLink(d);
    return el('div.tg-card', d.cover ? el('img', { src: d.cover, alt: '', loading: 'lazy' }) : el('div.tg-nocv', icon('book')),
      el('div.tg-it', el('b', { text: d.title || d.slug }), el('span', { text: [d.chapterName, d.page != null && d.total ? 'page ' + (d.page + 1) + ' of ' + d.total : null].filter(Boolean).join(' · ') })),
      go && K.providers[d.provider] ? el('button.btn.small', { onclick: () => K.go(go) }, icon('play'), label || 'Open') : null);
  }
  // text with links made clickable; emoji-only messages show big
  const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s)+$/u;
  function richText(t) {
    const p = el('p');
    if (EMOJI_ONLY.test(t) && [...t.replace(/\s/g, '')].length <= 12) p.classList.add('tg-big');
    const re = /https?:\/\/[^\s<>"]+/g; let last = 0, m;
    while ((m = re.exec(t))) { p.append(t.slice(last, m.index)); const u = m[0]; p.append(el('a', { href: '#', text: u, onclick: e => { e.preventDefault(); openLink(u); } })); last = m.index + u.length; }
    p.append(t.slice(last));
    return p;
  }
  function voicePlayer(d) {
    const audio = new Audio(); audio.preload = 'none'; audio.src = d.url;
    const bar = el('i.tg-vfill'), time = el('small', { text: fmtDur(d.dur || 0) });
    const btn = el('button.btn.icon.small.tg-vplay', { title: 'Play', onclick: () => { if (audio.paused) { document.querySelectorAll('audio.tg-playing').forEach(a => a !== audio && a.pause()); audio.play().catch(() => K.toast('Couldn\'t play it', 'error')); } else audio.pause(); } }, icon('play'));
    audio.onplay = () => { audio.classList.add('tg-playing'); btn.replaceChildren(icon('pause')); };
    audio.onpause = audio.onended = () => { audio.classList.remove('tg-playing'); btn.replaceChildren(icon('play')); };
    audio.ontimeupdate = () => { const dur = audio.duration && isFinite(audio.duration) ? audio.duration : d.dur || 1; bar.style.transform = `scaleX(${Math.min(1, audio.currentTime / dur)})`; time.textContent = fmtDur(audio.currentTime) + ' / ' + fmtDur(dur); };
    const track = el('div.tg-vtrack', { onclick: e => { const r = e.currentTarget.getBoundingClientRect(), dur = audio.duration && isFinite(audio.duration) ? audio.duration : d.dur || 0; if (dur) { audio.currentTime = dur * (e.clientX - r.left) / r.width; if (audio.paused) btn.click(); } } }, bar);
    // a little wave drawn from the recording's levels
    const wave = el('div.tg-wave', ...(d.wave || []).slice(0, 48).map(v => el('i', { style: { height: Math.max(12, Math.min(100, v)) + '%' } })));
    return el('div.tg-voice', btn, el('div.tg-vbody', d.wave?.length ? wave : null, track), time);
  }
  const fmtDur = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function lightbox(src) {
    const box = el('div.tg-light', { onclick: () => box.remove() }, el('img', { src, alt: '' }));
    document.body.append(box);
    const esc = e => { if (e.key === 'Escape') { box.remove(); document.removeEventListener('keydown', esc, true); } };
    document.addEventListener('keydown', esc, true);
  }

  // ---------- a message ----------
  function msgEl(m, prev) {
    const mine = m.user === meId();
    const who = member(m.user) || { id: m.user, name: m.name };
    const first = !prev || prev.user !== m.user || (m.at - prev.at) > 5 * 60e3 || !!m.reply || prev.deleted;
    let body;
    if (m.deleted) body = [el('p.tg-del', { text: 'Message deleted' })];
    else if (m.kind === 'share' && m.data) body = [m.text ? richText(m.text) : null, card(m.data, 'Read')];
    else if (m.kind === 'together' && m.data) body = [el('p.tg-sys', { text: 'Started reading together' }), card(m.data, 'Read'), T.rt[String(m.user)] && !mine ? el('button.btn.small.primary.tg-join', { onclick: () => follow(m.user) }, icon('users'), 'Read with them') : null];
    else if (m.kind === 'sticker' && m.data) body = [el('img.tg-sticker', { src: m.data.url, alt: m.data.name || 'sticker', title: m.data.name || '', loading: 'lazy' })];
    else if (m.kind === 'image' && m.data) body = [el('img.tg-img', { src: m.data.url, alt: '', loading: 'lazy', style: m.data.w && m.data.h ? { aspectRatio: m.data.w + ' / ' + m.data.h } : null, onclick: () => lightbox(m.data.url) }), m.text ? richText(m.text) : null];
    else if (m.kind === 'voice' && m.data) body = [voicePlayer(m.data)];
    else body = [richText(m.text || '')];
    const quote = m.reply ? el('div.tg-quote', { onclick: () => m.reply.id && jumpTo(m.reply.id) },
      icon('reply'), m.reply.gone ? el('i', { text: 'Original message was deleted' }) : [
        el('b', { style: { '--h': hue(m.reply.user) }, text: nameOf(m.reply.user) || m.reply.name }),
        el('span', { text: m.reply.deleted ? 'Message deleted' : m.reply.kind === 'text' ? m.reply.text : '[' + (m.reply.kind === 'sticker' ? 'sticker' : m.reply.kind === 'image' ? 'picture' : m.reply.kind === 'voice' ? 'voice message' : m.reply.kind) + ']' })]) : null;
    const reacts = m.reacts && !m.deleted ? el('div.tg-reacts', ...Object.entries(m.reacts).map(([e, users]) => el('button.tg-react' + (users.includes(meId()) ? '.mine' : ''), {
      title: users.map(nameOf).join(', ') + ' reacted with ' + e, onclick: () => react(m, e) }, el('span', { text: e }), el('b', { text: users.length }))),
      el('button.tg-react.add', { title: 'Add reaction', onclick: ev => emojiPicker(ev.currentTarget, e => react(m, e)) }, icon('smile'))) : null;
    const tools = m.id && !m.deleted ? el('div.tg-tools.glass',
      ...recent().slice(0, 3).map(e => el('button', { title: 'React ' + e, onclick: () => react(m, e) }, el('span', { text: e }))),
      el('button', { title: 'Add reaction', onclick: ev => emojiPicker(ev.currentTarget, e => react(m, e)) }, icon('smile')),
      mine && m.kind === 'text' ? el('button', { title: 'Edit', onclick: () => startEdit(m) }, icon('pencil')) : null,
      el('button', { title: 'Reply', onclick: () => startReply(m) }, icon('reply')),
      el('button', { title: 'More', onclick: ev => msgMenu(m, ev.currentTarget) }, icon('dots'))) : null;
    const node = el('div.tg-msg' + (mine ? '.mine' : '') + (m.id ? '' : '.pending') + (first ? '.first' : '') + (m.pinned ? '.pinned' : '') + (m.reply?.user === meId() && !mine ? '.mention' : ''),
      { dataset: { id: m.id || '' }, style: { '--h': hue(m.user) }, oncontextmenu: e => { if (!m.id || m.deleted) return; e.preventDefault(); msgMenu(m, null, e); } },
      first ? face(who, '.big') : el('time.tg-side', { text: timeOf(m.at || Date.now()) }),
      el('div.tg-col',
        quote,
        first ? el('div.tg-who', el('b' + (K.koinLook?.name(who) || ''), { text: who.name || m.name, style: K.koinLook?.nameVars?.(who) || {}, onclick: e => showProfile(m.user, e.currentTarget) }), K.koinLook?.badge?.(who), K.koinLook?.earned?.(who, 2), el('time', { text: (dayOf(m.at || Date.now()) === 'Today' ? '' : dayOf(m.at) + ' ') + timeOf(m.at || Date.now()) })) : null,
        m.fwd ? el('div.tg-fwd', icon('forward'), 'Forwarded from ' + m.fwd) : null,
        el('div.tg-body', ...body.filter(Boolean), m.edited && !m.deleted ? el('small.tg-edited', { text: '(edited)' }) : null, m.pinned ? el('small.tg-pintag', icon('pin'), 'pinned') : null),
        reacts),
      tools);
    return node;
  }
  function paintList(keepTop) {
    const v = T.view; if (!v?.list?.isConnected) return;
    const L = v.list, nearBottom = L.scrollHeight - L.scrollTop - L.clientHeight < 160, prevH = L.scrollHeight, prevTop = L.scrollTop;
    const out = []; let day = '', prev = null;
    if (T.hasOlder && T.msgs.length) out.push(el('button.btn.small.tg-older', { onclick: () => send({ t: 'older', before: T.msgs[0].id }) }, 'Load earlier messages'));
    if (!T.msgs.length) out.push(el('div.tg-empty', T.state === 'on' ? [el('div.tg-wave-hi', { text: '👋' }), el('b', { text: isDm() ? T.crew.name : 'Welcome to ' + (T.crew?.name || 'your crew') }), el('span', { text: isDm() && T.crew.closed ? 'You aren\'t friends any more.' : 'Say hi, send a meme, or start reading together from any chapter.' })] : 'Connecting…'));
    for (const m of T.msgs) { const d = dayOf(m.at || Date.now()); if (d !== day) { day = d; prev = null; out.push(el('div.tg-day', el('span', { text: d }))); } out.push(msgEl(m, prev)); prev = m; }
    L.replaceChildren(...out);
    if (keepTop) L.scrollTop = prevTop + (L.scrollHeight - prevH);
    else if (nearBottom || !v.scrolled) { L.scrollTop = L.scrollHeight; v.scrolled = true; }
    v.present?.classList.toggle('show', !!T.detached);
    markSeen();
  }
  // one message changed (reaction, edit, pin, delete): swap just that one
  function paintOne(m) {
    const L = T.view?.list; if (!L?.isConnected) return;
    const old = L.querySelector(`.tg-msg[data-id="${m.id}"]`); if (!old) return;
    const i = T.msgs.findIndex(x => x.id === m.id);
    const n = msgEl(m, T.msgs[i - 1] && dayOf(T.msgs[i - 1].at) === dayOf(m.at) ? T.msgs[i - 1] : null);
    old.replaceWith(n);
  }
  function flash(id) { setTimeout(() => { const n = T.view?.list?.querySelector(`.tg-msg[data-id="${id}"]`); if (n) { n.scrollIntoView({ block: 'center' }); n.classList.add('flash'); setTimeout(() => n.classList.remove('flash'), 1600); } }, 60); }
  function jumpTo(id) { if (T.msgs.some(x => x.id === id)) flash(id); else send({ t: 'around', id }); }
  function jumpPresent() { T.detached = false; T.msgs = []; disconnect(); connect(); }

  // ---------- actions on a message ----------
  function react(m, e) { useEmoji(e); sendOrQueue({ t: 'react', id: m.id, emoji: e }); }
  function startReply(m) { T.editing = null; T.replyTo = m; paintCompose(); T.view?.input?.focus(); }
  function startEdit(m) { T.replyTo = null; T.editing = m; const i = T.view?.input; if (i) { i.value = m.text; i.style.height = ''; i.style.height = Math.min(160, i.scrollHeight) + 'px'; i.focus(); } paintCompose(); }
  const bookmarks = () => ls.get(BM, []);
  function toggleBookmark(m) {
    const list = bookmarks(), i = list.findIndex(x => x.id === m.id && x.crew === cfg().crew);
    if (i >= 0) { list.splice(i, 1); K.toast('Bookmark removed'); } else { list.unshift({ ...m, crew: cfg().crew, savedAt: Date.now() }); K.toast('Bookmarked', 'ok'); }
    ls.set(BM, list.slice(0, 200));
  }
  function remind(m, ms, label) {
    const list = ls.get(REM, []); list.push({ at: Date.now() + ms, crew: cfg().crew, msg: { id: m.id, name: m.name, text: preview(m) } }); ls.set(REM, list);
    K.toast('I\'ll remind you ' + label, 'ok'); scheduleReminders();
  }
  let remT = 0;
  function scheduleReminders() {
    clearTimeout(remT);
    const list = ls.get(REM, []); if (!list.length) return;
    const now = Date.now(), due = list.filter(r => r.at <= now), rest = list.filter(r => r.at > now);
    for (const r of due) {
      K.toast('Reminder: ' + r.msg.name + ': ' + String(r.msg.text).slice(0, 60));
      try { if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('Reminder', { body: r.msg.name + ': ' + String(r.msg.text).slice(0, 120) }).onclick = () => { window.focus?.(); if (dms()) { K.go('/chat/' + r.crew); } else K.go('/chat'); setTimeout(() => { if (cfg().crew === r.crew) jumpTo(r.msg.id); }, dms() ? 1800 : 600); }; } catch {}
    }
    if (due.length) ls.set(REM, rest);
    if (rest.length) remT = setTimeout(scheduleReminders, Math.min(...rest.map(r => r.at)) - now + 200);
  }
  function msgMenu(m, anchor, ev) {
    const mine = m.user === meId(), owner = T.crew?.owner === meId();
    const marked = bookmarks().some(x => x.id === m.id && x.crew === cfg().crew);
    const others = (T.crews || []).filter(c => c.id !== cfg().crew && !c.closed), shut = !!T.crew?.closed;
    const item = (ic, label, fn, cls = '') => el('button.tg-mi' + cls, { onclick: () => { close(); fn(); } }, icon(ic), el('span', { text: label }));
    const sub = (ic, label, build) => el('button.tg-mi.sub', { onclick: e => { const r = e.currentTarget.getBoundingClientRect(); build(r); } }, icon(ic), el('span', { text: label }), icon('next', 'tg-chev'));
    const text = m.kind === 'text' ? m.text : m.data?.url || preview(m);
    const menu = el('div.menu.glass.tg-ctx',
      el('div.tg-qr', ...recent().slice(0, 4).map(e => el('button', { title: e, onclick: () => { close(); react(m, e); } }, el('span', { text: e })))),
      sub('smile', 'Add Reaction', r => { close(); emojiPicker({ getBoundingClientRect: () => r }, e => react(m, e)); }),
      el('hr'),
      mine && m.kind === 'text' && !shut ? item('pencil', 'Edit Message', () => startEdit(m)) : null,
      shut ? null : item('reply', 'Reply', () => startReply(m)),
      others.length ? sub('forward', 'Forward', r => {
        const fm = el('div.menu.glass.tg-ctx', el('small.muted', { text: 'Forward to' }), ...others.map(c => el('button.tg-mi', { onclick: async () => { fm.remove(); try { await api(`/crews/${c.id}/messages`, { method: 'POST', body: { kind: m.kind, text: m.text, data: m.data, fwd: isDm() ? 'a direct chat' : T.crew?.name || 'a crew' } }); K.toast('Forwarded to ' + c.name, 'ok'); } catch (er) { K.toast(er.message, 'error'); } } }, icon('users'), el('span', { text: c.name }))));
        placeMenu(fm, r.right + 4, r.top); close(true);
      }) : null,
      el('hr'),
      item('copy', 'Copy Text', () => copy(text)),
      item('pin', m.pinned ? 'Unpin Message' : 'Pin Message', () => sendOrQueue({ t: 'pin', id: m.id })),
      item('bookmark', marked ? 'Remove Bookmark' : 'Bookmark Message', () => toggleBookmark(m)),
      sub('clock', 'Remind Me', r => {
        const opts = [['In 20 minutes', 20 * 60e3], ['In 1 hour', 3600e3], ['In 3 hours', 3 * 3600e3], ['Tomorrow', 24 * 3600e3]];
        const rm = el('div.menu.glass.tg-ctx', ...opts.map(([l, ms]) => el('button.tg-mi', { onclick: () => { rm.remove(); remind(m, ms, l.toLowerCase()); } }, icon('clock'), el('span', { text: l }))));
        placeMenu(rm, r.right + 4, r.top); close(true);
      }),
      item('unread', 'Mark Unread', () => { ls.set(seenKey(), Math.max(0, m.id - 1)); K.setNavBadge?.('chat', true); K.toast('Marked unread'); }),
      mine || owner ? el('hr') : null,
      mine || owner ? item('trash', 'Delete Message', () => { if (confirm('Delete this message? It can\'t be undone.')) sendOrQueue({ t: 'del', id: m.id }); }, '.danger') : null);
    let gone = false;
    function close(keepOutsideClose) { if (gone) return; gone = true; menu.remove(); document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', esc, true); void keepOutsideClose; }
    const out = e => { if (!menu.contains(e.target)) close(); };
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const r = anchor ? anchor.getBoundingClientRect() : { left: ev.clientX, right: ev.clientX, top: ev.clientY, bottom: ev.clientY };
    placeMenu(menu, anchor ? r.right - 230 : r.left, anchor ? r.bottom + 4 : r.top);
    setTimeout(() => { document.addEventListener('pointerdown', out, true); document.addEventListener('keydown', esc, true); }, 0);
  }
  function placeMenu(menu, x, y) {
    document.body.append(menu);
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
    if (!menu._auto) {
      menu._auto = true;
      const off = () => { menu.remove(); document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', esc, true); };
      const out = e => { if (!menu.contains(e.target)) off(); };
      const esc = e => { if (!menu.isConnected) off(); else if (e.key === 'Escape') { e.stopPropagation(); off(); } };   // (the phone's back button sends this too)
      setTimeout(() => { document.addEventListener('pointerdown', out, true); document.addEventListener('keydown', esc, true); }, 0);
    }
  }

  // ---------- emoji picker ----------
  function emojiPicker(anchor, pick) {
    document.querySelector('.tg-emoji')?.remove();
    const cats = window.KORU_EMOJI || [];
    const q = el('input.txt', { type: 'text', placeholder: 'Find an emoji', spellcheck: false });
    const grid = el('div.tg-egrid'), tabs = el('div.tg-etabs');
    const box = el('div.menu.glass.tg-emoji', q, tabs, grid);
    const btn = e => el('button', { title: '', onclick: () => { useEmoji(e); pick(e); box.remove(); } }, e);
    const draw = () => {
      const s = q.value.trim().toLowerCase();
      if (s) { const hits = []; for (const c of cats) for (const [e, n] of c.items) if (n.includes(s)) hits.push(e); grid.replaceChildren(...(hits.length ? hits.slice(0, 200).map(btn) : [el('small.muted', { text: 'No emoji found' })])); return; }
      grid.replaceChildren(el('small.tg-ecat', { text: 'Recent' }), ...recent().map(btn), ...cats.flatMap(c => [el('small.tg-ecat', { text: c.name, dataset: { cat: c.name } }), ...c.items.map(([e]) => btn(e))]));
    };
    tabs.replaceChildren(...cats.map(c => el('button', { title: c.name, onclick: () => { q.value = ''; draw(); grid.querySelector(`[data-cat="${c.name}"]`)?.scrollIntoView({ block: 'start' }); } }, c.items[0]?.[0] || '•')));
    q.addEventListener('input', draw);
    draw();
    const r = anchor.getBoundingClientRect();
    placeMenu(box, r.right - 340, r.top - 420 < 8 ? r.bottom + 6 : r.top - 420);
    setTimeout(() => q.focus(), 30);
  }

  // ---------- meme stickers ----------
  const MEME_TABS = [['trending', '🔥 Trending'], ['speed', '⚡ Speed'], ['kai', '👑 Kai Cenat'], ['duke', '🏀 Duke'], ['brainrot', '🧠 Brainrot'], ['reactions', '😂 Reactions'], ['classics', '🗿 Classics']];
  const memeCache = {};
  async function stickerPicker(anchor) {
    document.querySelector('.tg-stick')?.remove();
    const wantMine = ls.get('koru-tg-memetab', 'trending') === 'mine';
    let tab = ls.get('koru-tg-memetab', 'trending'); if (!MEME_TABS.some(t => t[0] === tab)) tab = 'trending';
    const q = el('input.txt', { type: 'text', placeholder: 'Search GIPHY memes (press Enter)', spellcheck: false });
    const grid = el('div.tg-sgrid');
    const tabs = el('div.tg-stabs', ...MEME_TABS.map(([k, label]) => el('button' + (k === tab ? '.on' : ''), { dataset: { k }, onclick: () => { q.value = ''; tab = k; ls.set('koru-tg-memetab', k); load(); } }, label)));
    const box = el('div.menu.glass.tg-stick', el('div.tg-shead', el('b', { text: 'Stickers' }), q), tabs, grid, el('small.tg-giphy.muted', { text: 'Memes powered by GIPHY' }));
    // stickers made by Koru creators that you bought in the Koin Shop (the server checks you own one when you send it)
    let mine = [];
    const mineTile = x => el('button', { title: x.name, onclick: () => { box.remove(); sendMsg({ kind: 'sticker', data: { item: x.item, url: x.url, name: x.name } }); } }, el('img', { src: x.url, alt: x.name, loading: 'lazy' }), el('span', { text: x.name }));
    api('/v1/koins/stickers').then(j => {
      mine = Array.isArray(j.stickers) ? j.stickers : []; if (!mine.length || !box.isConnected) return;
      tabs.prepend(el('button' + (wantMine ? '.on' : ''), { dataset: { k: 'mine' }, onclick: () => { q.value = ''; tab = 'mine'; ls.set('koru-tg-memetab', 'mine'); load(); } }, '⭐ My stickers'));
      if (wantMine) { tab = 'mine'; load(); }
    }).catch(() => {});
    const r = anchor.getBoundingClientRect();
    placeMenu(box, r.right - 440, r.top - 520 < 8 ? r.bottom + 6 : r.top - 520);
    setTimeout(() => q.focus(), 30);
    let seq = 0, key = '', busy = false;
    const tile = x => el('button', { title: x.name, onclick: () => { box.remove(); sendMsg({ kind: 'sticker', data: { url: x.url, name: x.name, w: x.w, h: x.h } }); } },
      el('img', { src: x.url, alt: x.name, loading: 'lazy' }), el('span', { text: x.name }));
    const fetchPage = async k => {
      const c = memeCache[k] ||= { list: [], done: false };
      const s = k.startsWith('q:') ? k.slice(2) : '';
      const j = await api('/memes?' + new URLSearchParams({ ...(s ? { q: s } : { cat: k }), offset: c.list.length }));
      const have = new Set(c.list.map(x => x.url)), add = j.memes.filter(x => !have.has(x.url));
      c.list.push(...add); if (!add.length || c.list.length >= 500) c.done = true;
      return add;
    };
    async function load() {
      const s = q.value.trim().toLowerCase(), k = s ? 'q:' + s : tab, my = ++seq; key = k;
      tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', !s && b.dataset.k === tab));
      if (!s && tab === 'mine') { grid.replaceChildren(...mine.map(mineTile), el('button.btn.small.tg-moresticks', { onclick: () => { box.remove(); location.hash = '#/store'; } }, 'More stickers in the Koin Shop')); grid.scrollTop = 0; return; }
      if (!memeCache[k]?.list.length) {
        grid.replaceChildren(el('div.spinner'));
        try { await fetchPage(k); } catch (e) { if (my === seq) grid.replaceChildren(el('small.muted', { text: e.message })); return; }
      }
      if (my !== seq) return;
      const list = memeCache[k].list;
      grid.replaceChildren(...(list.length ? list.map(tile) : [el('small.muted', { text: 'No memes found' })]));
      grid.scrollTop = 0;
    }
    // scroll down for more (up to 500 per tab)
    grid.addEventListener('scroll', async () => {
      if (busy || grid.scrollTop + grid.clientHeight < grid.scrollHeight - 300) return;
      const k = key, c = memeCache[k]; if (!c || c.done) return;
      busy = true;
      try { const add = await fetchPage(k); if (k === key) grid.append(...add.map(tile)); } catch {}
      busy = false;
    });
    let t; q.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(t); load(); } });
    q.addEventListener('input', () => { clearTimeout(t); if (!q.value.trim()) load(); else if (q.value.trim().length >= 3) t = setTimeout(load, 900); });
    load();
  }

  // ---------- sending ----------
  // `to`: the chat it was meant for, when sending took a while (an upload) and you may have opened another one since
  function sendMsg(o, to) {
    const n = nonce();
    if (to && to !== cfg().crew) { api(`/crews/${to}/messages`, { method: 'POST', body: { ...o, fwd: null, nonce: n } }).catch(e => K.toast(e.message, 'error')); return; }
    const msg = { t: 'send', ...o, nonce: n, reply: T.replyTo?.id || undefined };
    // shown at once, greyed until the server confirms it (usually a few hundred ms)
    T.msgs.push({ nonce: n, at: Date.now(), user: meId(), name: me()?.name, kind: o.kind || 'text', text: o.text || '', data: o.data || null, reply: T.replyTo ? { id: T.replyTo.id, user: T.replyTo.user, name: T.replyTo.name, kind: T.replyTo.kind, text: T.replyTo.text } : null });
    T.replyTo = null; paintCompose();
    if (T.view) T.view.scrolled = false;
    paintList();
    sendOrQueue(msg);
  }
  async function shrink(file) {
    // big photos are shrunk before sending (GIFs and small pictures go as they are, so animations keep working)
    if (file.type === 'image/gif' || file.type === 'image/webp' || file.size < 900 * 1024) return { blob: file, ...(await dims(file)) };   // GIF and WebP can move: sent as they are
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
    const blob = await new Promise(r => c.toBlob(r, 'image/webp', 0.88));
    return { blob: blob || file, w: c.width, h: c.height };
  }
  const dims = f => new Promise(r => { const u = URL.createObjectURL(f), i = new Image(); i.onload = () => { r({ w: i.naturalWidth, h: i.naturalHeight }); URL.revokeObjectURL(u); }; i.onerror = () => { r({}); URL.revokeObjectURL(u); }; i.src = u; });
  async function upload(blob, type) {
    if (blob.size > 14 * 1024 * 1024) throw new Error('That file is too big (14 MB at most).');
    return api('/media', { method: 'POST', raw: blob, type: type || blob.type });
  }
  T.upload = upload;
  // the reader's page right-click menu: "Send to <crew>" posts that page into your crew's chat
  (K.pageMenuItems ||= []).push(info => dms() ? (T.friends.length ? [['send', 'Send to a friend', async () => {
    const pick = T.friends.filter(f => f.conv).length === 1 ? T.friends.filter(f => f.conv) : await K.friends.pick('Send this page to', { many: true, go: 'Send' });
    if (pick?.length) sendPage(info, pick.map(f => [f.conv, f.name]));
  }]] : []) : (inCrew() && T.crew) ? [['send', 'Send to ' + T.crew.name, () => sendPage(info, [[cfg().crew, T.crew.name]])]] : []);
  async function sendPage(info, to) {
    const names = to.map(x => x[1]).join(', ');
    K.toast('Sending the page to ' + names + '…');
    try {
      let blob = await info.file();
      if (!/^image\/(png|jpeg|gif|webp)$/.test(blob.type)) blob = new Blob([blob], { type: 'image/jpeg' });
      const s = await shrink(new File([blob], 'page.' + (blob.type.split('/')[1] || 'jpg'), { type: blob.type }));
      const u = await upload(s.blob, s.blob.type || blob.type);
      for (const [id] of to) sendMsg({ kind: 'image', data: { url: u.url, w: s.w, h: s.h, name: `${info.title} · ${String(info.chapterName || '').replace(/ — .*/, '')} · page ${info.page + 1}`.slice(0, 80) } }, id);
      K.toast('Sent to ' + names, 'ok');
    } catch (e) { K.toast(e.message || "Couldn't send that page", 'error'); }
  }
  async function sendPictures(files) {
    const to = cfg().crew; if (T.crew?.closed) return;
    for (const f of files) {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) { K.toast('Only pictures and GIFs can be sent.', 'error'); continue; }
      const tag = el('div.tg-uploading', icon('image'), 'Sending ' + (f.name || 'picture') + '…');
      T.view?.compose?.before(tag);
      try { const s = await shrink(f); const u = await upload(s.blob, s.blob.type || f.type); sendMsg({ kind: 'image', data: { url: u.url, w: s.w, h: s.h, name: String(f.name || '').slice(0, 80) } }, to); }
      catch (e) { K.toast(e.message, 'error'); }
      finally { tag.remove(); }
    }
  }
  // voice messages: tap the mic, talk, tap send (or cancel). Up to 5 minutes.
  let rec = null;
  async function startVoice() {
    if (rec) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { K.toast('Voice messages need a microphone.', 'error'); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { K.toast('Koru couldn\'t use your microphone. Check Windows Settings → Privacy → Microphone.', 'error'); return; }
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
    const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48000 } : {});
    const chunks = [], levels = [];
    const ac = new (window.AudioContext || window.webkitAudioContext)(), an = ac.createAnalyser(); an.fftSize = 256;
    ac.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const t0 = Date.now(), to = cfg().crew;
    rec = { mr, stream, ac, cancel: false };
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    const timeEl = el('b', { text: '0:00' }), meter = el('i.tg-rmeter');
    const bar = el('div.tg-rec', el('i.tg-rdot'), timeEl, meter,
      el('button.btn.small', { onclick: () => stopVoice(true) }, icon('x'), 'Cancel'),
      el('button.btn.small.primary', { onclick: () => stopVoice(false) }, icon('send'), 'Send'));
    T.view?.compose?.before(bar);
    const tick = setInterval(() => {
      an.getByteTimeDomainData(buf); let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      const lvl = Math.min(100, peak / 128 * 180); levels.push(lvl); meter.style.transform = `scaleX(${lvl / 100})`;
      const s = (Date.now() - t0) / 1000; timeEl.textContent = fmtDur(s);
      if (s >= 300) stopVoice(false);
    }, 100);
    mr.onstop = async () => {
      clearInterval(tick); bar.remove(); stream.getTracks().forEach(t => t.stop()); ac.close().catch(() => {});
      const cancel = rec.cancel; rec = null; paintCompose();
      if (cancel) return;
      const dur = (Date.now() - t0) / 1000;
      if (dur < 0.6) { K.toast('Hold on a little longer to record'); return; }
      const blob = new Blob(chunks, { type: (mr.mimeType || 'audio/webm').split(';')[0] });
      // 48 bars for the wave
      const wave = []; const step = Math.max(1, levels.length / 48); for (let i = 0; i < levels.length && wave.length < 48; i += step) wave.push(Math.round(Math.max(...levels.slice(Math.floor(i), Math.floor(i + step)))));
      const tag = el('div.tg-uploading', icon('mic'), 'Sending voice message…'); T.view?.compose?.before(tag);
      try { const u = await upload(blob, blob.type); sendMsg({ kind: 'voice', data: { url: u.url, dur: Math.round(dur * 10) / 10, wave } }, to); }
      catch (e) { K.toast(e.message, 'error'); }
      finally { tag.remove(); }
    };
    mr.start(250);
    paintCompose();
  }
  function stopVoice(cancel) { if (!rec) return; rec.cancel = cancel; try { rec.mr.stop(); } catch {} }

  // ---------- the chat screen ----------
  function paintHead() {
    const v = T.view; if (!v?.head?.isConnected) return;
    const owner = T.crew?.owner === meId();
    const order = { online: 0, idle: 1, dnd: 2, offline: 3 };
    const list = [...T.members].sort((a, b) => (order[a.presence] ?? 3) - (order[b.presence] ?? 3));
    v.head.replaceChildren(el('small.tg-mhead', { text: 'Members — ' + T.members.length }), ...list.map(m => {
      const reading = T.rt[String(m.id)]?.pos;
      return el('div.tg-mem' + (m.online ? '.on' : ''), { onclick: e => showProfile(m.id, e.currentTarget) },
        face(m, '', true),
        el('div.tg-mtext', el('b', { text: m.name + (m.id === meId() ? ' (you)' : '') }),
          el('small', { text: reading ? '📖 ' + reading.title : m.custom || (m.online ? PRESENCE[m.presence] : m.last ? 'Last seen ' + K.ago(m.last) : 'Not here yet') })),
        owner && m.id !== meId() ? el('button.tg-x', { title: 'Remove ' + m.name, onclick: async e => {
          e.stopPropagation();
          if (!confirm('Remove ' + m.name + ' from ' + T.crew.name + '?')) return;
          try { await api(`/crews/${T.crew.id}/members/${m.id}`, { method: 'DELETE' }); K.toast(m.name + ' removed'); } catch (er) { K.toast(er.message, 'error'); }
        } }, icon('x')) : null);
    }));
    if (isDm()) {
      const f = T.members.find(m => m.id !== meId());
      v.who?.replaceChildren(...(f ? [face(f, '', true)] : []));
      if (v.sub) v.sub.textContent = T.crew.closed ? 'Not friends any more' : !f ? '' : T.rt[String(f.id)]?.pos ? '📖 Reading ' + T.rt[String(f.id)].pos.title : T.doing.get(f.id) ? '📖 Reading ' + T.doing.get(f.id).title : f.custom || (f.online ? PRESENCE[f.presence] : f.last ? 'Last seen ' + K.ago(f.last) : 'Offline');
    }
    v.status.textContent = T.state === 'on' ? '' : T.state === 'connecting' ? 'Connecting…' : 'Offline, reconnecting…';
  }
  function paintReading() {
    const v = T.view; if (!v?.reading?.isConnected) return;
    const list = Object.entries(T.rt).filter(([k, r]) => k !== String(meId()) && r.pos);
    const f = isDm() && !T.crew?.closed ? friendOf(cfg().crew) : null, d = f && !T.rt[String(f.id)] ? T.doing.get(f.id) : null;
    v.reading.replaceChildren(...list.map(([k, r]) => el('div.tg-now', el('div.tg-who2', { text: '📖 ' + r.name + ' is reading now' }), card(r.pos, 'Open'),
      el('button.btn.small.primary', { onclick: () => follow(k) }, icon('users'), 'Read with them'))),
      ...(d ? [el('div.tg-now', el('div.tg-who2', { text: '📖 ' + f.name + ' is reading' }), card(d, 'Open'), T.askBtn(f))] : []));
  }
  function paintTyping() {
    const v = T.view; if (!v?.typing?.isConnected) return;
    const who = Object.entries(T.typing).filter(([k, at]) => Date.now() - at < 4000 && k !== String(meId())).map(([k]) => nameOf(k));
    v.typing.replaceChildren(...(who.length ? [el('i.tg-dots', el('i'), el('i'), el('i')), el('span', { text: who.join(', ') + (who.length > 1 ? ' are' : ' is') + ' typing…' })] : []));
  }
  function paintCompose() {
    const v = T.view; if (!v?.bar?.isConnected) return;
    const r = T.replyTo, e = T.editing;
    v.bar.replaceChildren(...(r ? [el('span', 'Replying to ', el('b', { text: nameOf(r.user) })), el('button.tg-x', { title: 'Cancel reply', onclick: () => { T.replyTo = null; paintCompose(); } }, icon('x'))]
      : e ? [el('span', { text: 'Editing message · Enter to save, Esc to cancel' }), el('button.tg-x', { title: 'Cancel edit', onclick: cancelEdit }, icon('x'))] : []));
    v.bar.classList.toggle('show', !!(r || e));
    v.compose.classList.toggle('rec', !!rec);
    T.typedNow?.();
  }
  function cancelEdit() { T.editing = null; if (T.view?.input) { T.view.input.value = ''; T.view.input.style.height = ''; } paintCompose(); }
  function paint() { paintHead(); if (T.view?.list?.isConnected && !T.msgs.length) paintList(); }
  function paintAll() { paintHead(); paintReading(); paintList(); paintTyping(); paintCompose(); }
  function route() { if ((location.hash.slice(1) || '').startsWith('/chat')) window.dispatchEvent(new HashChangeEvent('hashchange')); }

  // side panel: pinned messages, search results, bookmarks
  function showPanel(title, msgs, empty) {
    const v = T.view; if (!v?.side?.isConnected) return;
    const list = el('div.tg-plist', ...(msgs.length ? msgs.map(m => el('div.tg-pitem', { onclick: () => { jumpTo(m.id); } },
      el('div.tg-who', el('b', { text: nameOf(m.user) || m.name }), el('time', { text: dayOf(m.at) + ' ' + timeOf(m.at) })),
      el('p', { text: m.deleted ? 'Message deleted' : m.kind === 'text' ? m.text : preview(m) }))) : [el('small.muted', { text: empty })]));
    v.side.replaceChildren(el('div.tg-phead', el('b', { text: title }), el('button.tg-x', { title: 'Close', onclick: () => { v.side.replaceChildren(); v.side.classList.remove('show'); } }, icon('x'))), list);
    v.side.classList.add('show');
    v.panelList = list;
  }

  // ---------- sign in, name, crew ----------
  function signInBox(root) {
    root.append(el('div.tg-setup.glass',
      T.againNote(),
      el('h3', { text: 'Read together with friends' }),
      el('p.muted', { text: 'A little Discord inside Koru: your friends\' Koru follows your page as you scroll, plus a chat with replies, reactions, memes, pictures and voice messages, and profiles.' }),
      el('p.muted', { text: 'Everyone signs in with an account (free), so nobody can pretend to be someone else.' }),
      // the same two buttons as Settings → Your Koru account (account.js)
      K.account.options(async (p, by) => {
        setCfg({ token: p.token, user: p.user, crew: null, by, suggest: p.suggest || null });
        K.toast('Signed in', 'ok');
        K.sync?.start(); K.sync?.now(true).catch(() => {});   // asks once whether to save your library to your account (sync.js)
        await refresh().catch(() => {});
        setCfg({ named: false });
        route();
      }, () => route()),
      el('details', { style: { marginTop: '14px' } }, el('summary.muted', { text: 'Server' }), el('div.ctl', el('input.txt', { type: 'text', value: server(), spellcheck: false, onchange: e => setCfg({ server: e.target.value.trim() || undefined }) })))));
  }
  function nameBox(root, after) {
    const input = el('input.txt', { type: 'text', value: cfg().suggest || me()?.name || '', maxLength: 32, placeholder: 'Your name' });
    const save = el('button.btn.primary', { onclick: async () => {
      const n = input.value.trim(); if (!n) { input.focus(); return; }
      save.disabled = true;
      try { const j = await api('/me/name', { method: 'POST', body: { name: n } }); setCfg({ user: j.user, named: true, suggest: null }); T.crews = j.crews; K.toast('Hi, ' + n, 'ok'); await refresh().catch(() => {}); after(); }
      catch (e) { K.toast(e.message, 'error'); save.disabled = false; }
    } }, icon('check'), 'Save');
    input.addEventListener('keydown', e => { if (e.key === 'Enter') save.click(); });
    root.append(el('div.tg-setup.glass', el('h3', { text: 'What should your friends call you?' }),
      el('p.muted', { text: 'Signed in' + (cfg().team ? ' with your Team ID' : cfg().by === 'google' ? ' with Google' : ' with GitHub as ' + me()?.login) + '. Pick the name your friends see; you can change it any time, along with your picture, banner and the rest of your profile.' }),
      el('div.lookbar', input, save)));
    setTimeout(() => input.focus(), 50);
  }
  function crewBox(root) {
    const name = el('input.txt', { type: 'text', placeholder: 'Crew name, e.g. Night readers', maxLength: 40 });
    const make = el('button.btn.primary', { onclick: async () => {
      make.disabled = true;
      try { const c = await api('/crews', { method: 'POST', body: { name: name.value.trim() || 'Crew' } }); disconnect(); setCfg({ crew: c.id }); T.msgs = []; ls.set(CACHE, []); ls.set(SEEN, 0); await refresh(); K.toast('Crew made. Now add your friends by their GitHub username.', 'ok'); route(); }
      catch (e) { K.toast(e.message, 'error'); make.disabled = false; }
    } }, icon('plus'), 'Make a crew');
    root.append(el('div.tg-setup.glass',
      el('h3', { text: 'Make a crew, or get added to one' }),
      el('div.lookbar', name, make),
      el('div.tg-or', { text: cfg().by === 'google' || cfg().team ? 'or ask a friend to add you. Your Koru name to give them is:' : 'or ask a friend to add you. Your GitHub username is:' }),
      el('div.row', { style: { alignItems: 'center' } }, el('code.tg-login', { text: me()?.login || '' }),
        el('button.btn.small', { onclick: () => copy(me()?.login || '') }, icon('copy'), 'Copy'),
        el('button.btn.small', { onclick: async () => { try { await refresh(); route(); if (!T.crew) K.toast('Not added to a crew yet.'); } catch (e) { K.toast(e.message, 'error'); } } }, icon('refresh'), 'Check again'))));
  }

  K.views.chat = async function (root, r, alive) {
    T.view = null;
    if (signedIn() && !T.crews) { root.append(el('div.spinner', { style: { margin: '20vh auto' } })); try { await refresh(); } catch (e) { root.replaceChildren(K.errorBox(e)); return; } if (!alive()) return; root.replaceChildren(); }
    else if (signedIn() && Date.now() - lastRefresh > 5000) { lastRefresh = Date.now(); refresh().then(j => { if (j && alive() && !dms() && (j.crews.length !== (T.crewsShown ?? j.crews.length))) route(); }).catch(() => {}); }
    T.crewsShown = T.crews?.length;
    if (!signedIn()) { checkMove(); root.append(el('div.head', el('div', el('h1', { text: 'Read together' }), el('div.sub', { text: 'Koru Together' })))); signInBox(root); return; }
    if (cfg().named === false) { nameBox(root, route); return; }
    if (dms()) {
      const want = r.parts?.[0], wide = innerWidth > 760;
      if (want && (T.crews || []).some(c => c.id === want)) open(want);
      else if (want) { await refresh().catch(() => {}); if (!alive()) return; if ((T.crews || []).some(c => c.id === want)) open(want); else { K.go('/chat', true); return; } }
      const show = want || (wide && cfg().crew && T.crew) ? T.crew : null;
      const pane = el('section.tg-pane');
      const top = el('div.tg-fhead', phone() ? el('button.btn.icon', { title: 'Library', onclick: () => K.go('/library') }, icon('back')) : null, el('h1', { text: 'Chat' }), el('div.sp'), el('button.tg-me', { title: 'Your profile and status', onclick: e => youMenu(e) }, face({ ...me(), presence: T.profile?.status === 'invisible' ? 'offline' : T.profile?.status || 'online' }, '', true)));
      const side = el('aside.tg-friends', top); K.friends.list(side);
      root.append(el('div.tg-dm' + (show ? '.open' : ''), side, pane));
      if (!show) { pane.append(el('div.tg-empty', el('div.tg-wave-hi', { text: '💬' }), el('b', { text: T.friends.length ? 'Pick a friend to chat with' : 'Find your friends' }), el('span', { text: T.friends.length ? 'Your chats are on the left.' : 'Search their username and send a friend request. Once they accept, you can chat.' }))); return; }
      root = pane;
    }
    else if (!inCrew() || !T.crew || T.makeNew) { T.makeNew = false; root.append(el('div.head', el('div', el('h1', { text: 'Read together' })), el('div.sp'), el('button.btn.icon', { title: 'You', onclick: e => youMenu(e) }, icon('settings')))); crewBox(root); return; }

    const showPins = () => send({ t: 'pins' }) || K.toast('Not connected', 'error');
    const showMarks = () => showPanel('Bookmarks', bookmarks().filter(x => x.crew === cfg().crew), 'No bookmarks yet. Bookmark a message from its menu.');
    const mi = (ic, label, fn, done) => el('button.tg-mi', { onclick: () => { done(); fn(); } }, icon(ic), el('span', { text: label }));
    // on a phone the header's other buttons are in here
    const chatMenu = (anchor, p) => {
      const extra = !phone() ? [] : [['pin', 'Pinned Messages', showPins], ['bookmark', 'Bookmarks', showMarks], ['search', 'Search', () => { box.classList.add('searching'); box.querySelector('.tg-search input').focus(); }]];
      if (p) { K.friends.menu(p, anchor, extra); return; }
      const r = anchor.getBoundingClientRect(), m = el('div.menu.glass.tg-ctx', ...extra.map(x => mi(...x, () => m.remove())), owner && !dm ? mi('plus', 'Add Person', () => addPerson(top), () => m.remove()) : null);
      placeMenu(m, r.right - 220, r.bottom + 6);
    };
    const owner = T.crew.owner === meId(), dm = isDm(), shut = dm && !!T.crew.closed;
    const status = el('small.tg-status'), who = el('span'), sub = el('small.muted');
    const other = () => T.members.find(m => m.id !== meId()) || (T.crew.members || []).find(m => m.id !== meId());
    const top = el('div.tg-top',
      dms() ? el('button.btn.icon.tg-back', { title: 'All chats', onclick: () => K.go('/chat', true) }, icon('back')) : phone() ? el('button.btn.icon.tg-back', { title: 'Library', onclick: () => K.go('/library') }, icon('back')) : null,
      dm ? el('button.tg-title', { title: 'Profile', onclick: e => { const o = other(); if (o) showProfile(o.id, e.currentTarget); } }, who, el('span.tg-dmname', el('b', { text: T.crew.name }), sub), status) : el('button.tg-title', { title: 'Crew settings: rename, leave, delete', onclick: e => crewMenu(e) }, el('b', { text: '# ' + T.crew.name }), icon('chevdown'), status),
      el('div.sp'),
      !dms() && T.crews?.length > 1 ? el('select.tg-pick', { title: 'Switch crew', onchange: e => { setCfg({ crew: e.target.value }); disconnect(); T.msgs = []; ls.set(CACHE, []); ls.set(SEEN, 0); refresh().then(route); } },
        ...T.crews.map(c => el('option', { value: c.id, selected: c.id === cfg().crew, text: c.name }))) : null,
      phone() ? null : el('button.btn.icon', { title: 'Pinned messages', onclick: showPins }, icon('pin')),
      phone() ? null : el('button.btn.icon', { title: 'Bookmarks', onclick: showMarks }, icon('bookmark')),
      el('div.tg-search', icon('search'), el('input', { type: 'text', placeholder: 'Search', onkeydown: e => { if (e.key === 'Enter' && e.target.value.trim().length >= 2) { send({ t: 'search', q: e.target.value.trim() }); box.classList.remove('searching'); if (phone()) e.target.blur(); } else if (e.key === 'Escape') box.classList.remove('searching'); } })),
      owner && !phone() ? el('button.btn.small', { onclick: () => addPerson(top) }, icon('plus'), 'Add person') : null,
      dm || phone() ? el('button.btn.icon', { title: 'More', onclick: e => chatMenu(e.currentTarget, dm ? other() : null) }, icon('dots')) : null,
      dms() ? null : el('button.tg-me', { title: 'Your profile and status', onclick: e => youMenu(e) }, face({ ...me(), presence: T.profile?.status === 'invisible' ? 'offline' : T.profile?.status || 'online' }, '', true)));
    const head = el('div.tg-members'), reading = el('div.tg-reading'), list = el('div.tg-list'), typing = el('div.tg-typing'), side = el('div.tg-side.glass');
    const present = el('button.btn.small.primary.tg-present', { onclick: jumpPresent }, 'Jump to present');
    const input = el('textarea.tg-in', { rows: 1, placeholder: dm ? 'Message ' + T.crew.name : 'Message #' + T.crew.name, maxLength: 4000 });
    let typT = 0;
    const doSend = () => {
      const text = input.value.trim();
      if (T.editing) { if (text && text !== T.editing.text) sendOrQueue({ t: 'edit', id: T.editing.id, text }); cancelEdit(); return; }
      if (!text) return;
      input.value = ''; input.style.height = ''; typed();
      sendMsg({ kind: 'text', text });
      input.focus();
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); doSend(); }
      else if (e.key === 'Escape') { if (T.editing) cancelEdit(); else if (T.replyTo) { T.replyTo = null; paintCompose(); } }
      else if (e.key === 'ArrowUp' && !input.value) { const m = [...T.msgs].reverse().find(x => x.user === meId() && x.kind === 'text' && x.id && !x.deleted); if (m) { e.preventDefault(); startEdit(m); } }
    });
    input.addEventListener('input', () => {
      input.style.height = ''; input.style.height = Math.min(160, input.scrollHeight) + 'px';
      if (Date.now() - typT > 2500 && input.value.trim()) { typT = Date.now(); send({ t: 'typing' }); }
    });
    input.addEventListener('paste', e => { const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/')); if (files.length) { e.preventDefault(); sendPictures(files); } });
    const fileIn = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', multiple: true, style: { display: 'none' }, onchange: () => { sendPictures([...fileIn.files]); fileIn.value = ''; } });
    const shareLast = () => {
      const h = Object.values(K.data.history || {}).filter(x => x?.provider && K.providers[x.provider]).sort((a, b) => b.at - a.at)[0];
      if (!h) { K.toast('Read something first, then share it here.'); return; }
      sendMsg({ kind: 'share', text: '', data: { provider: h.provider, slug: h.slug, title: h.title, cover: h.cover || null, chapterSlug: h.chapterSlug, chapterName: h.chapterName || '' } });
    };
    const bar = el('div.tg-cbar');
    const attach = e => { const r = e.currentTarget.getBoundingClientRect(), m = el('div.menu.glass.tg-ctx', mi('image', 'Picture or GIF', () => fileIn.click(), () => m.remove()), mi('sticker', 'Meme sticker', () => stickerPicker({ getBoundingClientRect: () => r }), () => m.remove()), mi('book', 'Share what you\'re reading', shareLast, () => m.remove())); placeMenu(m, r.left, r.top - 170); };
    const compose = el('div.tg-compose.glass',
      phone() ? el('button.btn.icon', { title: 'Add', onclick: attach }, icon('plus')) : el('button.btn.icon', { title: 'Send pictures or GIFs', onclick: () => fileIn.click() }, icon('image')), fileIn,
      phone() ? null : el('button.btn.icon', { title: 'Share what you\'re reading', onclick: shareLast }, icon('book')),
      input,
      el('button.btn.icon', { title: 'Emoji', onclick: e => emojiPicker(e.currentTarget, em => { const s = input.selectionStart ?? input.value.length; input.value = input.value.slice(0, s) + em + input.value.slice(input.selectionEnd ?? s); input.focus(); input.selectionStart = input.selectionEnd = s + em.length; typed(); }) }, icon('smile')),
      phone() ? null : el('button.btn.icon', { title: 'Meme stickers', onclick: e => stickerPicker(e.currentTarget) }, icon('sticker')),
      el('button.btn.icon.tg-mic', { title: 'Record a voice message', onclick: startVoice }, icon('mic')),
      el('button.btn.primary.icon.tg-send', { title: 'Send', onclick: doSend }, icon('send')));
    const typed = () => compose.classList.toggle('typed', !!input.value.trim() || !!T.editing);
    input.addEventListener('input', typed); T.typedNow = typed;
    if (shut) compose.style.display = 'none';
    const main = el('div.tg-main', reading, el('div.tg-listwrap', list, present), typing, bar, compose, shut ? el('div.tg-shut', el('span', { text: 'You and ' + T.crew.name + ' aren\'t friends any more, so you can only read this chat.' })) : null);
    if (dm) head.style.display = 'none';
    const box = el('div.tg-chat' + (dm ? '.dm' : ''), top, el('div.tg-cols', main, head, side));
    // drag pictures onto the chat to send them
    box.addEventListener('dragover', e => { if ([...(e.dataTransfer?.items || [])].some(i => i.type.startsWith('image/'))) { e.preventDefault(); box.classList.add('drop'); } });
    box.addEventListener('dragleave', e => { if (e.target === box) box.classList.remove('drop'); });
    box.addEventListener('drop', e => { box.classList.remove('drop'); const files = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('image/')); if (files.length) { e.preventDefault(); sendPictures(files); } });
    root.append(box);
    T.view = { head, reading, list, typing, input, bar, compose, side, status, present, who, sub, scrolled: false };
    T.members = T.members.length ? T.members : (T.crew.members || []);
    list.addEventListener('scroll', () => { if (list.scrollTop < 60 && T.hasOlder && T.msgs[0]?.id && !list._asked) { list._asked = true; send({ t: 'older', before: T.msgs[0].id }); setTimeout(() => { list._asked = false; }, 1200); } }, { passive: true });
    // the keyboard opening doesn't hide the newest message
    let wasH = 0; new ResizeObserver(() => { const h = list.clientHeight; if (wasH && h < wasH && list.scrollHeight - list.scrollTop - wasH < 160) list.scrollTop = list.scrollHeight; wasH = h; }).observe(list);
    if (T.state === 'off') connect();
    paintAll(); K.friends?.paint();
    if (!phone() && (!dms() || innerWidth > 760)) setTimeout(() => input.focus(), 50);   // (on a phone the keyboard would cover the chat)
  };
  function addPerson(top) {
    const v = T.view; const old = document.querySelector('.tg-add'); if (old) { old.remove(); return; }
    const login = el('input.txt', { type: 'text', placeholder: 'Their GitHub username or Koru name', spellcheck: false, autocomplete: 'off' });
    const add = el('button.btn.primary', { onclick: async () => {
      const l = login.value.trim(); if (!l) { login.focus(); return; }
      add.disabled = true;
      try { const c = await api(`/crews/${T.crew.id}/members`, { method: 'POST', body: { login: l } }); T.crew = c; K.toast('Added. They\'ll see the crew once they sign in to Koru with GitHub.', 'ok'); login.value = ''; }
      catch (er) { K.toast(er.message, 'error'); }
      add.disabled = false;
    } }, icon('plus'), 'Add');
    login.addEventListener('keydown', ev => { if (ev.key === 'Enter') add.click(); });
    top.after(el('div.tg-add.glass', el('span.muted', { text: 'Add a friend by their GitHub username. They sign in to Koru with that GitHub account and the crew shows up.' }), el('div.lookbar', login, add)));
    setTimeout(() => login.focus(), 30); void v;
  }

  // ---------- crew: rename, leave, delete (click the crew name, or your picture) ----------
  function crewItems(ev, item) {
    const owner = T.crew && T.crew.owner === meId();
    return [
      T.crew && owner ? item('pencil', 'Rename Crew', () => {
        const box = el('div.menu.glass.tg-ctx', el('small.muted', { text: 'Crew name' }));
        const inp = el('input.txt', { type: 'text', value: T.crew.name, maxLength: 40 });
        const save = async () => { const n = inp.value.trim(); if (!n) return; box.remove(); try { const c = await api(`/crews/${T.crew.id}`, { method: 'POST', body: { name: n } }); T.crew.name = c.name; K.toast('Renamed to ' + c.name, 'ok'); await refresh(); route(); } catch (e) { K.toast(e.message, 'error'); } };
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') box.remove(); });
        box.append(el('div.tg-rename', inp, el('button.btn.small.primary', { onclick: save }, 'Save')));
        const r = ev.currentTarget?.getBoundingClientRect?.() || { right: innerWidth - 20, bottom: 80 };
        placeMenu(box, r.right - 260, r.bottom + 6); setTimeout(() => { inp.focus(); inp.select(); }, 30);
      }) : null,
      T.crew ? item('x', 'Leave Crew', async () => {
        const others = T.members.filter(x => x.id !== meId());
        const msg = !owner ? 'Leave ' + T.crew.name + '? Someone in it can add you again.'
          : others.length ? 'Leave ' + T.crew.name + '? ' + others[0].name + ' becomes its owner, and the chat stays with them.'
          : 'Leave ' + T.crew.name + "? You're the only one in it, so the crew and its chat will be deleted.";
        if (!confirm(msg)) return;
        T.leaving = true;
        try { await api(`/crews/${T.crew.id}/members/${meId()}`, { method: 'DELETE' }); } catch (e) { T.leaving = false; K.toast(e.message, 'error'); return; }
        K.toast('You left ' + T.crew.name);
        disconnect(); T.leaving = false; setCfg({ crew: null }); T.crew = null; T.crews = null; T.msgs = []; ls.set(CACHE, []); refresh().finally(route);
      }) : null,
      T.crew && owner ? item('trash', 'Delete Crew', async () => {
        if (!confirm('Delete ' + T.crew.name + " for everyone? The chat is deleted too. This can't be undone.")) return;
        T.leaving = true;
        try { await api(`/crews/${T.crew.id}`, { method: 'DELETE' }); } catch (e) { T.leaving = false; K.toast(e.message, 'error'); return; }
        K.toast(T.crew.name + ' deleted');
        disconnect(); T.leaving = false; setCfg({ crew: null }); T.crew = null; T.crews = null; T.msgs = []; ls.set(CACHE, []); refresh().finally(route);
      }, '.danger') : null];
  }
  function crewMenu(ev) {
    const item = (ic, label, fn, cls = '') => el('button.tg-mi' + cls, { onclick: () => { m.remove(); fn(); } }, ic ? icon(ic) : null, el('span', { text: label }));
    const owner = T.crew.owner === meId();
    const m = el('div.menu.glass.tg-ctx.tg-you',
      el('div.tg-youhead', el('div', el('b', { text: T.crew.name }), el('small.muted', { text: (T.members?.length || 0) + ' in this crew' + (owner ? ' · you own it' : '') }))),
      el('hr'),
      owner ? item('plus', 'Add Person', () => addPerson(document.querySelector('.tg-top'))) : null,
      ...crewItems(ev, item),
      dms() ? null : item('plus', 'Add New Crew', () => { T.makeNew = true; route(); }));
    const r = ev.currentTarget.getBoundingClientRect();
    placeMenu(m, r.left, r.bottom + 6);
  }

  // ---------- you: status, profile, sign out ----------
  function youMenu(ev) {
    const st = T.profile?.status || 'online';
    const set = async s => { close(); try { const j = await api('/me/profile', { method: 'POST', body: { status: s } }); T.profile = j.profile; route(); } catch (e) { K.toast(e.message, 'error'); } };
    const owner = T.crew && T.crew.owner === meId();
    const item = (ic, label, fn, cls = '') => el('button.tg-mi' + cls, { onclick: () => { close(); fn(); } }, ic ? icon(ic) : null, el('span', { text: label }));
    const m = el('div.menu.glass.tg-ctx.tg-you',
      el('div.tg-youhead', face({ ...me(), presence: st === 'invisible' ? 'offline' : st }, '.big', true), el('div', el('b', { text: me()?.name || '' }), el('small.muted', { text: '@' + (me()?.login || '') }))),
      el('hr'),
      ...['online', 'idle', 'dnd', 'invisible'].map(s => el('button.tg-mi' + (s === st ? '.cur' : ''), { onclick: () => set(s) }, el('i.tg-dot.inline.' + (s === 'invisible' ? 'offline' : s)), el('span', { text: PRESENCE[s] }))),
      el('hr'),
      item('pencil', 'Edit Profile', editProfile),
      item('users', 'View Profile', () => showProfile(meId(), ev.currentTarget || document.body)),
      dms() ? el('button.tg-mi', { role: 'menuitemcheckbox', 'aria-checked': String(shareDoing()), title: 'While you read a chapter, your friends see its name and can ask to read together', onclick: () => { close(); setCfg({ showReading: !shareDoing() }); tellDoing(true); K.toast(shareDoing() ? 'Friends can see what you read' : "Friends don't see what you read now", 'ok'); } }, icon(shareDoing() ? 'check' : 'book'), el('span', { text: "Show friends what I'm reading" + (shareDoing() ? ' ✓' : '') })) : null,
      ...(dms() ? [item('lock', 'Blocked People', () => K.friends.blocked())] : crewItems(ev, item)),
      T.crew && !dms() ? item('plus', 'Add New Crew', () => { T.makeNew = true; route(); }) : null,
      el('hr'),
      item('back', 'Sign Out', async () => { try { await K.sync?.leave(); } catch { return; } try { await api('/auth/signout', { method: 'POST' }); } catch {} signOutLocal(); route(); }, '.danger'));
    const r = ev.currentTarget.getBoundingClientRect();
    placeMenu(m, r.right - 240, r.bottom + 6);
    function close() { m.remove(); }
  }

  // ---------- profile card ----------
  const profCache = new Map();
  async function showProfile(id, anchor) {
    document.querySelector('.tg-prof')?.remove();
    id = Number(id);
    const f0 = dms() ? T.friends.find(x => x.id === id) : null, live0 = f0 ? (T.live.get(f0.conv)?.members || []).find(x => x.id === id) : null;
    const base = member(id) || live0 || { id, name: nameOf(id) };
    const box = el('div.tg-prof.glass', el('div.spinner', { style: { margin: '60px auto' } }));
    const r = anchor?.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: innerWidth / 2 - 170, right: innerWidth / 2 + 170, top: 100, bottom: 100 };
    placeMenu(box, r.right + 10 + 340 > innerWidth ? r.left - 350 : r.right + 10, r.top - 40);
    let p;
    try { p = id === meId() && T.profile ? T.profile : (profCache.get(id) && Date.now() - profCache.get(id).at < 60e3 ? profCache.get(id).p : (await api(`/users/${id}/profile`))); profCache.set(id, { p, at: Date.now() }); }
    catch (e) { box.replaceChildren(el('p.muted', { style: { padding: '20px' }, text: e.message })); return; }
    if (!box.isConnected) return;
    box.replaceChildren(...profileCard({ ...p, presence: base.presence || (id === meId() ? (p.status === 'invisible' ? 'offline' : p.status) : 'offline') }, id));
    placeMenu(box, parseFloat(box.style.left), parseFloat(box.style.top));
  }
  T.showProfile = showProfile;
  function profileCard(p, id, preview) {
    const s = p.stats || {};
    const fconv = dms() ? T.friends.find(f => f.id === id)?.conv : null;
    const hosting = T.rt[String(id)]?.pos || (fconv && T.live.get(fconv)?.reading) || null, alone = id !== meId() && !hosting && fconv ? T.doing.get(id) : null;
    const reading = hosting || alone || (id === meId() && T.hosting ? K.readerPos?.() : null);
    const banner = el('div.tg-banner', { style: { background: p.color || `hsl(${hue(id)} 45% 35%)` } }, p.banner ? el('img', { src: p.banner, alt: '' }) : null);
    const th = Array.isArray(p.theme) ? p.theme : null;
    return [el('div.tg-pwrap' + (th ? '.themed' : ''), { style: th ? { background: `linear-gradient(180deg, ${th[0]}, ${th[1]})`, '--ring': th[0] } : {} },
      banner,
      el('div.tg-pav', face({ ...p, id }, '.huge', !dms() || id === meId() || !!member(id) || T.friends.some(f => f.id === id))),   // (not known for people who aren't friends)
      el('div.tg-pbody',
        el('div.tg-pname', el('b' + (K.koinLook?.name(p) || ''), { text: p.name, style: K.koinLook?.nameVars?.(p) || {} }), K.koinLook?.badge?.(p), id === meId() && !preview ? el('button.btn.small', { onclick: () => { document.querySelector('.tg-prof')?.remove(); editProfile(); } }, icon('pencil'), 'Edit Profile') : null),
        el('div.tg-plogin', el('span', { text: p.login || '' }), p.pronouns ? el('span', { text: ' • ' + p.pronouns }) : null),
        p.custom ? el('div.tg-pcustom', { text: p.custom }) : null,
        K.koinLook?.earned?.(p, 0, true) ? el('div.tg-pearned', K.koinLook.earned(p, 0, true)) : null,   // earned badges, with their names
        id !== meId() && !preview && dms() ? K.friends.actions({ ...p, id }) : null,
        s.badges?.length ? el('div.tg-pbadges', ...s.badges.slice(0, 12).map(b => el('span', { title: b.name, text: b.e })), s.badges.length > 12 ? el('small', { text: '+' + (s.badges.length - 12) }) : null) : null,
        el('div.tg-pstats',
          el('div', el('b', { text: '🔥 ' + (s.streak || 0) }), el('small', { text: 'day streak' })),
          el('div', el('b', { text: String(s.chapters || 0) }), el('small', { text: 'chapters' })),
          el('div', el('b', { text: (s.hours || 0) + 'h' }), el('small', { text: 'reading' }))),
        reading ? el('div.tg-psec', el('small', { text: 'READING NOW' }), card(reading, 'Open'), alone ? T.askBtn(T.friends.find(f => f.id === id)) : id !== meId() && hosting && (T.rt[String(id)] || fconv) ? el('button.btn.small.primary', { onclick: () => { document.querySelector('.tg-prof')?.remove(); if (fconv && !T.rt[String(id)]) joinFriend(fconv, id); else follow(id); } }, icon('users'), 'Read with them') : null)
          : s.reading ? el('div.tg-psec', el('small', { text: 'LAST READ TOGETHER' }), el('span', { text: s.reading.title + ' · ' + s.reading.chapterName })) : null,
        p.bio ? el('div.tg-psec', el('small', { text: 'ABOUT ME' }), el('p', { text: p.bio })) : null,
        s.top?.length ? el('div.tg-psec', el('small', { text: 'TOP SERIES' }), el('div.tg-ptop', ...s.top.map(t => el('button', { title: t.title, onclick: () => { if (K.providers[t.provider]) { document.querySelector('.tg-prof')?.remove(); K.go(`/series/${t.provider}/${encodeURIComponent(t.slug)}`); } } },
          t.cover ? el('img', { src: t.cover, alt: '', loading: 'lazy' }) : el('div.tg-nocv', icon('book')), el('span', { text: t.title }))))) : null,
        p.joined ? el('div.tg-psec', el('small', { text: 'KORU MEMBER SINCE' }), el('span', { text: new Date(p.joined).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) })) : null))];
  }

  // ---------- profile editor ----------
  async function editProfile() {
    document.querySelector('.tg-editp')?.remove();
    try { const j = await api('/me'); T.profile = j.profile; setCfg({ user: j.user }); } catch {}   // the latest, also from your other device
    const p = { ...me(), ...(T.profile || {}) };
    const draft = { name: p.name || '', pronouns: p.pronouns || '', bio: p.bio || '', custom: p.custom || '', status: p.status || 'online', color: p.color || '#5865f2', avatar: p.avatar || null, banner: p.banner || null, theme: Array.isArray(p.theme) ? p.theme : null };
    const preview = el('div.tg-prof.tg-preview.glass');
    const paint = () => preview.replaceChildren(...profileCard({ ...p, ...draft, presence: draft.status === 'invisible' ? 'offline' : draft.status }, meId(), true));
    const field = (label, node) => el('div.tg-field', el('small', { text: label }), node);
    const txt = (k, max, ph) => { const i = el('input.txt', { type: 'text', value: draft[k], maxLength: max, placeholder: ph || '', oninput: () => { draft[k] = i.value; paint(); } }); return i; };
    const bio = el('textarea.txt', { rows: 4, maxLength: 300, placeholder: 'Say something about yourself', oninput: () => { draft.bio = bio.value; paint(); } }); bio.value = draft.bio;
    const pickFile = (k, w) => {
      const fi = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', style: { display: 'none' }, onchange: async () => {
        const f = fi.files[0]; fi.value = ''; if (!f) return;
        btn.disabled = true; btn.textContent = 'Uploading…';
        try {
          let blob = f;
          // still pictures are resized; GIFs and WebPs stay as they are so animated ones keep moving
          if (f.type !== 'image/gif' && f.type !== 'image/webp') { const bmp = await createImageBitmap(f); const kk = Math.min(1, w / bmp.width); const c = document.createElement('canvas'); c.width = Math.round(bmp.width * kk); c.height = Math.round(bmp.height * kk); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); blob = await new Promise(r => c.toBlob(r, 'image/webp', 0.9)) || f; }
          const u = await upload(blob, blob.type || f.type); draft[k] = u.url; paint();
        } catch (e) { K.toast(e.message, 'error'); }
        btn.disabled = false; btn.replaceChildren(icon('image'), 'Change');
      } });
      const btn = el('button.btn.small', { onclick: () => fi.click() }, icon('image'), 'Change');
      return el('div.row', btn, fi, el('button.btn.small', { onclick: () => { draft[k] = null; paint(); } }, icon('x'), 'Remove'), el('small.muted', { text: 'PNG, JPG, or animated GIF / WebP, 14 MB at most' }));
    };
    const color = el('input', { type: 'color', value: draft.color, oninput: () => { draft.color = color.value; paint(); } });
    const themeBox = () => {
      const t = draft.theme || ['#5865f2', '#1e1f3a'];
      const ins = [0, 1].map(i => el('input', { type: 'color', value: t[i], title: i ? 'Accent' : 'Primary', oninput: () => { draft.theme = [ins[0].value, ins[1].value]; paint(); } }));
      const presets = [['#5865f2', '#1e1f3a'], ['#e0457b', '#2b1030'], ['#f0a020', '#3a1a08'], ['#20b080', '#0b2a24'], ['#8a5cf6', '#14b8a6'], ['#ff6b6b', '#4d96ff'], ['#111111', '#444444']];
      return el('div.row.tg-themerow', ...ins,
        ...presets.map(pr => el('button.tg-swatch', { title: 'Use this theme', style: { background: `linear-gradient(180deg, ${pr[0]}, ${pr[1]})` }, onclick: () => { draft.theme = pr; ins[0].value = pr[0]; ins[1].value = pr[1]; paint(); } })),
        el('button.btn.small', { onclick: () => { draft.theme = null; paint(); } }, icon('x'), 'None'));
    };
    const status = el('select.txt', { onchange: () => { draft.status = status.value; paint(); } }, ...['online', 'idle', 'dnd', 'invisible'].map(s => el('option', { value: s, selected: s === draft.status, text: PRESENCE[s] })));
    const save = el('button.btn.primary', { onclick: async () => {
      if (!draft.name.trim()) { K.toast('Type a name', 'error'); return; }
      save.disabled = true;
      try {
        const j = await api('/me/profile', { method: 'POST', body: { name: draft.name.trim(), pronouns: draft.pronouns, bio: draft.bio, custom: draft.custom, status: draft.status, color: draft.color, avatar: draft.avatar, banner: draft.banner, theme: draft.theme } });
        T.profile = j.profile; setCfg({ user: j.user }); profCache.delete(meId()); K.toast('Profile saved', 'ok'); wrap.remove(); route();
      } catch (e) { K.toast(e.message, 'error'); save.disabled = false; }
    } }, icon('check'), 'Save Changes');
    const wrap = el('div.tg-editp', { onclick: e => { if (e.target === wrap) wrap.remove(); } },
      el('div.tg-editbox.glass',
        el('div.tg-edithead', el('h3', { text: 'Profile' }), el('button.tg-x', { title: 'Close', onclick: () => wrap.remove() }, icon('x'))),
        el('div.tg-editcols',
          el('div.tg-editform',
            field('DISPLAY NAME', txt('name', 32)),
            field('PRONOUNS', txt('pronouns', 30, 'e.g. she/her')),
            field('PROFILE PICTURE', pickFile('avatar', 512)),
            field('BANNER', pickFile('banner', 1200)),
            field('BANNER COLOUR (when there\'s no banner picture)', color),
            field("PROFILE THEME (your card's colours)", themeBox()),
            field('ABOUT ME', bio),
            field('CUSTOM STATUS', txt('custom', 80, 'e.g. binging Solo Leveling 📚')),
            field('STATUS', status),
            el('small.muted', { text: 'Your streak, badges, chapters and top series are added from Koru by itself.' }),
            el('div.row', { style: { marginTop: '12px' } }, save, el('button.btn', { onclick: () => wrap.remove() }, 'Cancel'))),
          el('div.tg-editprev', el('small', { text: 'PREVIEW' }), preview))));
    document.body.append(wrap);
    paint();
    const esc = e => { if (e.key === 'Escape' && wrap.isConnected) { wrap.remove(); document.removeEventListener('keydown', esc, true); } };
    document.addEventListener('keydown', esc, true);
  }
  T.editProfile = editProfile;

  window.addEventListener('hashchange', () => { if (!(location.hash.slice(1) || '').startsWith('/chat')) T.view = null; });
  document.addEventListener('koru-ready', () => { if (signedIn()) setTimeout(() => refresh().catch(() => {}), 600); badge(); scheduleReminders(); });
  // check for crews you've been added to: every minute while Koru is open (one small request)
  let lastRefresh = 0;
  setInterval(() => {
    if (!signedIn() || document.hidden) return;
    const before = T.crews?.length;
    lastRefresh = Date.now();
    refresh().then(j => { if (j && !dms() && j.crews.length !== before && (location.hash.slice(1) || '').startsWith('/chat')) route(); }).catch(() => {});
  }, 60000);
  // friend requests show up sooner while you're looking at Chat
  setInterval(() => { if (dms() && !document.hidden && Date.now() - lastRefresh > 18000 && (location.hash.slice(1) || '').startsWith('/chat')) { lastRefresh = Date.now(); refresh().catch(() => {}); } }, 20000);

  // the phone's back button: what's open on top of the chat goes first
  T.closeTop = () => {
    const s = document.querySelector('.tg-chat.searching'); if (s) { s.classList.remove('searching'); return true; }
    const p = document.querySelector('.tg-side.show'); if (p?.offsetParent) { p.replaceChildren(); p.classList.remove('show'); return true; }
    if (T.editing) { cancelEdit(); return true; }
    if (T.replyTo) { T.replyTo = null; paintCompose(); return true; }
    return false;
  };
  Object.assign(T, { dms, unread, chatOpen, face, card, placeMenu, showProfile, route, takeFriends, meId, PRESENCE, preview, profileChanged: id => profCache.delete(id) });
})();
