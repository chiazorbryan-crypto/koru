// Koru's own catalogue as a source: works creators published through Koru Studio (koru-api, /v1/catalogue).
// The catalogue isn't live yet, so this source is off: Settings → Performance has a switch for the TEST catalogue.
// Only reviewed and published works can be read from there; no sign-in is used. When you read one of these works, Koru counts the view
// for its creator: only which chapter, never who you are (koru-api/src/stats.js). Off with incognito or the switch below.
'use strict';
(function () {
  const TEST = 'https://koru-api-dev.koru-app.workers.dev';
  const LOCAL = /^http:\/\/127\.0\.0\.1:\d{2,5}$/;   // the test app's server on this computer (studio/test/app.mjs)
  const set = () => String(K.data.settings.koruCatalogue || ''), local = () => K.info?.platform === 'desktop' && LOCAL.test(set());
  const base = () => set() === 'test' ? TEST : local() ? set() : '';
  const api = p => local() ? fetch(base() + '/v1/catalogue' + p).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed (' + r.status + ')'), { status: r.status }); return j; }, () => { throw new Error('The test server isn\'t running.'); }) : K.api.site(base() + '/v1/catalogue' + p);
  const enc = encodeURIComponent;
  const card = d => ({ provider: 'koru', slug: d.id, title: d.title, cover: d.cover, status: '', latest: d.latest != null ? 'Chapter ' + d.latest : '' });
  const koru = {
    id: 'koru', name: 'Koru', short: 'Koru', get site() { return base(); }, hue: '#8f7dff',
    async list({ sort = 'latest', page = 1, q = '' } = {}) {
      // "popular" isn't counted anywhere, so it isn't made up: it lists the newest works instead
      const j = await api(`?page=${page}&q=${enc(q)}&sort=${sort === 'popular' ? 'new' : 'updated'}`);
      return { items: (j?.items || []).map(card), hasMore: !!j?.hasMore };
    },
    async series(slug) {
      const d = await api('/' + enc(slug));
      const people = (d.contributors || []).map(c => c.name + (c.role ? ` (${c.role})` : ''));
      return { provider: 'koru', slug, id: d.id, title: d.title, cover: d.cover, description: [d.synopsis, d.label + '.'].filter(Boolean).join('\n\n'), status: '',
        author: [d.creator, ...people].filter(Boolean).join(' · '), tags: String(d.genres || '').split(',').map(x => x.trim()).filter(Boolean), url: '', _ch: d.chapters };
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
  const LOOK = 3000, STAY = 5000, seen = new Map();   // chapter -> { since, sent, wasRead, done }
  const counting = () => !!base() && K.data.settings.koruCount !== false && !K.incognito?.();
  const send = (series, chapter, done) => fetch(base() + '/v1/catalogue/count', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ series, chapter, ...(done ? { done: true } : {}) }), credentials: 'omit', referrerPolicy: 'no-referrer' }).then(r => r.ok || r.status < 500, () => false);
  async function tick() {
    if (!counting()) { seen.clear(); return; }
    const m = document.visibilityState === 'visible' && location.hash.match(/^#\/read\/koru\/([a-z2-9]{12})\/([a-z2-9]{12})/), now = Date.now();
    if (m) {
      const k = m[1] + '/' + m[2]; let c = seen.get(k);
      if (!c) seen.set(k, c = { since: now, sent: false, done: false, wasRead: K.isRead('koru', m[1], m[2]) });
      if (!c.sent && now - c.since >= STAY) { c.sent = true; c.sent = await send(m[1], m[2]); }
    }
    for (const [k, c] of seen) {
      const [s, ch] = k.split('/');
      if (c.sent === true && !c.done && !c.wasRead && K.isRead('koru', s, ch)) { c.done = true; c.done = await send(s, ch, true); }
    }
    if (seen.size > 200) seen.clear();
  }
  K.koruSource = {
    on: () => !!base(),
    hosts: () => base() && !local() ? [new URL(base()).hostname] : [],
    start() { if (!base()) return; if (local()) document.querySelector('.titlebar')?.append(' · TEST'); K.addProvider(koru);
      const at = K.providerList.indexOf(koru); if (at > 0) K.providerList.unshift(...K.providerList.splice(at, 1));   // Koru's own works come first
      setInterval(() => tick().catch(() => {}), LOOK); },
    toggle() {
      const i = K.el('input', { type: 'checkbox', checked: !!base(), onchange: () => { K.data.settings.koruCatalogue = i.checked ? 'test' : ''; K.save('settings'); K.toast('Restart Koru to finish.', 'ok'); } });
      const c = K.el('input', { type: 'checkbox', checked: K.data.settings.koruCount !== false, onchange: () => { K.data.settings.koruCount = c.checked; K.save('settings'); } });
      return K.el('div', K.el('label.acct-tgl', i, K.el('span', 'Koru\'s own works ', K.el('small.muted', { text: '(test catalogue, not live)' }))),
        base() ? K.el('label.acct-tgl', c, K.el('span', 'Count my reading for their creators ', K.el('small.muted', { text: '(totals only, never who you are)' }))) : null);
    }
  };
})();
