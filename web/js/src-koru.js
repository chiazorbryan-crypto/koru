// Koru's own catalogue as a source: works creators published through Koru Studio (koru-api, /v1/catalogue).
// It's a built-in source: it comes first, and it can be removed and restored like the others (Settings → Performance).
// No sign-in is used. When you read one of these works, Koru counts it for its creator: which chapter, and a random code made
// new every day so that two people on one Wi-Fi count as two (koru-api/src/stats.js). Never who you are. Not while incognito is on.
'use strict';
(function () {
  const CATALOGUE = 'https://koru-api-dev.koru-app.workers.dev';   // the test server: the live one isn't approved yet
  const LOCAL = /^http:\/\/127\.0\.0\.1:\d{2,5}$/;   // the test app's server on this computer (studio/test/app.mjs)
  const set = () => String(K.data.settings.koruCatalogue || ''), local = () => K.info?.platform === 'desktop' && LOCAL.test(set());
  const base = () => local() ? set() : CATALOGUE;
  const api = p => local() ? fetch(base() + '/v1/catalogue' + p).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed (' + r.status + ')'), { status: r.status }); return j; }, () => { throw new Error('The test server isn\'t running.'); }) : K.api.site(base() + '/v1/catalogue' + p);
  const enc = encodeURIComponent;
  const card = d => ({ provider: 'koru', slug: d.id, title: d.title, cover: d.cover, status: '', latest: d.latest != null ? 'Chapter ' + d.latest : '' });
  const koru = {
    id: 'koru', name: 'Koru', short: 'Koru', get site() { return base(); }, hue: '#8f7dff',
    async list({ sort = 'latest', page = 1, q = '' } = {}) {
      const j = await api(`?page=${page}&q=${enc(q)}&sort=${sort === 'popular' ? 'popular' : 'updated'}`);   // popular = most read in the last 28 days
      return { items: (j?.items || []).map(card), hasMore: !!j?.hasMore };
    },
    async series(slug) {
      const d = await api('/' + enc(slug));
      const people = (d.contributors || []).map(c => c.name + (c.role ? ` (${c.role})` : ''));
      return { provider: 'koru', slug, id: d.id, title: d.title, cover: d.cover, description: [d.synopsis, d.label + '.'].filter(Boolean).join('\n\n'), status: '',
        author: [d.creator, ...people].filter(Boolean).join(' · '), maker: d.maker || null, makerName: d.creator, people, tags: String(d.genres || '').split(',').map(x => x.trim()).filter(Boolean), url: '', _ch: d.chapters };
    },
    async chapters(series) {
      const list = series._ch || (await api('/' + enc(series.slug))).chapters || [];
      return list.map(c => ({ slug: c.id, name: 'Chapter ' + c.number + (c.title ? ': ' + c.title : ''), number: c.number, date: new Date(c.date).toISOString(), locked: false, freeAt: null })).reverse();   // newest first
    },
    async pages(slug, ch) { return ((await api('/' + enc(slug) + '/' + enc(ch)))?.pages || []).filter(p => /^https:\/\//.test(p.url) || (local() && p.url.startsWith(base() + '/')))
      .map(p => local() ? { ...p, url: `/k/test-page?port=${new URL(base()).port}&id=${p.url.split('/').pop()}` } : p); },
    chapterUrl: () => ''
  };
  // ---- counting: a chapter that's been open for a few seconds is a view; reaching its end is a finish ----
  // What couldn't be sent (no connection) waits and goes later.
  const LOOK = 3000, STAY = 5000, QUEUE = 'koru-count-queue', CODE = 'koru-count-code', seen = new Map();   // chapter -> { since, sent, wasRead, done }
  const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  // today's code (UTC): random, thrown away tomorrow
  function code() {
    const day = new Date().toISOString().slice(0, 10), c = ls.get(CODE, null);
    if (c?.day === day && /^[0-9a-f]{16}$/.test(c.code || '')) return c.code;
    const fresh = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
    ls.set(CODE, { day, code: fresh }); return fresh;
  }
  // true = the server answered (counted, or refused for good); false = try again later
  const send = q => fetch(base() + '/v1/catalogue/count', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ series: q.s, chapter: q.c, reader: code(), ...(q.d ? { done: true } : {}) }), credentials: 'omit', referrerPolicy: 'no-referrer' }).then(r => r.status < 500 && r.status !== 429, () => false);
  let busy = false, waitTill = 0;
  async function flush() {
    if (busy || Date.now() < waitTill) return;
    busy = true;
    try {
      for (let q; (q = ls.get(QUEUE, [])[0]);) {
        if (Date.now() - q.t < 7 * 864e5 && !(await send(q))) { waitTill = Date.now() + 60e3; break; }
        ls.set(QUEUE, ls.get(QUEUE, []).slice(1));
      }
    } finally { busy = false; }
  }
  const add = (s, c, d) => ls.set(QUEUE, [...ls.get(QUEUE, []), { s, c, ...(d ? { d: 1 } : {}), t: Date.now() }].slice(-300));
  function tick() {
    if (K.incognito?.()) { seen.clear(); return; }
    const m = document.visibilityState === 'visible' && location.hash.match(/^#\/read\/koru\/([a-z2-9]{12})\/([a-z2-9]{12})/), now = Date.now();
    if (m) {
      const k = m[1] + '/' + m[2]; let c = seen.get(k);
      if (!c) seen.set(k, c = { since: now, sent: false, done: false, wasRead: K.isRead('koru', m[1], m[2]) });
      if (!c.sent && now - c.since >= STAY) { c.sent = true; add(m[1], m[2]); }
    }
    for (const [k, c] of seen) {
      const [s, ch] = k.split('/');
      if (c.sent && !c.done && !c.wasRead && K.isRead('koru', s, ch)) { c.done = true; add(s, ch, true); }
    }
    if (seen.size > 200) seen.clear();
    if (ls.get(QUEUE, []).length) flush();
  }
  K.koruSource = {
    base,
    hosts: () => local() ? [] : [new URL(base()).hostname],
    start() {
      if (local()) document.querySelector('.titlebar')?.append(' · TEST');
      K.addProvider(koru);
      const at = K.providerList.indexOf(koru); if (at > 0) K.providerList.unshift(...K.providerList.splice(at, 1));   // Koru's own works come first
      setInterval(tick, LOOK);
    },
    note: () => K.el('small.muted', { text: 'Koru is Koru\'s own source: comics published through Koru Studio. Reading one counts for its creator. Only totals are kept, never who read what, and incognito isn\'t counted. Likes and subscriptions are counted under a random code made on this device, not your account.' })
  };
})();
