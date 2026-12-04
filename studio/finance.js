// Koru Studio: the finance team's Payments page (koru-api finance.js). Card payments, the nightly check, refunds and
// logged Koin corrections. Only the finance role and leads see it; the server checks every request again.
'use strict';
(function () {
  const { el, act, field, toast, when } = ST, { val, select, sure } = ST.ui;
  const api = (p, body) => ST.api('/koins/staff/' + p, body ? { method: 'POST', body } : undefined);
  const naira = kobo => '₦' + (Number(kobo || 0) / 100).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const STATUS = { pending: ['Waiting', 'warn'], paid: ['Paid', 'ok'], failed: ['Failed', ''], refunded: ['Taken back', 'bad'] };

  const F = { q: '', status: '' };   // what the list is filtered by (kept while Studio is open)
  ST.teamPayments = async () => {
    const d = await api('payments?' + new URLSearchParams(F));
    const search = val(F.q, { placeholder: 'Payment reference or Koru ID', 'aria-label': 'Search payments' });
    const status = select([['', 'All'], ['pending', 'Waiting'], ['paid', 'Paid'], ['failed', 'Failed'], ['refunded', 'Taken back']], F.status, { 'aria-label': 'Status' });
    const go = () => { F.q = search.value.trim(); F.status = status.value; ST.render(); };
    search.onkeydown = e => { if (e.key === 'Enter') go(); };
    const last = d.checks[0];
    const row = p => el('li.fin-row',
      el('div.grow', el('b', { text: `${p.koins} Koins · ${naira(p.amount)}` }), el('small.muted', { text: `${p.reference} · ${p.koru_id || '?'} · ${when(p.created)}${p.mode === 'test' ? ' · test' : ''}` })),
      ST.tag(STATUS[p.status]),
      p.status === 'pending' ? act('Check with Paystack', async () => { const r = await api('settle', { reference: p.reference }); toast(r.paid ? 'Paid: Koins added' : 'Paystack says: ' + (r.status || 'still waiting')); ST.render(); }) : null,
      p.status === 'paid' ? sure('Refunded: take Koins back', async () => { const r = await api('refund', { reference: p.reference }); toast(`${r.taken ?? 0} Koins taken back` + (r.short ? `, ${r.short} were already spent` : ''), r.short ? 'error' : 'ok'); ST.render(); }) : null);
    // a correction
    const to = val('', { placeholder: 'KR-XXXX-XXXX' }), amount = el('input.txt', { type: 'number', step: 1, placeholder: '+50 or -50' }), note = val('', { maxLength: 200 });
    const pot = select([['promo', 'Free Koins'], ['earned', 'Earned Koins'], ['bought', 'Bought Koins']], 'promo');
    const fix = ST.form([field('Koru ID', to), field('Which Koins', pot), field('How many', amount, 'Plus adds, minus takes away.'), field('Why', note, 'Kept for good in their records and the audit log.')],
      async () => { const r = await api('correction', { to: to.value.trim(), pot: pot.value, amount: Number(amount.value), note: note.value }); ST.dirty = false; return `Done: they have ${r.wallet.balance.toLocaleString()} Koins now`; }, 'Make the correction');
    return el('div.panels',
      el('div.panel.glass.s3', el('p.muted', { text: 'Paid by card (live)' }), el('div.num', { text: String(d.live.n) }), el('p.muted.fine', { text: `${d.live.koins.toLocaleString()} Koins · ${naira(d.live.amount)}` })),
      el('div.panel.glass.s3', el('p.muted', { text: 'Last check' }), el('div.num', { text: last ? (last.ok ? 'OK' : 'Mismatch') : '—' }), el('p.muted.fine', { text: last ? `${when(last.at)} · ${last.settled || 0} settled, ${last.found || 0} found` + (last.mismatch ? ` · payments ${last.mismatch.payments} vs ledger ${last.mismatch.ledger}` : '') : 'Runs every night.' })),
      el('div.panel.glass.s6', el('p.muted', { text: 'Check now' }), el('p.muted.fine', { text: 'Asks Paystack about waiting payments, finds any it confirmed that Koru missed, and adds up bought Koins against the ledger.' }),
        act('Run the check', async () => { const r = await api('check', {}); toast(r.mismatch ? 'Mismatch: see Last check' : `OK: ${r.settled} settled, ${r.found} found`, r.mismatch ? 'error' : 'ok'); ST.render(); })),
      d.problems.length ? el('div.panel.glass', el('h2', { text: 'Needs a look' }), el('ul.list', d.problems.map(x => el('li', el('span.grow', { text: x.short ? `${x.reference}: refunded, ${x.short} Koins were already spent` : `${x.reference}: the payment didn't match (paid ${x.paid} ${x.currency || ''}, expected ${x.expected})` }), el('span.muted.fine', { text: when(x.at) }))))) : null,
      el('div.panel.glass', el('h2', { text: 'Payments' }), el('div.row.fin-find', search, status, el('button.btn', { type: 'button', onclick: go }, 'Find')),
        d.payments.length ? el('ul.list.fin-list', d.payments.map(row)) : el('p.muted', { text: 'No payments here.' })),
      el('div.panel.glass.s8', el('h2', { text: 'Correct a wallet' }), fix));
  };
})();
