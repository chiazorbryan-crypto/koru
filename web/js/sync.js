// Koru sync between your PCs (Settings → Sync between PCs). Each PC writes its own file, into a folder both
// can see or into your own private GitHub repo, and merges the others' files: favourites, likes, bookmarks,
// hidden/completed marks, ratings, notes and shelves join up, history keeps the newest place, read marks add
// up, and something removed on one PC goes on the other.
// With GitHub sync, reading stats travel too: each PC sends the stats it counted itself, and Stats, streaks,
// badges and Wrapped show both PCs added together (K.statsAll()).
// Your look, saved looks and the sources you added or removed travel too (sync-prefs.js, can be turned off per device).
// Other settings (layout, graphics) stay per device on purpose: your two PCs may want different ones.
'use strict';
(function () {
  const TYPES = ['library', 'liked', 'bookmarks', 'history', 'read', 'flags', 'notes', 'shelves', 'chars', 'mliked', 'mlists'];   // chars: character tags per series (characters.js); mliked/mlists: Music likes and playlists
  const SNAP = 'koru-sync-snap', GONE = 'koru-sync-removed', LAST = 'koru-sync-last', OWNER = 'koru-sync-owner';
  const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const when = (t, it) => (t === 'library' ? it.addedAt || it.at : t === 'liked' || t === 'bookmarks' || t === 'history' || t === 'notes' || t === 'shelves' || t === 'chars' || t === 'mliked' || t === 'mlists' ? it.at : 0) || 0;
  const clone = v => JSON.parse(JSON.stringify(v));
  let info = null, busy = null, merging = false, timer = 0, lastRun = 0;
  // your Koru account (Sign in with GitHub, Settings → Your Koru account): saved there too, on every device
  const acct = () => { const c = K.data.settings.together || {}; return !!(c.token && c.user && K.together?.api) && K.data.settings.acctSync === true; };   // only once you said yes (the sign-in card, or askAccount below)
  // "My library belongs to my account" (Settings, Your Koru account): this device only ever holds the signed-in account's library.
  // Signing out saves it to the account, then clears it here; signing in brings that account's back. Nothing moves between accounts.
  const owns = () => K.data.settings.acctOwn === true, who = () => String((K.data.settings.together || {}).user?.id || '');
  function wipe() {
    for (const t of TYPES) K.data[t] = {};
    K.data.stats = {}; others = {}; K.api.save('stats-others', {}).catch(() => {});
    merging = true; try { for (const t of [...TYPES, 'stats']) K.save(t); K.saveFlush(); } finally { merging = false; }
    ls.set(SNAP, null); ls.set(GONE, {});
    document.dispatchEvent(new CustomEvent('koru-library')); document.dispatchEvent(new CustomEvent('koru-streak'));
  }
  const myDev = () => info?.device || K.together?.device?.() || 'web';
  let acctErr = '', acctAt = 0;

  // ---------- stats from your other PCs ----------
  let others = {};   // device -> the stats that PC counted itself
  const othersReady = K.api.load('stats-others').then(v => { if (v && typeof v === 'object') others = v; }).catch(() => {});
  function mergeStats(list) {
    const out = { days: {}, series: {}, badges: {}, marks: {}, sb: {} };
    const addMap = (to, from) => { for (const k in from || {}) to[k] = (to[k] || 0) + (from[k] || 0); };
    for (const st of list) {
      if (!st) continue;
      for (const [d, v] of Object.entries(st.days || {})) {
        const o = out.days[d] ||= { ms: 0, ch: 0, s: {}, c: {}, h: {} };
        o.ms += v.ms || 0; o.ch += v.ch || 0; addMap(o.s, v.s); addMap(o.c, v.c); addMap(o.h, v.h);
      }
      for (const [k, v] of Object.entries(st.series || {})) {
        const o = out.series[k] ||= { ...v, ms: 0, ch: 0 };
        o.ms += v.ms || 0; o.ch += v.ch || 0;
        if ((v.last || 0) > (o.last || 0)) Object.assign(o, { title: v.title || o.title, cover: v.cover || o.cover, last: v.last });
      }
      for (const [k, at] of Object.entries(st.badges || {})) if (!out.badges[k] || at < out.badges[k]) out.badges[k] = at;
      addMap(out.marks, st.marks);
      for (const [k, b] of Object.entries(st.sb || {})) if (b && (!out.sb[k] || (b.lvl || 0) > (out.sb[k].lvl || 0))) out.sb[k] = b;
    }
    return out;
  }
  // streak restores and pauses (lively.js): yours and the other devices' together
  function mergeKeep(list) {
    const out = { restored: {}, pauses: [], used: {} };
    list = list.filter(k => k && typeof k === 'object');
    for (const k of list) {
      for (const d of Object.keys(k.restored || {})) if (k.restored[d]) out.restored[d] = true;
      for (const [m, n] of Object.entries(k.used || {})) out.used[m] = (out.used[m] || 0) + (Number(n) || 0);
    }
    const newest = Math.max(0, ...list.map(k => Number(k.pausesAt) || 0));
    const from = newest ? list.filter(k => (Number(k.pausesAt) || 0) === newest).slice(0, 1) : list;   // never timed: all of them count
    const seen = new Set();
    for (const k of from) for (const p of Array.isArray(k.pauses) ? k.pauses : []) { if (!Array.isArray(p) || !p[0]) continue; const id = p[0] + '|' + (p[1] || ''); if (!seen.has(id)) { seen.add(id); out.pauses.push([p[0], p[1] || null]); } }
    return out;
  }
  K.streakKeep = mine => mergeKeep([mine, ...Object.values(others).map(o => o?.keep)]);
  // This device's own copy on your account, put back into what it has: a device that lost its saved stats (a power cut,
  // a reset) never sends fewer reading days than it already saved, which once cut someone's streak from 25 to 13.
  // Per day the fuller record wins; nothing is added twice. Answers whether anything came back.
  function keepOwn(own) {
    if (!own || typeof own !== 'object') return false;
    const st = K.data.stats || (K.data.stats = {});
    let got = false;
    const days = st.days || (st.days = {});
    for (const [d, v] of Object.entries(own.days || {})) {
      if (!v || typeof v !== 'object') continue;
      const m = days[d];
      if (!m || (v.ms || 0) > (m.ms || 0) || (v.ch || 0) > (m.ch || 0)) { days[d] = clone(!m || (v.ms || 0) >= (m.ms || 0) ? v : m); if (m) days[d].ch = Math.max(v.ch || 0, m.ch || 0); got = true; }
    }
    const series = st.series || (st.series = {});
    for (const [k, v] of Object.entries(own.series || {})) if (v && (!series[k] || (v.ms || 0) > (series[k].ms || 0))) { series[k] = clone(v); got = true; }
    const badges = st.badges || (st.badges = {});
    for (const [k, at] of Object.entries(own.badges || {})) if (!badges[k]) { badges[k] = at; got = true; }
    const marks = st.marks || (st.marks = {});
    for (const [k, n] of Object.entries(own.marks || {})) if ((n || 0) > (marks[k] || 0)) { marks[k] = n; got = true; }
    const sb = st.sb || (st.sb = {});
    for (const [k, b] of Object.entries(own.sb || {})) if (b && (!sb[k] || (b.lvl || 0) > (sb[k].lvl || 0))) { sb[k] = clone(b); got = true; }
    if (own.keep && typeof own.keep === 'object') {
      const k = st.keep || (st.keep = {}); k.restored ||= {}; k.used ||= {}; k.pauses ||= [];
      for (const d of Object.keys(own.keep.restored || {})) if (own.keep.restored[d] && !k.restored[d]) { k.restored[d] = true; got = true; }
      for (const [m, n] of Object.entries(own.keep.used || {})) if ((Number(n) || 0) > (k.used[m] || 0)) { k.used[m] = Number(n) || 0; got = true; }
      if ((Number(own.keep.pausesAt) || 0) > (Number(k.pausesAt) || 0) && Array.isArray(own.keep.pauses)) { k.pauses = clone(own.keep.pauses); k.pausesAt = own.keep.pausesAt; got = true; }
    }
    return got;
  }
  // everything you read, on this PC and the others (only differs from K.data.stats with GitHub sync)
  K.statsAll = () => { const list = Object.values(others); return list.length ? mergeStats([K.data.stats, ...list]) : K.data.stats; };

  // keys that were here at the last sync and aren't now were removed on this PC.
  // A lot of them vanishing at once is never taken as "removed everywhere": that's a reset or old copy of this device's
  // files (it once happened when Koru was started inside another app's sandbox and read a weeks-old copy), and passing
  // it on would delete those series on every device. They come back from the other devices instead. Only a clear you
  // asked for (Clear history) goes out as removals.
  // Checked on the first sync after Koru starts, where an old or reset copy shows up; later removals are things you did.
  let bulkOk = {}, firstRun = true;
  K.syncBulk = (...types) => { for (const t of types) bulkOk[t] = true; };
  function noteRemovals(removed) {
    const snap = ls.get(SNAP, null), now = Date.now();
    if (snap) for (const t of TYPES) {
      const had = snap[t] || [], gone = had.filter(k => !K.data[t]?.[k]);
      if (firstRun && gone.length >= 3 && gone.length > had.length * 0.3 && !bulkOk[t]) { console.warn(`sync: ${gone.length} of ${had.length} ${t} vanished at once, not removing them anywhere`); continue; }
      for (const k of gone) (removed[t] ||= {})[k] ||= now;
    }
    bulkOk = {};
    const cutoff = now - 120 * 864e5;   // forget removals after four months
    for (const t of TYPES) for (const [k, at] of Object.entries(removed[t] || {})) if (at < cutoff || K.data[t]?.[k]) delete removed[t][k];
  }
  function mergeFrom(o, removed, changed) {
    for (const t of TYPES) {
      const mine = K.data[t] || (K.data[t] = {}), theirs = o.data?.[t] || {}, mineGone = removed[t] || (removed[t] = {});
      for (const [k, v] of Object.entries(theirs)) {
        if (!v || typeof v !== 'object') continue;
        const cur = mine[k];
        if (!cur) {
          const gone = mineGone[k];
          if (gone && gone >= when(t, v)) continue;   // removed here after it was added there
          mine[k] = clone(v); delete mineGone[k]; changed.add(t);
        } else if (t === 'history' || t === 'notes' || t === 'chars' || t === 'mlists') {
          if ((v.at || 0) > (cur.at || 0)) { mine[k] = clone(v); changed.add(t); }   // the newest wins
        } else if (t === 'read') {
          for (const ch of Object.keys(v)) if (!cur[ch]) { cur[ch] = v[ch]; changed.add(t); }
        }
      }
      for (const [k, at] of Object.entries(o.removed?.[t] || {})) {
        const cur = mine[k];
        if (cur && when(t, cur) <= at) { delete mine[k]; changed.add(t); }
      }
    }
  }

  async function run() {
    const useAcct = acct();
    if (!info?.mode && !useAcct) return { off: true };
    await othersReady;
    // someone else's library (or one made while signed out) is never mixed into this account's
    let fresh = false;
    if (useAcct && owns() && ls.get(OWNER, '') !== who()) { wipe(); fresh = true; }
    const removed = ls.get(GONE, {});
    noteRemovals(removed);
    const j = { files: [] };
    if (info?.mode) {
      const r = await fetch('/k/sync/read');
      const lj = await r.json();
      if (!r.ok) throw new Error(lj.error || 'Sync failed');
      j.files.push(...(lj.files || []));
    }
    if (useAcct) {
      try {
        const a = await K.together.api('/me/sync'); j.files.push(...(a.files || []).filter(o => o?.device !== myDev())); acctErr = '';
        // back on this device after it was cleared: what it had saved comes back as its own
        const own = fresh && (a.files || []).find(o => o?.device === myDev() && o.v === 1);
        if (own) { for (const t of TYPES) K.data[t] = clone(own.data?.[t] || {}); if (own.stats) K.data.stats = clone(own.stats); Object.assign(removed, clone(own.removed || {})); merging = true; try { for (const t of [...TYPES, 'stats']) K.save(t); } finally { merging = false; } }
        else {
          const mine = (a.files || []).find(o => o?.device === myDev() && o.v === 1);
          if (mine?.stats && keepOwn(mine.stats)) { merging = true; try { K.save('stats'); } finally { merging = false; } document.dispatchEvent(new CustomEvent('koru-streak')); }
        }
        if (fresh) ls.set(OWNER, who());
      }
      catch (e) { acctErr = e.message; if (!info?.mode) throw e; }
    }
    const changed = new Set();
    let statsIn = false, prefsIn = false;
    const statsToo = info?.mode === 'github' || useAcct;
    for (const o of j.files || []) {
      if (!o || o.v !== 1) continue;
      mergeFrom(o, removed, changed);
      if (o.device !== myDev() && o.prefs && K.syncPrefs) { try { if (K.syncPrefs.merge(o.prefs)) prefsIn = true; } catch (e) { console.error('sync prefs', e); } }
      if (statsToo && o.device && o.stats && o.device !== myDev()) { others[o.device] = o.stats; statsIn = true; }
    }
    if (statsIn) { K.api.save('stats-others', others).catch(() => {}); changed.add('stats'); }
    if (prefsIn) { merging = true; try { K.save('settings'); } finally { merging = false; } }
    if (changed.size) {
      merging = true;
      try { for (const t of changed) if (t !== 'stats') K.save(t); } finally { merging = false; }
      document.dispatchEvent(new CustomEvent('koru-library'));
    }
    const data = {}; for (const t of TYPES) data[t] = K.data[t] || {};
    const devName = info?.name || (K.info?.platform === 'android' ? 'Phone' : 'PC');
    const payload = { v: 1, device: myDev(), name: devName, at: Date.now(), data, removed, prefs: K.syncPrefs?.collect(), ...(statsToo ? { stats: K.data.stats } : {}) };
    if (info?.mode) {
      const w = await fetch('/k/sync/write', { method: 'PUT', body: JSON.stringify(payload) });
      if (!w.ok) throw new Error((await w.json().catch(() => ({}))).error || 'Couldn\'t write the sync file');
    }
    if (useAcct && !acctErr) {
      try { await K.together.api('/me/sync/' + encodeURIComponent(myDev()), { method: 'PUT', body: payload }); acctAt = Date.now(); }
      catch (e) { acctErr = e.message; if (!info?.mode) throw e; }
    }
    const snap = {}; for (const t of TYPES) snap[t] = Object.keys(K.data[t] || {});
    ls.set(SNAP, snap); ls.set(GONE, removed); ls.set(LAST, Date.now());
    lastRun = Date.now(); K.sync.ranOnce = true; firstRun = false;
    // what the other devices read counts here right away: the streak, badges and your profile follow without a restart
    if (statsIn) document.dispatchEvent(new CustomEvent('koru-streak'));
    document.dispatchEvent(new CustomEvent('koru-synced'));
    if (prefsIn) changed.add('look or sources');
    return { changed: [...changed], others: (j.files || []).length };
  }
  // one sync at a time, in an idle moment, never while you're reading
  async function now(manual) {
    if (busy) return busy;
    busy = (async () => {
      if (!manual) {
        while (document.documentElement.classList.contains('reading')) await new Promise(r => setTimeout(r, 5000));
        await new Promise(r => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 4000 }) : setTimeout(r, 200)));
      }
      try { return await run(); }
      catch (e) { if (manual) throw e; return { error: e.message }; }
    })().finally(() => { busy = null; });
    return busy;
  }
  // GitHub: a little less often, it's a website (still far under its limits)
  const soon = () => { if (!info?.mode && !acct()) return; clearTimeout(timer); timer = setTimeout(() => now(), info?.mode === 'folder' ? 20000 : 30000); };
  async function refreshInfo(withOthers) { try { info = await K.api.get('/k/sync/info' + (withOthers ? '?others=1' : '')); } catch { info = null; } return info; }

  // settings are saved often (which page you're on, chat): only a changed look or source list is worth sending
  let prefsSent = null;
  const prefsChanged = () => { const j = JSON.stringify(K.syncPrefs?.collect() || null); if (j === prefsSent) return false; prefsSent = j; return true; };
  // anything you change in a synced list is sent along a little later
  const save0 = K.save;
  K.save = function (key) { const r = save0.apply(this, arguments); if (!merging && (TYPES.includes(key) || (key === 'settings' && prefsChanged()) || (key === 'stats' && (info?.mode === 'github' || acct())))) soon(); return r; };

  let started = false;
  // People who were already signed in to Chat never chose this, so Koru asks once. Nothing is saved until they say yes.
  function askAccount() {
    const c = K.data.settings.together || {};
    if (!c.token || !c.user || K.data.settings.acctSync !== undefined || document.querySelector('.acct-ask')) return;
    const answer = yes => { K.data.settings.acctSync = yes; K.save('settings'); card.remove(); if (yes) { K.sync.start(); now(true).then(() => K.toast('Saved to your account', 'ok')).catch(e => K.toast(e.message, 'error')); } };
    const card = K.el('div.upd-ready.glass.acct-ask.on', { role: 'dialog', 'aria-label': 'Save to your account?' },
      K.el('div.upd-ready-t', K.el('b', { text: 'Save your library to your Koru account?' }),
        K.el('small.muted', { text: 'Your library, history, stats, look and sources would be kept on the Koru server, so they come back on your other devices. You can change this any time in Settings, Your Koru account.' })),
      K.el('div.row', K.el('button.btn.small', { type: 'button', onclick: () => answer(false) }, 'Not now'),
        K.el('button.btn.small.primary', { type: 'button', onclick: () => answer(true) }, 'Yes, save it')));
    document.body.append(card);
  }
  K.sync = {
    info: refreshInfo, now, last: () => ls.get(LAST, 0),
    // signing out: with "belongs to my account" on, a last save, then this device is cleared
    leave: async () => { if (!owns()) return; if (acct()) { try { await now(true); } catch (e) { if (!confirm('Your latest changes couldn\'t be saved to your account (' + e.message + '). Sign out and clear this device anyway?')) throw e; } } wipe(); ls.set(OWNER, ''); },
    own: on => { K.data.settings.acctOwn = on; if (on) { K.data.settings.acctSync = true; ls.set(OWNER, who()); } K.save('settings'); },
    pick: async () => { const r = await K.api.post('/k/sync/pick'); await refreshInfo(); if (r.dir) { ls.set(SNAP, null); await now(true); K.sync.start(); } return r; },
    github: async (repo, key) => { const r = await K.api.post('/k/sync/github', { repo, key }); await refreshInfo(); ls.set(SNAP, null); await now(true); K.sync.start(); return r; },
    off: async () => { await K.api.post('/k/sync/off'); await refreshInfo(); },
    account: { on: acct, error: () => acctErr, at: () => acctAt || (acct() ? ls.get(LAST, 0) : 0) },
    start: async () => {
      if (K.native()) await refreshInfo();
      askAccount();
      if ((!info?.mode && !acct()) || started) return;
      started = true;
      setTimeout(() => now(), 6000);
      setInterval(() => now(), (info?.mode === 'folder' ? 3 : 4) * 60e3);
      window.addEventListener('focus', () => { if (Date.now() - lastRun > 60e3) now(); });
      document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastRun > 60e3) now(); });   // the phone app coming back
    }
  };
})();
