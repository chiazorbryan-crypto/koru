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
      el('p.muted.fine', { text: 'The last three come from accounts that were used and are still signed in. A creator who also reads is in Readers too.' }),
      use(d));
  };
  // how Koru is used: day totals sent by Readers (koru-api/src/active.js), never who
  const NAMES = { library: 'Library', explore: 'Explore', search: 'Search', series: 'Series pages', read: 'Reading', together: 'Read Together', chat: 'Chat', music: 'Music', downloads: 'Downloads', wallet: 'Wallet and shop', stats: 'Stats', wrapped: 'Wrapped', creators: 'Creators', settings: 'Settings' };
  function use(d) {
    const days = filled((d.use || []).map(x => ({ ...x, windows: 0, android: 0, n: 0 })), 'day').map(x => ({ ...((d.use || []).find(y => y.key === x.key) || {}), key: x.key }));
    const sum = k => days.reduce((n, x) => n + (x[k] || 0), 0), last = days.slice(0, -1);   // today isn't finished
    const reported = last.reduce((n, x) => n + (x.reported || 0), 0), readers = last.reduce((n, x) => n + (x.readers || 0), 0);
    const per = (a, b, f = 1) => b ? Math.round(a / b * f * 10) / 10 : 0;
    const opens = Object.fromEntries((d.readers.days || []).map(x => [x.key, x.n])), newN = sum('new'), openN = last.reduce((n, x) => n + (opens[x.key] || 0), 0);
    const series = k => days.map(x => ({ key: x.key, n: x[k] || 0, windows: 0, android: 0 }));
    const pick = select([['new', 'New readers'], ['signups', 'Sign-ups'], ['minutes', 'Minutes read'], ['chapters', 'Chapters finished'], ['crashes', 'Errors']], 'new', { 'aria-label': 'Show', onchange: () => draw() });
    const hold = el('div'), draw = () => hold.replaceChildren(bars(series(pick.value))); draw();
    const pages = Object.entries(last.reduce((o, x) => { for (const [p, n] of Object.entries(x.use || {})) o[p] = (o[p] || 0) + n; return o; }, {})).sort((a, b) => b[1] - a[1]);
    return el('div', el('h2.gap', { text: 'How Koru is used (last 30 days)' }),
      el('div.panels',
        tile('New readers', newN, 'Readers opened for the first time'), tile('Sign-ups', sum('signups'), 'new accounts'),
        tile('Returning', openN ? Math.max(0, Math.round((1 - last.reduce((n, x) => n + (x.new || 0), 0) / openN) * 100)) : 0, '% of daily opens that weren\'t new'),
        tile('Reading a day', per(sum('minutes'), readers), 'minutes per reader who read'),
        tile('Chapters a day', per(sum('chapters'), readers), 'per reader who read'), tile('Reading sessions', per(sum('sessions'), readers), 'a day, per reader who read'),
        tile('Errors', per(sum('crashes'), reported, 100), 'per 100 Reader-days'), tile('Reader-days counted', reported, 'Readers that sent a day\'s totals'),
        el('div.panel.glass', el('div.head', el('h2', { text: 'Day by day' }), pick), hold),
        el('div.panel.glass', el('div.head', el('h2', { text: 'Pages people open' })), pages.length ? el('ul.list', pages.map(([p, n]) => el('li', el('span.grow', { text: NAMES[p] || p }), el('span.muted.fine', { text: per(n, reported, 100) + '% of Reader-days' })))) : el('p.muted', { text: 'Nothing counted yet. Readers send a day\'s totals the day after.' })),
        el('p.muted.fine', { text: 'Readers from 1.9.3 send one finished day\'s totals: minutes read, chapters finished, times the reader was opened, errors and which pages were opened. Only the totals are kept; nothing says which Reader or person sent them. "Count me" off, incognito and the team aren\'t in it.' })));
  }
})();
