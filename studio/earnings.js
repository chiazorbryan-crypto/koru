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
  function example(titles) {
    const t = titles.length ? titles.slice(0, 3) : ['Example work A', 'Example work B'], now = Date.now();
    const raw = [[499, 0, 0, 29, 0, 3], [499, 0, 0, 29, 38, 9], [1299, 0, 0, 52, 0, 21], [499, 499, 0, 0, 0, 25], [2499, 0, 0, 87, 190, 41], [799, 0, 0, 37, 0, 48], [1299, 0, 0, 52, 97, 60], [999, 0, 999, 44, 0, 66], [2499, 0, 0, 87, 0, 80]];
    const sales = raw.map(([gross, refund, chargeback, fee, tax, d], i) => split({ id: 'EX-' + (1000 + i), work: t[i % t.length], at: now - d * DAY, gross, refund, chargeback, fee, tax, state: d < 14 ? 'pending' : 'approved' }));
    const first = sales.filter(s => s.at < now - 45 * DAY).reduce((x, s) => x + s.creator, 0);
    return { sales, payouts: [{ id: 'EX-P1', at: now - 30 * DAY, amount: Math.round(first / 2), status: 'paid' }] };
  }
  const csv = rows => rows.map(r => r.map(x => { const t = String(x); return '"' + (/^[=+@]/.test(t) ? "'" + t : t).replace(/"/g, '""') + '"'; }).join(',')).join('\r\n');

  let demo = false;
  ST.pages.earnings = async () => {
    const { series } = await ST.get('/series'), d = demo ? example(series.map(s => s.title)) : { sales: [], payouts: [] }, m = summary(d.sales, d.payouts);
    const tile = (label, cents, sub) => el('div.panel.glass.s3', el('div.muted', { text: label }), el('div.num', { text: usd(cents) }), el('div.muted.fine', { text: sub }));
    const table = (heads, rows, empty) => rows.length ? el('div.tablewrap', el('table.money', el('thead', el('tr', heads.map(h => el('th', { scope: 'col', text: h })))), el('tbody', rows.map(r => el('tr', r.map(c => el('td', c instanceof Node ? c : String(c)))))))) : el('p.muted', { text: empty });
    const by = new Map(); for (const s of d.sales) { const o = by.get(s.work) || { n: 0, gross: 0, net: 0, creator: 0 }; o.n++; o.gross += s.gross; o.net += s.net; o.creator += s.creator; by.set(s.work, o); }
    const statement = () => {
      const rows = [['EXAMPLE FIGURES, NOT REAL MONEY'], ['Id', 'Date', 'Work', 'Gross', 'Refund', 'Chargeback', 'Processing fee', 'Transaction tax', 'Net', 'Creator %', 'Creator', 'Koru', 'State'], ...d.sales.map(s => [s.id, new Date(s.at).toISOString().slice(0, 10), s.work, ...[s.gross, s.refund, s.chargeback, s.fee, s.tax, s.net].map(c => (c / 100).toFixed(2)), s.share, (s.creator / 100).toFixed(2), (s.koru / 100).toFixed(2), s.state])];
      const a = el('a', { href: URL.createObjectURL(new Blob([csv(rows)], { type: 'text/csv' })), download: 'koru-earnings-EXAMPLE.csv' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    return [ST.ui.head('Earnings', 'All amounts in US dollars.', el('button.btn' + (demo ? '.on' : ''), { type: 'button', 'aria-pressed': String(demo), onclick: () => { demo = !demo; ST.render(); } }, icon(demo ? 'eyeoff' : 'eye'), demo ? 'Back to my real figures' : 'Show example figures'), demo ? el('button.btn', { type: 'button', onclick: statement }, icon('download'), 'Example statement') : null),
      demo ? el('p.note.draft', { text: 'EXAMPLE. Made-up sales to show how this page works. Nobody earned or was paid any of this.' }) : el('p.note', { text: 'Payments are off. Nothing has been sold, so nothing is owed or paid. Real figures appear here only after payments are approved and switched on.' }),
      el('div.panels', tile('Eligible earnings', m.eligible, 'your share, pending and approved'), tile('Pending', m.pending, 'still inside the refund period, not withdrawable'), tile('Available', m.available, 'approved and not paid yet'), tile('Paid', m.paid, 'confirmed by the payment provider'),
        el('div.panel.glass', el('h2', { text: 'By work' }), table(['Work', 'Sales', 'Gross', 'Net', 'Your share'], [...by].map(([w, o]) => [w, o.n, usd(o.gross), usd(o.net), usd(o.creator)]), 'No sales yet.')),
        el('div.panel.glass', el('h2', { text: 'Every transaction' }), el('p.muted.fine', { text: 'Net = gross minus refunds, chargebacks, processing fees and transaction taxes. Nothing else comes off. Your share is 60% of net for independent publishing, unless your signed agreement says otherwise.' }),
          table(['Date', 'Work', 'Gross', 'Refund', 'Chargeback', 'Fee', 'Tax', 'Net', 'Share', 'You', 'Koru', ''], d.sales.map(s => [ST.when(s.at), s.work, usd(s.gross), usd(s.refund), usd(s.chargeback), usd(s.fee), usd(s.tax), usd(s.net), s.share + '%', usd(s.creator), usd(s.koru), ST.tag(s.state === 'pending' ? ['Pending', 'warn'] : ['Approved', 'ok'])]), 'No transactions yet.')),
        el('div.panel.glass.s6', el('h2', { text: 'Payouts' }), table(['Date', 'Amount', ''], d.payouts.map(p => [ST.when(p.at), usd(p.amount), ST.tag(['Paid', 'ok'])]), 'No payouts yet.'), el('p.muted.fine', { text: 'There\'s no payout button: payouts are on hold, and no bank details are collected.' })),
        el('div.panel.glass.s6', el('h2', { text: 'How it works' }), el('ul.plain', ['Tips, sponsorships, Originals, Market sales, events and licences each have their own terms. The 60/40 split doesn\'t apply to them.', 'Pending money can still be refunded, so it isn\'t withdrawable.', 'A payout counts as paid only when the payment provider confirms it.', 'Nothing here is a promise of income.'].map(x => el('li', { text: x })))))];
  };
  ST.earnings = { split, summary, example, usd };
})();
