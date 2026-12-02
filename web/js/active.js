// Counting how many people use Koru, without knowing who (koru-api/src/active.js).
// Koru remembers here, on this device, which day, week and month it last told. When a new one starts it tells the server "one more", and
// whether it's Windows or Android. No code, no account, nothing about you or what you read. Not in incognito, and not for team members.
// Settings → Privacy → Count me switches it off.
'use strict';
(function () {
  const LIVE = 'https://koru-api.koru-app.workers.dev', LOCAL = /^http:\/\/127\.0\.0\.1:\d{2,5}$/, KEY = 'koru-open', DAY = 864e5;
  const ls = { get: () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }, set: v => { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } } };
  const local = () => { const s = String(K.data.settings.koruCatalogue || ''); return K.info?.platform === 'desktop' && LOCAL.test(s) ? s : ''; };   // the test app's server on this computer
  const iso = t => new Date(t).toISOString().slice(0, 10), weekOf = t => { const d = new Date(iso(t) + 'T00:00:00Z'); return iso(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY); };
  const born = Date.now(); let busy = false, quiet = 0;
  async function tick() {
    if (busy || Date.now() < quiet || document.visibilityState !== 'visible' || !K.info || !K.native() || K.data.settings.countMe === false || K.incognito()) return;
    if (K.info.test && !local()) return;   // hidden test windows aren't people
    const T = K.together;
    if (T?.signedIn?.()) { if (T.cfg().team || T.team?.length) return; if (!T.team && Date.now() - born < 10 * 60e3) return; }   // the team isn't counted as readers; wait until the server has said who's on it
    const now = Date.now(), had = ls.get(), cur = { day: iso(now), week: weekOf(now), month: iso(now).slice(0, 7) }, b = { app: K.info.platform === 'android' ? 'android' : 'windows' };
    for (const k of ['day', 'week', 'month']) if (had[k] !== cur[k]) b[k] = true;
    if (!b.day && !b.week && !b.month) return;
    if (!ls.set(had)) return;   // nothing can be remembered here: it would count again and again
    busy = true;
    try {
      const r = await fetch((local() || LIVE) + '/v1/count/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b), credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (r.ok || r.status === 400) ls.set(cur); else quiet = Date.now() + 3600e3;   // a server without it: once an hour
    } catch { quiet = Date.now() + 300e3; }
    busy = false;
  }
  K.active = { tick };
  setTimeout(tick, 20e3); setInterval(tick, 60e3);
})();
