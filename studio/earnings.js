// Koru Studio: Earnings. Payments are off, so a creator's real figures are all zero and nothing is stored or sent.
// "Example figures" is worked out in this page from made-up sales, so the layout and the sums can be checked; it's
// always marked as an example and never mixes with real figures.
// All money is whole cents in USD.
'use strict';
(function () {
  const { el, icon } = K, DAY = 864e5;
  const usd = c => (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // one sale -> what each side gets. Only refunds, chargebacks, processing fees and transaction taxes come off first.
  // The creator's share is rounded to the cent and Koru gets the rest, so the two always add up to the net.
  function split(s, share = 60) {
    const net = s.gross - (s.refund || 0) - (s.chargeback || 0) - (s.fee || 0) - (s.tax || 0);
    const creator = Math.round(net * share / 100);
    return { ...s, net, share, creator, koru: net - creator };
  }
  // pending (inside the refund window) -> approved -> paid. Nothing pending counts as withdrawable.
  function summary(sales, payouts) {
    const sum = f => sales.filter(f).reduce((t, s) => t + s.creator, 0), paid = payouts.filter(p => p.status === 'paid').reduce((t, p) => t + p.amount, 0), sent = payouts.filter(p => p.status === 'processing').reduce((t, p) => t + p.amount, 0);
    const approved = sum(s => s.state === 'approved');
    return { eligible: approved + sum(s => s.state === 'pending'), pending: sum(s => s.state === 'pending'), approved, paid, processing: sent, available: approved - paid - sent };
  }
  // about a year of made-up sales, the same every time
  function example(titles) {
    const t = titles.length ? titles.slice(0, 4) : ['Example work A', 'Example work B', 'Example work C'], now = Date.now();
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const PRICE = [299, 499, 499, 799, 1299, 2499], sales = [];
    for (let d = 364, i = 0; d >= 0; d--) {
      const n = rnd() < .28 + (364 - d) / 700 ? (rnd() < .2 ? 2 : 1) : 0;
      for (let k = 0; k < n; k++, i++) {
        const gross = PRICE[Math.floor(rnd() * PRICE.length)], bad = rnd(), refund = bad < .03 ? gross : 0, chargeback = bad > .985 ? gross : 0, fee = refund || chargeback ? 0 : Math.round(gross * .029) + 30, tax = !refund && !chargeback && rnd() < .25 ? Math.round(gross * .075) : 0;
        sales.push(split({ id: 'EX-' + (1000 + i), work: t[Math.floor(rnd() ** 1.7 * t.length)], at: now - d * DAY - Math.floor(rnd() * 6e7), gross, refund, chargeback, fee, tax, state: d < 14 ? 'pending' : 'approved' }));
      }
    }
    const payouts = [300, 240, 180, 120, 60].map((d, i) => ({ id: 'EX-P' + (i + 1), at: now - d * DAY, amount: 0, status: 'paid' })); let gone = 0;
    for (const p of payouts) { const due = sales.filter(x => x.at < p.at - 14 * DAY && x.state === 'approved').reduce((z, x) => z + x.creator, 0); p.amount = Math.max(0, due - gone); gone += p.amount; }
    return { sales: sales.sort((x, y) => y.at - x.at), payouts: payouts.filter(p => p.amount).reverse() };
  }
  // ---------- the portfolio's sums (tested) ----------
  const RANGES = [['1W', 7], ['1M', 30], ['3M', 90], ['YTD', 0], ['1Y', 365], ['ALL', -1]];
  function since(range, sales, now = Date.now()) {
    if (range === 'YTD') return new Date(new Date(now).getFullYear(), 0, 1).getTime();
    const d = RANGES.find(r => r[0] === range)?.[1]; if (d > 0) return now - d * DAY;
    return sales.length ? Math.min(...sales.map(s => s.at)) : now - 30 * DAY;
  }
  // your share, added up over time, and what this period brought against the one before
  function portfolio(sales, range, now = Date.now()) {
    const from = since(range, sales, now), total = sales.reduce((t, s) => t + s.creator, 0), inside = sales.filter(s => s.at >= from), gain = inside.reduce((t, s) => t + s.creator, 0), span = now - from;
    const prev = range === 'ALL' ? null : sales.filter(s => s.at >= from - span && s.at < from).reduce((t, s) => t + s.creator, 0);
    const days = Math.max(2, Math.min(366, Math.ceil(span / DAY) + 1)), step = span / (days - 1), points = [], byTime = [...sales].sort((x, y) => x.at - y.at);
    let i = 0, sum = 0;
    for (let k = 0; k < days; k++) { const t = k === days - 1 ? now : from + k * step; while (i < byTime.length && byTime[i].at <= t) sum += byTime[i++].creator; points.push({ label: new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: span > 300 * DAY ? 'numeric' : undefined }), v: sum }); }
    const works = new Map(); for (const s of sales) { const w = works.get(s.work) || { work: s.work, n: 0, gross: 0, creator: 0, now: 0, before: 0, line: [] }; w.n++; w.gross += s.gross; w.creator += s.creator; if (s.at >= from) w.now += s.creator; else if (s.at >= from - span) w.before += s.creator; works.set(s.work, w); }
    for (const w of works.values()) { let z = 0; const mine = byTime.filter(x => x.work === w.work && x.at >= from); w.line = [0, ...mine.map(x => z += x.creator)]; }
    return { total, gain, prev, change: prev ? Math.round((gain - prev) / prev * 1000) / 10 : null, points, works: [...works.values()].sort((x, y) => y.creator - x.creator) };
  }
  // up to three works and the rest; whole percents that add up to 100
  function shares(works) {
    const sum = works.reduce((t, w) => t + w.creator, 0); if (!sum) return [];
    const top = works.slice(0, 3).map(w => ({ name: w.work, v: w.creator })), rest = works.slice(3).reduce((t, w) => t + w.creator, 0); if (rest) top.push({ name: 'Other works', v: rest, other: true });
    const raw = top.map(x => x.v / sum * 1000), fl = raw.map(Math.floor); let left = 1000 - fl.reduce((x, y) => x + y, 0);
    raw.map((x, i) => [x - fl[i], i]).sort((x, y) => y[0] - x[0]).forEach(([, i]) => { if (left > 0) { fl[i]++; left--; } });
    return top.map((x, i) => ({ ...x, pct: fl[i] / 10 }));
  }
  const csv = rows => rows.map(r => r.map(x => { const t = String(x); return '"' + (/^[=+@]/.test(t) ? "'" + t : t).replace(/"/g, '""') + '"'; }).join(',')).join('\r\n');

  const NS = 'http://www.w3.org/2000/svg', sv = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
  // a ring in parts, with 2px of space between them
  function donut(parts, total) {
    const svg = sv('svg', { viewBox: '0 0 220 220', class: 'donut', role: 'img', 'aria-label': parts.length ? parts.map(p => `${p.name} ${p.pct}%`).join(', ') : 'Nothing earned yet' }), R = 84, C = 2 * Math.PI * R;
    svg.append(sv('circle', { cx: 110, cy: 110, r: R, class: 'donut-bg' })); let at = 0;
    parts.forEach((p, i) => { const len = p.pct / 100 * C, gap = parts.length > 1 ? 3 : 0, c = sv('circle', { cx: 110, cy: 110, r: R, class: 'donut-p ' + (p.other ? 'co' : 'c' + (i + 1)), 'stroke-dasharray': `${Math.max(.5, len - gap)} ${C}`, 'stroke-dashoffset': -at, transform: 'rotate(-90 110 110)' }); const t = sv('title', {}); t.textContent = `${p.name}: ${usd(p.v)} (${p.pct}%)`; c.append(t); svg.append(c); at += len; });
    return el('div.donut-box', svg, el('div.donut-mid', el('b', { text: parts.length ? '100%' : '0%' }), el('span.muted', { text: parts.length ? 'of your share' : 'nothing yet' })));
  }
  function spark(line) {
    const max = Math.max(1, ...line), n = Math.max(1, line.length - 1), svg = sv('svg', { viewBox: '0 0 100 30', class: 'spark', 'aria-hidden': 'true', preserveAspectRatio: 'none' });
    svg.append(sv('path', { d: line.map((v, i) => `${i ? 'L' : 'M'}${(i / n * 100).toFixed(1)} ${(27 - v / max * 24).toFixed(1)}`).join('') || 'M0 27L100 27' })); return svg;
  }
  const signed = c => (c >= 0 ? '+' : '-') + usd(Math.abs(c));
  const delta = (now, before) => { if (!before) return now ? el('span.delta.ok', { text: 'new' }) : el('span.muted', { text: 'none' }); const p = Math.round((now - before) / before * 1000) / 10; return el('span.delta' + (p > 0 ? '.ok' : p < 0 ? '.bad' : ''), { text: (p > 0 ? '+' : '') + p + '%' }); };
  let demo = false, range = 'ALL', allSales = false;
  const page = async () => {   // not in the menu: Earnings is locked (locked.js)
    const { series } = await ST.get('/series'), d = demo ? example(series.map(s => s.title)) : { sales: [], payouts: [] }, m = summary(d.sales, d.payouts);
    const table = (heads, rows, empty, cls = '') => rows.length ? el('div.tablewrap', el('table.money' + cls, el('thead', el('tr', heads.map(h => el('th', { scope: 'col', text: h })))), el('tbody', rows.map(r => el('tr', r.map(c => el('td', c instanceof Node ? c : String(c))))))) ) : el('p.muted', { text: empty });
    const statement = () => {
      const rows = [['EXAMPLE FIGURES, NOT REAL MONEY'], ['Id', 'Date', 'Work', 'Gross', 'Refund', 'Chargeback', 'Processing fee', 'Transaction tax', 'Net', 'Creator %', 'Creator', 'Koru', 'State'], ...d.sales.map(s => [s.id, new Date(s.at).toISOString().slice(0, 10), s.work, ...[s.gross, s.refund, s.chargeback, s.fee, s.tax, s.net].map(c => (c / 100).toFixed(2)), s.share, (s.creator / 100).toFixed(2), (s.koru / 100).toFixed(2), s.state])];
      const a = el('a', { href: URL.createObjectURL(new Blob([csv(rows)], { type: 'text/csv' })), download: 'koru-earnings-EXAMPLE.csv' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    const body = el('div');
    const draw = () => {
      const p = portfolio(d.sales, range), parts = shares(p.works), byTitle = new Map(series.map(s => [s.title, s])), words = { '1W': 'this week', '1M': 'this month', '3M': 'in 3 months', YTD: 'this year', '1Y': 'in a year', ALL: 'since you started' }[range];
      const face = w => { const x = byTitle.get(w.work), b = el('span.hold-c', w.work[0]); if (x?.cover) { b.textContent = ''; b.append(ST.img(x.cover, '')); } return b; };
      const card = (label, cents, sub, cls = '') => el('div.mini' + cls, el('div.cap', { text: label }), el('div.num', { text: usd(cents) }), el('div.fine.muted', { text: sub }));
      const rows = allSales ? d.sales : d.sales.slice(0, 8), axis = v => v >= 1e6 ? '$' + (v / 1e5).toFixed(0) + 'K' : '$' + Math.round(v / 100).toLocaleString('en-US');
      body.replaceChildren(
        demo ? el('p.note.draft', { text: 'EXAMPLE. Made-up sales to show how this page works. Nobody earned or was paid any of this.' }) : el('p.note', { text: 'Payments are off. Nothing has been sold, so nothing is owed or paid. Real figures appear here only after payments are approved and switched on.' }),
        el('section.panel.glass.port',
          el('div.port-l', el('div.cap.acc', { text: 'Total earnings' }), el('div.num.port-n', { text: usd(p.total) }), el('div.port-g' + (p.gain > 0 ? '.ok' : ''), { text: p.gain ? `${signed(p.gain)}${p.change != null ? ` (${p.change > 0 ? '+' : ''}${p.change}%)` : ''} ${p.change != null && p.change < 0 ? '↘' : '↗'}` : 'No change' }), el('div.muted', { text: words + (p.change != null ? ', against the time before' : '') }), el('p.fine.muted', { text: 'Your share, pending and approved.' })),
          el('div.port-r', ST.chart(p.points, 'Earnings', { fmt: usd, money: true, axis, cls: p.gain > 0 ? 'up' : 'flat' }), el('div.ranges', { role: 'group', 'aria-label': 'Period' }, RANGES.map(([r]) => el('button' + (r === range ? '.on' : ''), { type: 'button', 'aria-pressed': String(r === range), onclick: () => { range = r; draw(); } }, r))))),
        el('div.minis', card('Pending', m.pending, 'inside the refund period'), card('Approved', m.approved, 'past the refund period'), card('Available', m.available, 'approved and not paid yet', '.hot'), card('Paid', m.paid, 'confirmed by the provider')),
        el('div.panels',
          el('section.panel.glass.s7', el('div.cap.acc', { text: 'Where it comes from' }), el('div.alloc', donut(parts, p.total), el('div.alloc-l', parts.length ? parts.map((x, i) => el('div.alloc-r', el('i.dot.' + (x.other ? 'co' : 'c' + (i + 1))), el('span.grow', { text: x.name }), el('span.alloc-v', el('b', { text: x.pct.toFixed(1) + '%' }), el('small.muted', { text: usd(x.v) })))) : el('p.muted', { text: 'Your works show up here once something is sold.' }), el('div.alloc-r.sum', el('span.grow', { text: 'Total' }), el('span.alloc-v', el('b', { text: parts.length ? '100%' : '0%' }), el('small', { text: usd(p.total) })))))),
          el('section.panel.glass.s5', el('div.cap.acc', { text: 'Payouts' }), d.payouts.length ? el('ul.list', d.payouts.map(x => el('li', el('span.grow', el('b', { text: usd(x.amount) }), el('small.muted', { text: ST.when(x.at) })), ST.tag(['Paid', 'ok'])))) : el('p.muted', { text: 'No payouts yet.' }), el('p.muted.fine', { text: 'There\'s no payout button: payouts are on hold, and no bank details are collected.' })),
          el('section.panel.glass', el('div.cap.acc', { text: 'Your works' }), p.works.length ? el('div.tablewrap', el('table.money.hold', el('thead', el('tr', ['Work', 'Sales', 'Gross', 'Trend', 'Your share', 'Change'].map(h => el('th', { scope: 'col', text: h })))),
            el('tbody', p.works.map(w => el('tr', el('td', el('div.hold-w', face(w), el('span', el('b', { text: w.work }), el('small.muted', { text: ST.formatName(byTitle.get(w.work)?.format) || 'Example' })))), el('td', String(w.n)), el('td', usd(w.gross)), el('td', spark(w.line)), el('td', el('b', { text: usd(w.creator) })), el('td', range === 'ALL' ? el('span.muted', { text: 'all time' }) : delta(w.now, w.before))))),
            el('tfoot', el('tr', el('td.cap.acc', { text: 'Total' }), el('td', String(d.sales.length)), el('td', usd(d.sales.reduce((t, x) => t + x.gross, 0))), el('td'), el('td', el('b', { text: usd(p.total) })), el('td', range === 'ALL' ? '' : el('span.delta' + (p.gain > 0 ? '.ok' : ''), { text: signed(p.gain) })))))) : el('p.muted', { text: 'No sales yet.' })),
          el('section.panel.glass', el('div.dash-head', el('div.cap.acc', { text: 'Transactions' }), d.sales.length > 8 ? el('button.btn.small', { type: 'button', onclick: () => { allSales = !allSales; draw(); } }, allSales ? 'Show fewer' : `View all ${d.sales.length}`) : null),
            table(['Date', 'Work', 'Gross', 'Refund', 'Chargeback', 'Fee', 'Tax', 'Net', 'Share', 'You', 'Koru', ''], rows.map(x => [ST.when(x.at), x.work, usd(x.gross), usd(x.refund), usd(x.chargeback), usd(x.fee), usd(x.tax), usd(x.net), x.share + '%', usd(x.creator), usd(x.koru), ST.tag(x.state === 'pending' ? ['Pending', 'warn'] : ['Approved', 'ok'])]), 'No transactions yet.'),
            el('p.muted.fine', { text: 'Net = gross minus refunds, chargebacks, processing fees and transaction taxes. Nothing else comes off. Your share is 60% of net for independent publishing, unless your signed agreement says otherwise.' }),
            el('details', el('summary.muted.fine', { text: 'How it works' }), el('ul.plain', ['Tips, sponsorships, Originals, Market sales, events and licences each have their own terms. The 60/40 split doesn\'t apply to them.', 'Pending money can still be refunded, so it isn\'t withdrawable.', 'A payout counts as paid only when the payment provider confirms it.', 'Nothing here is a promise of income.'].map(x => el('li', { text: x })))))));
    };
    draw();
    return [ST.ui.head('Earnings', 'Overview of what your works earn. All amounts in US dollars.', el('button.btn' + (demo ? '.on' : ''), { type: 'button', 'aria-pressed': String(demo), onclick: () => { demo = !demo; allSales = false; ST.render(); } }, icon(demo ? 'eyeoff' : 'eye'), demo ? 'Back to my real figures' : 'Show example figures'), demo ? el('button.btn', { type: 'button', onclick: statement }, icon('download'), 'Example statement') : null, el('span.port-ic', { 'aria-hidden': 'true' }, icon('chart'))), body];
  };
  ST.earnings = { page, split, summary, example, usd, portfolio, shares, since };
})();
