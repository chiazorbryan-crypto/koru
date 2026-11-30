// Koru Studio: the comic formats, each with a name and a small drawing of how its pages are laid out (drawn here, not copied).
'use strict';
(function () {
  const { el } = K;
  const box = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5"/>`, poly = pts => `<polygon points="${pts}"/>`;
  const bubble = (cx, cy, rx, ry, tx, ty) => `<g class="bub"><path d="M${cx - 2} ${cy + ry - 1.5} L${tx} ${ty} L${cx + 3} ${cy + ry - 1.5}Z"/><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/></g>`;
  const PAGE = '<rect class="pg" x="14" y="3" width="52" height="74" rx="3"/>', LONG = '<rect class="pg" x="24" y="-6" width="32" height="92" rx="2"/>';
  ST.FORMATS = [
    { id: 'manga', name: 'Manga', reads: 'Pages, right to left', tip: 'Black-and-white style pages read from the right, with panels of different sizes.',
      art: PAGE + box(42, 7, 20, 26) + box(18, 7, 21, 15) + box(18, 25, 21, 8) + box(18, 36, 44, 16) + box(46, 55, 16, 18) + box(18, 55, 25, 18) + bubble(52, 14, 6, 4, 49, 23) },
    { id: 'pages', name: 'Classic Pages', reads: 'Pages, left to right', tip: 'The traditional comic page: clear rows of panels, read left to right.',
      art: PAGE + box(18, 7, 21, 21) + box(42, 7, 20, 21) + box(18, 31, 44, 18) + box(18, 52, 13, 21) + box(34, 52, 12, 21) + box(49, 52, 13, 21) + bubble(27, 14, 6, 4, 31, 22) },
    { id: 'dynamic', name: 'Dynamic Panels', reads: 'Pages with tilted panels', tip: 'Slanted, broken and overlapping panels for action and big emotions.',
      art: PAGE + poly('18,7 62,7 62,20 18,32') + poly('18,36 38,30 33,54 18,58') + poly('42,29 62,23 62,48 37,53') + poly('18,62 62,52 62,73 18,73') + '<path class="sfx" d="M44 64l4-7 1 5 5-4-2 7"/>' },
    { id: 'splash', name: 'Splash Pages', reads: 'Full-page art', tip: 'One big picture fills the page, with a few small panels over it.',
      art: PAGE + box(18, 7, 44, 66) + '<g class="over">' + box(21, 52, 14, 17) + box(38, 58, 11, 11) + '</g>' + bubble(50, 16, 7, 5, 45, 27) },
    { id: 'strip', name: 'Short Strip', reads: 'Three or four panels', tip: 'A quick joke or scene in one row or column of equal panels.',
      art: '<rect class="pg" x="4" y="24" width="72" height="32" rx="3"/>' + box(8, 28, 14, 24) + box(25, 28, 14, 24) + box(42, 28, 14, 24) + box(59, 28, 13, 24) + bubble(32, 34, 5, 3.5, 30, 42) },
    { id: 'manhwa', name: 'Long Scroll', reads: 'One long scroll (webtoon style)', tip: 'Made for phones: one tall strip with space between panels for pacing.',
      art: LONG + box(27, -4, 26, 18) + box(27, 22, 20, 15) + box(24, 46, 32, 20) + box(33, 73, 20, 20) + bubble(50, 41, 6, 4, 46, 50) },
    { id: 'cinema', name: 'Cinematic Scroll', reads: 'One long scroll, edge to edge', tip: 'A long scroll where art runs off both edges and fades from scene to scene.',
      art: '<defs><linearGradient id="fmt-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".75"/><stop offset=".5" stop-color="currentColor" stop-opacity=".12"/><stop offset="1" stop-color="currentColor" stop-opacity=".75"/></linearGradient></defs>' + LONG + '<rect class="fade" x="24" y="-6" width="32" height="92" fill="url(#fmt-fade)"/>' + bubble(33, 40, 6, 4, 37, 49) + '<path class="sfx" d="M44 22l6-4-1 5 5-1-5 6"/>' },
    { id: 'mixed', name: 'Mixed', reads: 'Scroll with page layouts inside', tip: 'A scroll that also uses grouped panels, like a page, where the scene needs it.',
      art: LONG + box(27, -4, 26, 16) + box(27, 18, 12, 16) + box(42, 18, 11, 16) + poly('27,40 53,36 53,54 27,58') + box(24, 64, 32, 18) }
  ];
  const by = new Map(ST.FORMATS.map(f => [f.id, f]));
  ST.formatName = id => by.get(id)?.name || String(id || '').replace(/^own:/, '');
  const art = f => { const s = el('span.fmt-art', { 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 80 80">${f.art}</svg>`; return s; };   // fixed drawings above, never anything typed by a person

  // pick one (a work) or several (a creator profile), or type your own; .value is an id or a list of ids ('own:Name' for your own)
  ST.formatPicker = function (value, many = false, reads = 'pages') {
    const name = 'fmt' + Math.random().toString(36).slice(2, 7), list = many ? value || [] : [value];
    const PENCIL = '<rect class="pg" x="14" y="3" width="52" height="74" rx="3"/><path class="sfx" d="M28 54l3-11 20-20 8 8-20 20zM47 27l8 8"/>';
    const card = (id, label, sub, f, tip) => el('label.fmt', { title: tip || '' }, el('input', { type: many ? 'checkbox' : 'radio', name, value: id, checked: list.includes(id), 'aria-label': label + (sub ? ', ' + sub : '') }), art(f), el('span.fmt-t', el('b', { text: label }), el('small', { text: sub })));
    const box = el('div.fmts', { role: many ? 'group' : 'radiogroup', 'aria-label': many ? 'Formats you make' : 'Format' }, ST.FORMATS.map(f => card(f.id, f.name, f.reads, f, f.tip)));
    const mine = [], addMine = id => { if (mine.some(m => m.value === id)) return; const c = card(id, ST.formatName(id), 'Your own', { art: PENCIL }); box.append(c); mine.push(c.querySelector('input')); return c; };
    for (const id of list) if (String(id).startsWith('own:')) addMine(id);
    const type = el('input.txt', { type: 'text', maxLength: 30, placeholder: many ? 'Type another format' : 'Type your own format', 'aria-label': 'Your own format' });
    let way = reads === 'scroll' ? 'scroll' : 'pages';
    const how = many ? null : K.segmented([['pages', 'Read as pages'], ['scroll', 'Read as a scroll']], way, v => { way = v; changed(); });
    const changed = () => box.closest('form')?.dispatchEvent(new Event('input', { bubbles: true }));
    const add = () => {
      const t = type.value.replace(/\s+/g, ' ').trim(); if (!t) { type.focus(); return; }
      const known = ST.FORMATS.find(f => f.name.toLowerCase() === t.toLowerCase()), id = known ? known.id : 'own:' + t;
      if (!many) for (const m of mine.splice(0)) m.closest('.fmt').remove();   // a work has one
      if (!known) addMine(id);
      const i = [...box.querySelectorAll('input')].find(x => x.value === id) || mine.find(m => m.value.toLowerCase() === id.toLowerCase()); if (i) i.checked = true;
      type.value = ''; paint(); changed();
    };
    type.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    const btn = el('button.btn', { type: 'button', onclick: add }, K.icon('plus'), 'Add'), row = el('div.fmt-own', type, btn), all = el('div', box, row, how ? el('div.fmt-how', how) : null);
    const paint = () => { if (how) how.parentNode.hidden = !all.value.startsWith('own:'); };
    Object.defineProperty(all, 'value', { get: () => { const on = [...box.querySelectorAll('input:checked')].map(i => i.value); return many ? on : on[0] || ''; } });
    Object.defineProperty(all, 'reads', { get: () => way });
    box.addEventListener('change', paint); paint();
    return all;
  };
})();
