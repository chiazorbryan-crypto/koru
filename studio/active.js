// Koru Studio: how many people use Koru, for team leads. Readers, creators and the team are kept apart. Only numbers come from the server.
'use strict';
(function () {
  const { el, get } = ST, { select } = ST.ui;
  const num = n => n.toLocaleString(), day = k => new Date(k + (k.length === 7 ? '-01' : '') + 'T12:00').toLocaleDateString(undefined, k.length === 7 ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
  const tile = (label, n, sub) => el('div.panel.glass.s3.stat', el('div.muted', { text: label }), el('div.num', { text: num(n) }), el('div.fine.muted', { text: sub || ' ' }));
  const split = x => `Windows ${num(x.windows)} · Android ${num(x.android)}`;
  // the days, weeks or months without anyone are there too, so gaps show
  function filled(list, kind) {
    const by = Object.fromEntries(list.map(x => [x.key, x])), out = [], now = new Date();
    for (let i = { day: 29, week: 11, month: 11 }[kind]; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      if (kind === 'day') d.setUTCDate(d.getUTCDate() - i); else if (kind === 'week') d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7 - 7 * i); else { d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); }
      const k = d.toISOString().slice(0, kind === 'month' ? 7 : 10); out.push(by[k] || { key: k, windows: 0, android: 0, n: 0 });
    }
    return out;
  }
  function bars(list) {
    const top = Math.max(1, ...list.map(x => x.n));
    return el('div', el('div.row', { role: 'img', 'aria-label': list.map(x => day(x.key) + ': ' + x.n).join(', '), style: { alignItems: 'flex-end', gap: '3px', height: '150px', flexWrap: 'nowrap' } },
      list.map(x => el('div', { title: `${day(x.key)}: ${num(x.n)} (${split(x)})`, style: { flex: '1 1 0', minWidth: 0, height: Math.max(x.n ? 4 : 1, x.n / top * 100) + '%', borderRadius: '5px 5px 2px 2px', background: 'var(--accent-solid)', opacity: x.n ? .9 : .25 } }))),
    el('div.row', { style: { justifyContent: 'space-between' } }, el('span.fine.muted', { text: day(list[0].key) }), el('span.fine.muted', { text: 'highest: ' + num(Math.max(...list.map(x => x.n))) }), el('span.fine.muted', { text: day(list.at(-1).key) })));
  }
  ST.teamPeople = async () => {
    const d = await get('/staff/active'), r = d.readers, hold = el('div');
    const pick = select([['day', 'Last 30 days'], ['week', 'Last 12 weeks'], ['month', 'Last 12 months']], 'day', { 'aria-label': 'Show', onchange: () => draw() });
    const draw = () => hold.replaceChildren(bars(filled(r[pick.value + 's'], pick.value))); draw();
    const trio = (x, what) => [tile('Today', x.day, what), tile('7 days', x.week, what), tile('30 days', x.month, what)];
    return el('div', el('h2.gap', { text: 'Readers' }), el('div.panels', tile('Today', r.today.n, split(r.today)), tile('This week', r.week.n, split(r.week)), tile('This month', r.month.n, split(r.month)), tile('A day, on average', r.daily, 'last 30 days'),
      el('div.panel.glass', el('div.head', el('h2', { text: 'Readers who opened Koru' }), pick), hold, el('p.muted.fine', { text: 'Counted without knowing who: each Koru Reader says once a day, week and month that it was opened. Someone with a PC and a phone counts as two. Team members, incognito and people who switched it off aren\'t in it. Days are UTC.' }))),
      el('h2.gap', { text: 'Signed-in readers' }), el('div.panels', trio(d.accounts, 'accounts')), el('h2.gap', { text: 'Creators' }), el('div.panels', trio(d.creators, 'with a creator profile')), el('h2.gap', { text: 'Koru team' }), el('div.panels', trio(d.team, 'not in the numbers above')),
      el('p.muted.fine', { text: 'The last three come from accounts that were used and are still signed in. A creator who also reads is in Readers too.' }));
  };
})();
