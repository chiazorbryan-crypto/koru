// Creators: people who publish their own works on Koru. A row in Explore (most subscribed) and a page (#/creators) with
// the newest and the most subscribed. Each opens their creator page (fans.js). Verified creators have a ✓.
// The list comes from Koru's catalogue (koru-api/src/fans.js, creatorList): only creators with a published work.
'use strict';
(function () {
  const { el, icon } = K, base = () => K.koruSource.base() + '/v1/catalogue';
  const short = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(n);
  async function list(sort, page = 1) {
    const r = await fetch(`${base()}/creators?sort=${sort}&page=${page}`, { credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => null);
    if (!r?.ok) throw new Error('Creators didn\'t load. Check your connection and try again.');
    return r.json();
  }
  const tick = () => el('span.vtick', { title: 'Verified creator', 'aria-label': 'Verified creator' }, icon('check'));
  const face = c => { const f = el('span.cface', (c.name || '?').trim()[0]?.toUpperCase() || '?'); if (c.avatar) { const i = el('img', { alt: '', src: c.avatar, onload: () => f.classList.add('has'), onerror: () => i.remove() }); f.append(i); } return f; };
  const people = (n, one, many) => `${short(n)} ${n === 1 ? one : many}`;

  // Explore: the most subscribed creators, if there are any
  function row() {
    const box = el('div.csubs.cr-row', { hidden: true });
    list('popular').then(j => {
      if (!j.items?.length) return;
      box.replaceChildren(el('div.cr-head', el('span.muted', { text: 'Creators on Koru' }), el('a.cr-all', { href: '#/creators' }, 'See all', icon('next'))),
        el('div.crow', j.items.slice(0, 16).map(c => el('a.csub', { href: '#/creator/' + c.id, title: c.name + (c.verified ? ' (verified)' : '') }, face(c), el('span', el('span', { text: c.name }), c.verified ? tick() : null)))));
      box.hidden = false;
    }).catch(() => {});
    return box;
  }

  // the page: newest or most subscribed
  K.views.creators = async function (root, r, alive) {
    let sort = sessionStorage.getItem('koru-cr-sort') || 'popular', page = 1, more = false, busy = false;
    const grid = el('div.cr-grid'), foot = el('div.cr-foot');
    root.append(el('div.head', el('div', el('h1', { text: 'Creators' }), el('div.sub', { text: 'People who publish their own manga and manhwa on Koru' }))),
      el('div.row', { style: { marginBottom: '16px' } }, K.segmented([['popular', 'Most subscribed', 'sparkle'], ['new', 'Newest', 'clock']], sort, v => { sort = v; sessionStorage.setItem('koru-cr-sort', v); load(true); })),
      grid, foot);
    const cardOf = c => el('a.cr-card.glass', { href: '#/creator/' + c.id },
      face(c), el('div.cr-info', el('b', el('span', { text: c.name }), c.verified ? tick() : null),
        el('small.muted', { text: [people(c.subscribers, 'subscriber', 'subscribers'), people(c.works, 'work', 'works')].join(' · ') }),
        c.bio ? el('p.muted', { text: c.bio }) : null));
    async function load(reset) {
      if (busy) return; busy = true;
      if (reset) { page = 1; grid.replaceChildren(...Array.from({ length: 6 }, () => el('div.cr-card.skel'))); foot.replaceChildren(); }
      try {
        const j = await list(sort, page); if (!alive()) return;
        if (reset) grid.replaceChildren();
        grid.append(...j.items.map(cardOf)); more = j.hasMore; page++;
        if (!grid.children.length) grid.replaceChildren(el('div.empty', K.fox(), el('h3', { text: 'No creators yet' }), el('p', { text: 'When creators publish their first work in Koru Studio, they show up here.' })));
        foot.replaceChildren(...(more ? [el('button.btn', { type: 'button', onclick: () => load() }, icon('plus'), 'Show more')] : []));
      } catch (e) { if (alive()) { if (reset) grid.replaceChildren(); foot.replaceChildren(K.errorBox(e)); } }
      busy = false;
    }
    load(true);
  };
  K.creators = { row, list, tick };
})();
