// Counting how many people use Koru, without knowing who (koru-api/src/active.js).
// Koru remembers here, on this device, which day, week and month it last told. When a new one starts it tells the server "one more", and
// whether it's Windows or Android. No code, no account, nothing about you or what you read. Not in incognito, and not for team members.
// Once a day it also sends the totals of a finished day on this device: minutes read, chapters finished, times the reader was opened,
// errors, and which pages were opened (from a fixed list). Only numbers, added to that day's totals; nothing says which Reader sent them.
// The very first count from a new install says so, so Studio can tell new people from returning ones.
// Settings → Privacy → Count me switches all of it off.
'use strict';
(function () {
  const LIVE = 'https://koru-api.koru-app.workers.dev', LOCAL = /^http:\/\/127\.0\.0\.1:\d{2,5}$/, KEY = 'koru-open', DAY = 864e5;
  const ls = { get: () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }, set: v => { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } } };
  const local = () => { const s = String(K.data.settings.koruCatalogue || ''); return K.info?.platform === 'desktop' && LOCAL.test(s) ? s : ''; };   // the test app's server on this computer
  const iso = t => new Date(t).toISOString().slice(0, 10), weekOf = t => { const d = new Date(iso(t) + 'T00:00:00Z'); return iso(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY); };
  const born = Date.now(); let busy = false, quiet = 0;
  // ---- today's totals on this device (sent once the day is over) ----
  const UKEY = 'koru-usage', PKEY = 'koru-usage-out', PAGES = ['library', 'explore', 'search', 'series', 'read', 'together', 'chat', 'music', 'downloads', 'wallet', 'stats', 'wrapped', 'creators', 'settings'];
  const lget = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, lset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const today = () => K.dayKey ? K.dayKey() : iso(Date.now());
  function usage() {
    let u = lget(UKEY, null); const d = today();
    if ((!u || u.day !== d) && K.loaded) {   // a new day: only once the saved stats are in, so the old day's minutes are right
      if (u?.day && u.day < d) {   // a finished day: its summary waits to be sent (at most three)
        const st = K.data?.stats?.days?.[u.day] || {};
        lset(PKEY, [...lget(PKEY, []), { day: u.day, minutes: Math.round((st.ms || 0) / 60000), chapters: st.ch || 0, sessions: u.s || 0, crashes: u.c || 0, use: u.u || [] }].slice(-3));
      }
      u = { day: d, s: 0, c: 0, u: [] }; lset(UKEY, u);
    }
    return u && u.day === d ? u : null;
  }
  const off = () => !K.data?.settings || K.data.settings.countMe === false || K.incognito?.();
  const note = fn => { if (off()) return; const u = usage(); if (!u) return; fn(u); lset(UKEY, u); };
  const page = p => { if (PAGES.includes(p)) note(u => { if (!u.u.includes(p)) u.u.push(p); }); };
  const here = () => (location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || 'library').replace(/^store$/, 'wallet');
  window.addEventListener('hashchange', () => page(here()));
  new MutationObserver(() => { const r = document.documentElement.classList.contains('reading'); if (r && !page.was) note(u => { u.s = Math.min(300, (u.s || 0) + 1); if (!u.u.includes('read')) u.u.push('read'); }); page.was = r; })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  const crash = () => note(u => { u.c = Math.min(200, (u.c || 0) + 1); });
  window.addEventListener('error', crash); window.addEventListener('unhandledrejection', crash);
  async function tick() {
    if (busy || Date.now() < quiet || document.visibilityState !== 'visible' || !K.info || !K.native() || K.data.settings.countMe === false || K.incognito()) return;
    if (K.info.test && !local()) return;   // hidden test windows aren't people
    const T = K.together;
    if (T?.signedIn?.()) { if (T.cfg().team || T.team?.length) return; if (!T.team && Date.now() - born < 10 * 60e3) return; }   // the team isn't counted as readers; wait until the server has said who's on it
    const now = Date.now(), had = ls.get(), cur = { day: iso(now), week: weekOf(now), month: iso(now).slice(0, 7) }, b = { app: K.info.platform === 'android' ? 'android' : 'windows' };
    page(here()); if (document.querySelector('.tg-pill')) page('together');
    usage(); await sendDays(b.app);
    for (const k of ['day', 'week', 'month']) if (had[k] !== cur[k]) b[k] = true;
    if (!b.day && !b.week && !b.month) return;
    if (!had.day && !had.week && !had.month) b.new = true;   // the first count from this install
    if (!ls.set(had)) return;   // nothing can be remembered here: it would count again and again
    busy = true;
    try {
      const r = await fetch((local() || LIVE) + '/v1/count/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b), credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (r.ok || r.status === 400) ls.set(cur); else quiet = Date.now() + 3600e3;   // a server without it: once an hour
    } catch { quiet = Date.now() + 300e3; }
    busy = false;
  }
  // the finished days' totals, oldest first
  async function sendDays(app) {
    const out = lget(PKEY, []); if (!out.length) return;
    try {
      const r = await fetch((local() || LIVE) + '/v1/count/day', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app, ...out[0] }), credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (r.ok || r.status === 400 || r.status === 404) lset(PKEY, out.slice(1));   // sent, or a server that doesn't take it: not tried again
    } catch {}
  }
  K.active = { tick, usage, page };
  setTimeout(tick, 20e3); setInterval(tick, 60e3);
})();
