// Koru Studio: Dashboard. How your published works are doing: views, readers and who reaches the end, day by day.
// Numbers are totals counted by the server (koru-api/src/stats.js); no single reader is shown or kept.
// "Example figures" are made up in this page, always marked, and never mixed with real ones.
'use strict';
(function () {
  const { el, icon } = K, DAY = 864e5;
  const num = n => Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : Math.abs(n) >= 1e4 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : Math.round(n).toLocaleString('en-US');
  const one = n => n >= 10 || Number.isInteger(n) ? num(n) : n.toFixed(1), pct = (a, b) => b ? Math.round(a / b * 100) + '%' : 'None yet';
  const dayName = d => new Date(d + 'T00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const sum = (list, k) => list.reduce((t, x) => t + (x[k] || 0), 0);
  const state = { days: 28, work: '', metric: 'views', demo: false };
  const METRICS = { views: ['Views', 'Chapters opened. One person counts once per chapter per day.'], readers: ['Readers', 'People who opened at least one chapter that day, counted for each work.'], done: ['Finished', 'Chapters read to the end for the first time.'] };

  // ---------- the sums (tested in test/ui.mjs) ----------
  // one number per day for the whole range, zero on quiet days
  function perDay(d, metric, work) {
    const by = new Map(); for (const r of d.daily) if (!work || r.series_id === work) by.set(r.day, (by.get(r.day) || 0) + (r[metric] || 0));
    const out = [], first = Date.parse(d.from + 'T00:00Z');
    for (let i = 0; i < d.days; i++) { const day = new Date(first + i * DAY).toISOString().slice(0, 10); out.push({ label: dayName(day), from: day, v: by.get(day) || 0 }); }
    return out;
  }
  // long ranges are shown by week, so the line stays readable (the last week may be shorter)
  const weekly = list => { const out = []; for (let i = 0; i < list.length; i += 7) { const w = list.slice(i, i + 7); out.push({ label: w[0].label + ' to ' + w.at(-1).label, short: w[0].label, v: sum(w, 'v'), days: w.length }); } return out; };
  function change(now, before) { if (!before) return now ? ['new', 'ok'] : null; const p = Math.round((now - before) / before * 100); return [p > 0 ? `up ${p}%` : p < 0 ? `down ${-p}%` : 'no change', p > 0 ? 'ok' : p < 0 ? 'bad' : '']; }
  function totals(d, work) {
    const cur = d.daily.filter(x => !work || x.series_id === work), prev = d.prev.filter(x => !work || x.series_id === work);
    return { views: sum(cur, 'views'), readers: sum(cur, 'readers'), done: sum(cur, 'done'), pViews: sum(prev, 'views'), pReaders: sum(prev, 'readers'), pDone: sum(prev, 'done'), ever: sum(d.ever.filter(x => !work || x.series_id === work), 'views') };
  }
  const nice = max => { if (max <= 4) return 4; const p = 10 ** Math.floor(Math.log10(max)); for (const m of [1, 2, 4, 5, 10]) if (m * p >= max) return m * p; return 10 * p; };

  function example(days, works) {
    const names = works.length ? works.slice(0, 3).map(w => ({ ...w })) : [{ id: 'exa', title: 'Example work A', format: 'manhwa' }, { id: 'exb', title: 'Example work B', format: 'manga' }];
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const to = new Date().toISOString().slice(0, 10), first = Date.parse(to + 'T00:00Z') - (days - 1) * DAY, d = { days, from: new Date(first).toISOString().slice(0, 10), to, works: [], daily: [], byChapter: [], prev: [], ever: [] };
    names.forEach((w, k) => {
      const base = [420, 150, 48][k], chs = Array.from({ length: [9, 6, 4][k] }, (_, i) => ({ id: w.id + i, number: i + 1, title: '' }));
      d.works.push({ ...w, status: 'published', live: chs.length, chapters: chs });
      for (let i = 0; i < days; i++) {
        const wave = 1 + .35 * Math.sin(i / 3.5 + k) + (i % 7 === 5 ? .5 : 0) + i / days * .5, views = Math.round(base * wave * (.85 + rnd() * .3));
        d.daily.push({ day: new Date(first + i * DAY).toISOString().slice(0, 10), series_id: w.id, views, readers: Math.round(views * .42), done: Math.round(views * .71) });
      }
      const all = sum(d.daily.filter(x => x.series_id === w.id), 'views'), parts = chs.map((_, i) => .82 ** i), tot = parts.reduce((a, b) => a + b, 0);
      chs.forEach((c, i) => { const v = Math.round(all * parts[i] / tot); d.byChapter.push({ series_id: w.id, chapter_id: c.id, views: v, done: Math.round(v * (.74 - i * .01)) }); });
      d.prev.push({ series_id: w.id, views: Math.round(all * [.86, 1.07, .7][k]), readers: Math.round(all * .42 * [.88, 1.04, .7][k]), done: Math.round(all * .6) });
      d.ever.push({ series_id: w.id, views: Math.round(all * 3.4) });
      (d.likes ||= []).push({ series_id: w.id, n: Math.round(all * .31), fresh: Math.round(all * .09) }); d.subs = { n: Math.round(all * .12) + 40, fresh: Math.round(all * .03) };
    });
    return d;
  }

  // ---------- the chart: one line, with a crosshair you can move by mouse or arrow keys ----------
  // opts: fmt (a number as text), money (top of the axis isn't rounded to counts), cls
  function chart(points, name, opts = {}) {
    const fmt = opts.fmt || (v => v.toLocaleString('en-US')), gid = 'g' + Math.random().toString(36).slice(2, 8);
    const wrap = el('div.ch' + (opts.cls ? '.' + opts.cls : ''), { tabIndex: 0, role: 'img', 'aria-label': `${name}: ${points.map(p => p.label + ' ' + fmt(p.v)).slice(-14).join(', ')}` }), tip = el('div.ch-tip', { hidden: true });
    let at = -1;
    const draw = () => {
      const W = wrap.clientWidth, H = wrap.clientHeight || 260, L = opts.money ? 64 : 46, R = 14, T = 14, B = 28; if (W < 60) return;
      const top = nice(Math.max(...points.map(p => p.v))), n = points.length, x = i => L + (n === 1 ? (W - L - R) / 2 : i * (W - L - R) / (n - 1)), y = v => T + (H - T - B) * (1 - v / top);
      const ns = 'http://www.w3.org/2000/svg', s = (t, a, txt) => { const e = document.createElementNS(ns, t); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; return e; };
      const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
      for (let k = 0; k <= 4; k++) { const v = top * k / 4; svg.append(s('line', { class: 'ch-grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), s('text', { class: 'ch-t', x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, opts.money ? opts.axis(v) : top >= 10000 ? num(v) : v.toLocaleString('en-US'))); }
      const want = Math.max(2, Math.min(n, Math.floor((W - L - R) / 90))), step = Math.max(1, Math.ceil((n - 1) / (want - 1 || 1)));
      for (let i = 0; i < n; i += step) svg.append(s('text', { class: 'ch-t', x: x(i), y: H - 8, 'text-anchor': i === 0 ? 'start' : x(i) > W - R - 30 ? 'end' : 'middle' }, points[i].short || points[i].label));
      const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
      const defs = s('defs', {}), lg = s('linearGradient', { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }); lg.append(s('stop', { offset: 0, class: 'ch-g0' }), s('stop', { offset: 1, class: 'ch-g1' })); defs.append(lg); svg.append(defs);
      svg.append(s('path', { class: 'ch-area', ...(opts.cls ? { style: `fill:url(#${gid});fill-opacity:1` } : {}), d: `${line}L${x(n - 1)} ${y(0)}L${x(0)} ${y(0)}Z` }), s('path', { class: 'ch-line', d: line }));
      const cross = s('line', { class: 'ch-cross', y1: T, y2: H - B, x1: 0, x2: 0, visibility: 'hidden' }), dot = s('circle', { class: 'ch-dot', r: 5, cx: x(n - 1), cy: y(points[n - 1].v) });
      svg.append(cross, dot);
      wrap.replaceChildren(svg, tip);
      const show = i => {
        at = i; const on = i >= 0, p = points[on ? i : n - 1];
        dot.setAttribute('cx', x(on ? i : n - 1)); dot.setAttribute('cy', y(p.v)); cross.setAttribute('visibility', on ? 'visible' : 'hidden'); tip.hidden = !on; if (!on) return;
        cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
        tip.replaceChildren(el('b', { text: fmt(p.v) }), opts.money ? '' : ' ' + name.toLowerCase(), el('div.muted', { text: p.label }));
        const w = tip.offsetWidth; tip.style.left = Math.max(4, Math.min(W - w - 4, x(i) + (x(i) + 14 + w > W ? -w - 14 : 14))) + 'px'; tip.style.top = Math.max(4, y(p.v) - 54) + 'px';
      };
      wrap.onpointermove = e => { const r = wrap.getBoundingClientRect(); show(Math.max(0, Math.min(n - 1, Math.round((e.clientX - r.left - L) / ((W - L - R) / Math.max(1, n - 1)))))); };
      wrap.onpointerleave = wrap.onblur = () => show(-1);
      wrap.onkeydown = e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { e.preventDefault(); show(Math.max(0, Math.min(n - 1, (at < 0 ? n : at) + k))); } else if (e.key === 'Escape') show(-1); };
    };
    new ResizeObserver(draw).observe(wrap);
    return wrap;
  }
  // chapters side by side: where readers stop
  function bars(rows) {
    const max = Math.max(1, ...rows.map(r => r.views));
    return el('div.bars', rows.map(r => el('div.bar-row', { title: `${r.name}: ${r.views.toLocaleString('en-US')} views, ${r.done.toLocaleString('en-US')} finished`, tabIndex: 0 }, el('span.bar-n', { text: r.name }), el('span.bar-track', el('i', { style: { width: r.views ? Math.max(1, r.views / max * 100) + '%' : '0' } })), el('span.bar-v', { text: num(r.views) }), el('span.bar-k.muted', { text: r.keep }))));
  }
  const table = (heads, rows) => el('div.tablewrap', el('table.money', el('thead', el('tr', heads.map(h => el('th', { scope: 'col', text: h })))), el('tbody', rows.map(r => el('tr', r.map(c => el('td', c instanceof Node ? c : String(c))))))));
  const csv = rows => rows.map(r => r.map(x => { const t = String(x); return '"' + (/^[=+@-]/.test(t) ? "'" + t : t).replace(/"/g, '""') + '"'; }).join(',')).join('\r\n');

  // opts: path (where the numbers come from), key (remembers its own range and work), empty, workLink, example (a creator's own page only)
  const states = {};
  ST.dashView = async opts => {
    const state = opts.state || (states[opts.key] ||= { days: 28, work: '', metric: 'views', demo: false });
    let real = await ST.get(opts.path + '?days=' + state.days);
    const tips = opts.mine ? await ST.api('/koins/tips').catch(() => null) : null;   // Koins readers tipped (koru-api tips.js)
    const tipsPanel = () => !tips ? null : el('div.panel.glass.s5.tips-panel', el('h2', { text: 'Tips' }),
      el('p.muted.fine', { text: tips.count ? `${num(tips.koins)} Koins from ${num(tips.count)} ${tips.count === 1 ? 'tip' : 'tips'} (${num(tips.month)} in the last 30 days). They're in your Koru Wallet: free Koins stay free, the rest is earned. Koru keeps 10%.` : 'When readers tip you Koins from your work’s page in Koru Reader, they show up here and in your Koru Wallet.' }),
      tips.tips.length ? el('div.tip-list', ...tips.tips.slice(0, 8).map(x => el('div.tip-row', el('b', { text: '+' + num(x.koins) }), el('div', el('span', { text: (x.from?.name || 'Someone') + ' · ' + (x.workTitle || 'your work') }), x.note ? el('small.muted', { text: '“' + x.note + '”' }) : null), el('small.muted', { text: new Date(x.at).toLocaleDateString() })))) : null);
    const again = async () => { try { real = await ST.get(opts.path + '?days=' + state.days); draw(); } catch (e) { K.toast(e.message, 'error'); } };
    const body = el('div');
    const draw = () => {
      const d = state.demo ? example(state.days, real.works) : real;
      if (state.work && !d.works.some(w => w.id === state.work)) state.work = '';
      const t = totals(d, state.work), live = d.works.filter(w => w.status === 'published'), daily = perDay(d, state.metric, state.work), points = state.days > 90 ? weekly(daily) : daily;
      const tile = (label, value, ch, sub) => el('div.panel.glass.s3.stat', el('div.muted', { text: label }), el('div.num', { text: value }), el('div.fine', ch ? el('span.delta' + (ch[1] ? '.' + ch[1] : ''), ch[1] === 'ok' ? '↑ ' : ch[1] === 'bad' ? '↓ ' : '', ch[0]) : null, el('span.muted', { text: (ch ? ' ' : '') + sub })));
      const vs = `than the ${state.days} days before`, workSel = ST.ui.select([['', opts.mine ? 'All my works' : 'All works'], ...d.works.filter(w => w.status).map(w => [w.id, w.title])], state.work, { 'aria-label': 'Work', onchange: e => { state.work = e.target.value; draw(); } });
      const rows = d.works.filter(w => w.status && (!state.work || w.id === state.work)).map(w => ({ w, t: totals(d, w.id) })).sort((a, b) => b.t.views - a.t.views);
      const likeOf = id => d.likes?.find(x => x.series_id === id), likeSum = rows.reduce((a, r) => a + (likeOf(r.w.id)?.n || 0), 0), likeNew = rows.reduce((a, r) => a + (likeOf(r.w.id)?.fresh || 0), 0);
      const picked = state.work ? d.works.find(w => w.id === state.work) : rows[0]?.w;
      const chRows = (picked?.chapters || []).map(c => { const s = d.byChapter.find(x => x.series_id === picked.id && x.chapter_id === c.id) || { views: 0, done: 0 }; return { name: 'Chapter ' + c.number + (c.title ? ': ' + c.title : ''), views: s.views, done: s.done }; });
      const firstViews = chRows[0]?.views || 0; chRows.forEach((r, i) => { r.keep = i === 0 ? 'first chapter' : firstViews ? Math.round(r.views / firstViews * 100) + '% of the first' : ''; });
      const statement = () => { const a = el('a', { href: URL.createObjectURL(new Blob([csv([...(state.demo ? [['EXAMPLE FIGURES, NOT REAL']] : []), ['Day', 'Work', 'Views', 'Readers', 'Finished'], ...d.daily.filter(x => !state.work || x.series_id === state.work).map(x => [x.day, d.works.find(w => w.id === x.series_id)?.title || '', x.views, x.readers, x.done])])], { type: 'text/csv' })), download: state.demo ? 'koru-dashboard-EXAMPLE.csv' : 'koru-dashboard.csv' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
      body.replaceChildren(
        state.demo ? el('p.note.draft', { text: 'EXAMPLE. Made-up figures to show how this page works. Nobody read any of this.' })
          : !live.length ? el('p.note', { text: opts.empty }) : null,
        el('div.dash-bar', K.segmented([[7, '7 days'], [28, '28 days'], [90, '90 days'], [365, '1 year']], state.days, v => { state.days = v; again(); }), workSel, el('div.sp'),
          el('button.btn', { type: 'button', onclick: statement }, icon('download'), 'Save as a spreadsheet')),
        el('div.panels',
          tile('Views', num(t.views), change(t.views, t.pViews), t.pViews ? vs : 'chapters opened'),
          tile('Readers a day', one(t.readers / state.days), change(t.readers, t.pReaders), t.pReaders ? vs : 'on average'),
          tile('Read to the end', pct(t.done, t.views), null, `${num(t.done)} of ${num(t.views)} views`),
          tile('All-time views', num(t.ever), null, `${live.length} ${live.length === 1 ? 'work' : 'works'} published`),
          ...(d.likes ? [tile('Likes', num(likeSum), likeNew ? ['+' + num(likeNew), 'ok'] : null, likeNew ? `in ${state.days} days` : 'all time'), tile('Subscribers', num(d.subs?.n || 0), d.subs?.fresh ? ['+' + num(d.subs.fresh), 'ok'] : null, d.subs?.fresh ? `in ${state.days} days` : opts.mine ? 'to you' : 'in all')] : []),
          el('div.panel.glass', el('div.dash-head', el('div', el('h2', { text: METRICS[state.metric][0] + (state.days > 90 ? ' per week' : ' per day') }), el('p.muted.fine', { text: METRICS[state.metric][1] })), K.segmented(Object.entries(METRICS).map(([k, [n]]) => [k, n]), state.metric, v => { state.metric = v; draw(); })),
            chart(points, METRICS[state.metric][0]),
            el('details', el('summary.muted.fine', { text: 'Show as a table' }), table([state.days > 90 ? 'Week' : 'Day (UTC)', METRICS[state.metric][0]], [...points].reverse().map(p => [p.label, p.v.toLocaleString('en-US')])))),
          el('div.panel.glass.s7', el('h2', { text: opts.mine ? 'Your works' : 'Works' }), rows.length ? table(['Work', 'Views', '', 'Readers a day', 'To the end', ...(d.likes ? ['Likes'] : []), ''], rows.map(({ w, t: x }) => { const c = change(x.views, x.pViews); return [el('a', { href: state.demo && !real.works.some(s => s.id === w.id) ? '#/dashboard' : opts.workLink(w.id), text: w.title }), num(x.views), c ? el('span.delta' + (c[1] ? '.' + c[1] : ''), { text: c[0] }) : '', one(x.readers / state.days), pct(x.done, x.views), ...(d.likes ? [num(likeOf(w.id)?.n || 0)] : []), ST.tag(ST.PUB[w.status])]; })) : el('p.muted', { text: 'Published works show up here.' })),
          el('div.panel.glass.s5', el('h2', { text: 'Where readers stop' }), el('p.muted.fine', { text: picked ? picked.title + ', views of each chapter in this period.' : 'Views of each chapter, once a work is published.' }), chRows.length ? bars(chRows) : null),
          state.demo ? null : tipsPanel(),
          el('div.panel.glass.s7', el('h2', { text: 'Not counted yet' }), el('p.muted.fine', { text: 'Koru Reader doesn\'t have these for Koru\'s own works yet, so they aren\'t shown as zero.' }), el('div.row', [...(d.likes ? [] : ['Subscribers', 'Likes']), 'Comments', 'Reading time'].map(x => el('span.tag', { text: x }))))),
        el('p.muted.fine.dash-foot', { text: 'Days are UTC. Totals only: Koru doesn\'t keep who read what. Reading again counts as a view, but not as another finish. Every reader counts, also several on one Wi-Fi (up to 40 a day from one network). Incognito isn\'t counted.' }));
    };
    draw();
    return body;
  };
  ST.dashTable = table;
  ST.pages.dashboard = async () => [
    ST.ui.head('Dashboard', 'How your published works are doing.', null),
    await ST.dashView({ path: '/dashboard', state, mine: true, empty: 'None of your works are published yet, so there\'s nothing to count. Counting starts by itself when a work is published.', workLink: id => '#/works/' + id })];
  ST.chart = chart;
  ST.dash = { perDay, weekly, change, totals, nice, example, state, num };
})();
