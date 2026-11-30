// Koru's own catalogue as a source: works creators published through Koru Studio (koru-api, /v1/catalogue).
// The catalogue isn't live yet, so this source is off: Settings → Performance has a switch for the TEST catalogue.
// Only reviewed and published works can be read from there; nothing is sent about you and no sign-in is used.
'use strict';
(function () {
  const TEST = 'https://koru-api-dev.koru-app.workers.dev';
  const base = () => K.data.settings.koruCatalogue === 'test' ? TEST : '';
  const api = p => K.api.site(base() + '/v1/catalogue' + p);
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
    async pages(slug, ch) { return ((await api('/' + enc(slug) + '/' + enc(ch)))?.pages || []).filter(p => /^https:\/\//.test(p.url)); },
    chapterUrl: () => ''
  };
  K.koruSource = {
    on: () => !!base(),
    hosts: () => base() ? [new URL(base()).hostname] : [],
    start() { if (base()) K.addProvider(koru); },
    toggle() {
      const i = K.el('input', { type: 'checkbox', checked: !!base(), onchange: () => { K.data.settings.koruCatalogue = i.checked ? 'test' : ''; K.save('settings'); K.toast('Restart Koru to finish.', 'ok'); } });
      return K.el('label.acct-tgl', i, K.el('span', 'Koru\'s own works ', K.el('small.muted', { text: '(test catalogue, not live)' })));
    }
  };
})();
