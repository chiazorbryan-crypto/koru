// Koins (Koru-plans/11-koin-store-and-prices.md): the wallet, its records, the Koin Shop and how Koins show.
// Everything here only asks the server (koru-api koins.js) and shows its answer: balances, prices and what you own
// live there, so a changed app can't give itself Koins. The same account means the same wallet in Reader and Studio.
'use strict';
(function () {
  const { el, icon } = K;
  const T = () => K.together;
  const signedIn = () => !!T()?.signedIn?.();
  K.views ||= {};   // Studio has no page list of its own like the Reader's
  const S = { wallet: null, owned: {}, look: null, records: [], more: true, rates: null, ratesAt: 0, items: null, filter: 'all', loaded: 0 };

  // ---------- the coin ----------
  K.koin = (size = 18, cls = '') => el('img.koin' + cls, { src: K.koinImg || 'img/koin.svg', alt: '', width: size, height: size, draggable: false, 'aria-hidden': 'true' });
  const fmt = n => Number(n || 0).toLocaleString();
  const short = n => { try { return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n); } catch { return fmt(n); } };   // 1.2K, 1B: for the sidebar
  const amountEl = (n, size = 16, sign) => el('span.k-amt', K.koin(size), el('b', { text: (sign && n > 0 ? '+' : '') + fmt(n) }));

  // ---------- what Koins are worth, in the money you pick ----------
  const POPULAR = ['USD', 'NGN', 'EUR', 'GBP', 'CAD', 'AUD', 'GHS', 'KES', 'ZAR', 'INR', 'JPY', 'BRL', 'PHP', 'MXN', 'EGP', 'IDR'];
  const cur = () => K.data.settings.koinCurrency || 'USD';
  async function rates(force) {
    if (S.rates && !force && Date.now() - S.ratesAt < 3600e3) return S.rates;
    try { S.rates = await T().api('/v1/koins/rates'); S.ratesAt = Date.now(); } catch { S.rates ||= { rates: { USD: 1 }, perKoin: 0.1 }; }
    return S.rates;
  }
  function money(koins) {
    const r = S.rates, c = cur(), rate = r?.rates?.[c] ?? (c === 'USD' ? 1 : null);
    if (rate == null) return '';
    const v = Math.abs(koins) * (r?.perKoin || 0.1) * rate;
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: c, currencyDisplay: 'narrowSymbol', maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v); }
    catch { return v.toFixed(2) + ' ' + c; }
  }
  const curName = c => { try { return new Intl.DisplayNames(undefined, { type: 'currency' }).of(c); } catch { return c; } };
  function currencyPick(onChange) {
    const have = Object.keys(S.rates?.rates || { USD: 1 }), rest = have.filter(c => !POPULAR.includes(c)).sort();
    const sel = el('select.k-cur', { title: 'Show the value in', 'aria-label': 'Show the value in', onchange: () => { K.data.settings.koinCurrency = sel.value; K.save('settings'); onChange?.(); } },
      el('optgroup', { label: 'Popular' }, ...POPULAR.filter(c => have.includes(c) || c === 'USD').map(c => el('option', { value: c, text: c + ' · ' + curName(c), selected: c === cur() }))),
      rest.length ? el('optgroup', { label: 'All' }, ...rest.map(c => el('option', { value: c, text: c + ' · ' + curName(c), selected: c === cur() }))) : null);
    return sel;
  }

  // ---------- talking to the server ----------
  async function load() {
    const j = await T().api('/v1/koins/wallet');
    Object.assign(S, { wallet: j.wallet, owned: j.owned || {}, look: j.look, records: j.records || [], more: (j.records || []).length >= 20, loaded: Date.now(), koruId: j.koruId || S.koruId, gifts: j.gifts || S.gifts, welcome: j.welcome || null });
    if (j.bonus) K.toast(`Welcome gift: ${j.bonus} Koins`, 'ok');
    // gifts that came in since you last looked
    const seen = K.data.settings.koinSeen, newest = Math.max(0, ...S.records.map(r => r.at));
    const got = seen ? S.records.filter(r => r.kind === 'gift' && r.amount > 0 && r.at > seen) : [];
    if (got.length === 1) K.toast(`${got[0].note.split(':')[0]}: ${fmt(got[0].amount)} Koins`, 'ok');
    else if (got.length > 1) K.toast(`${got.length} gifts: ${fmt(got.reduce((t, r) => t + r.amount, 0))} Koins`, 'ok');
    if (newest && newest !== seen) { K.data.settings.koinSeen = newest; K.save('settings'); }
    paintChip();
    return j;
  }
  async function more() {
    const last = S.records.at(-1); if (!last) return;
    const j = await T().api('/v1/koins/history?limit=50&before=' + last.at);
    S.records.push(...j.records.filter(r => !S.records.some(x => x.id === r.id))); S.more = j.more;
  }
  const reqId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  // ---------- the record of every Koin ----------
  const KIND = {
    bonus: ['sparkle', r => 'Welcome gift'],
    grant: ['sparkle', r => r.note || 'From the Koru team'],
    gift: ['send', r => (r.note || (r.amount > 0 ? 'Gift received' : 'Gift sent')).split(':')[0]],
    buy: ['coin', r => 'Bought: ' + (r.itemName || r.note || 'an item')],
    spend: ['coin', r => r.note || 'Spent'],
    hold: ['lock', r => r.note || 'Held for an order'],
    release: ['check', r => r.amount > 0 ? (r.note || 'Order paid to you') : (r.note || 'Order paid out')],
    refund: ['undo', r => r.note || 'Order cancelled: Koins back'],
    fee: ['coin', r => 'Koru fee'],
    correction: ['pencil', r => r.note || 'Correction by the Koru team']
  };
  const when = at => new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const POTS = [['promo', 'Free Koins', 'From the welcome gift, gifts and the Koru team. Spend them anywhere in Koru; they can\'t be sent on or cashed out.'], ['earned', 'Earned', 'From other people in Market (when it opens).'], ['bought', 'Bought', 'Bought with money (not open yet).']];
  function recordRow(r) {
    const [ic, title] = KIND[r.kind] || ['coin', () => r.kind];
    const detail = el('div.k-rec-more', { hidden: true },
      el('dl', ...[
        ['Record', r.id], ['When', new Date(r.at).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'medium' })], ['Type', r.kind],
        ...POTS.filter(([k]) => r[k]).map(([k, n]) => [n, (r[k] > 0 ? '+' : '') + fmt(r[k])]),
        ['Balance after', fmt(r.balance) + ' Koins'], r.amount ? ['Worth about', money(r.amount)] : null,
        r.itemName ? ['Item', r.itemName] : null, r.note && r.note !== title(r) ? ['Note', r.note] : null, r.ref ? ['Related', r.ref] : null, r.by && r.kind === 'grant' ? ['Given by', 'The Koru team'] : null
      ].filter(Boolean).flatMap(([a, b]) => [el('dt', { text: a }), el('dd', { text: b })])),
      el('button.btn.small', { onclick: e => { e.stopPropagation(); navigator.clipboard?.writeText(r.id); K.toast('Record number copied', 'ok'); } }, icon('copy'), 'Copy record number'));
    const amt = r.amount;
    return el('div.k-rec', { onclick: () => { detail.hidden = !detail.hidden; } },
      el('div.k-rec-row',
        el('span.k-rec-ic.' + r.kind, icon(ic)),
        el('div.k-rec-t', el('b', { text: title(r) }), el('small.muted', { text: when(r.at) + ' · ' + r.id })),
        el('div.k-rec-n', amt ? el('b.' + (amt > 0 ? 'in' : 'out'), { text: (amt > 0 ? '+' : '−') + fmt(Math.abs(amt)) }) : el('b.zero', { text: '0' }),
          el('small.muted', { text: 'Balance ' + fmt(r.balance) }))),
      detail);
  }
  const FILTERS = [['all', 'All'], ['in', 'Received'], ['out', 'Spent'], ['held', 'Held']];
  const pass = r => S.filter === 'all' || (S.filter === 'in' ? r.amount > 0 : S.filter === 'out' ? r.amount < 0 && r.kind !== 'hold' : r.kind === 'hold' || r.kind === 'release' && !r.amount || r.kind === 'refund');
  function csv() {
    const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const rows = [['Record', 'When', 'Type', 'What', 'Koins', 'Free', 'Earned', 'Bought', 'Balance after', 'Worth (' + cur() + ')', 'Related'],
      ...S.records.map(r => [r.id, new Date(r.at).toISOString(), r.kind, (KIND[r.kind]?.[1] || (() => r.kind))(r), r.amount, r.promo, r.earned, r.bought, r.balance, money(r.amount), r.ref || ''])];
    const a = el('a', { href: URL.createObjectURL(new Blob([rows.map(x => x.map(q).join(',')).join('\r\n')], { type: 'text/csv' })), download: 'koru-koins-records.csv' });
    document.body.append(a); a.click(); a.remove();
  }

  // ---------- the wallet ----------
  K.views.wallet = async function (root, r, alive) {
    root.append(el('div.head', el('div', el('h1', { text: 'Koru Wallet' }), el('div.sub', { text: 'Your Koins, with every one on record.' }))));
    if (!signedIn()) return root.append(el('div.empty', K.koin(64), el('h3', { text: 'Sign in to use Koins' }), el('p', { text: 'Koins belong to your Koru account, the same in Koru Reader and Koru Studio. New accounts get 25 Koins as a welcome gift.' }), el('a.btn.primary', { href: '#/settings' }, 'Sign in')));
    const box = el('div', el('div.spinner'));
    root.append(box);
    try { await Promise.all([load(), rates()]); } catch (e) { if (alive()) box.replaceChildren(K.errorBox(e)); return; }
    if (!alive()) return;
    const list = el('div.k-recs'), moreBox = el('div');
    const paintList = () => {
      const shown = S.records.filter(pass);
      list.replaceChildren(...(shown.length ? shown.map(recordRow) : [el('p.muted.k-none', { text: S.records.length ? 'No records of this kind yet.' : 'No records yet.' })]));
      moreBox.replaceChildren(...(S.more ? [el('button.btn', { onclick: async e => { e.currentTarget.disabled = true; try { await more(); } catch (er) { K.toast(er.message, 'error'); } paintList(); } }, icon('refresh'), 'Show older records')] : []));
    };
    const w = S.wallet, worth = el('div.k-worth');
    const paintWorth = () => worth.replaceChildren(el('span', { text: '≈ ' + money(w.balance) }), currencyPick(() => { paintWorth(); paintList(); chart?.redraw(); conv?.paint(); }));
    paintWorth();
    const hero = el('div.k-hero.glass',
      el('div.k-hero-coin', K.koin(84, '.spin')),
      el('div.k-hero-t', el('small', { text: 'Your Koins' }), el('div.k-big', { text: fmt(w.balance) }), worth,
        el('small.muted.k-fine', { text: 'Worth at the price Koins sell for (1 Koin = $0.10). Koins are for spending in Koru; they can\'t be turned into money yet.' })),
      el('div.k-pots', ...POTS.map(([k, n, about]) => el('div.k-pot', { title: about }, el('small', { text: n }), el('b', { text: fmt(w[k]) }))),
        el('div.k-pot', { title: 'Reserved for Market orders until they\'re approved or cancelled.' }, el('small', { text: 'Held' }), el('b', { text: fmt(w.held) }))));
    // the welcome gift waits for some real reading (the server decides; this only says what's left)
    const wl = S.welcome, wlDays = wl ? Math.max(1, Math.ceil((wl.at - Date.now()) / 864e5)) : 0;
    const welcome = wl ? el('div.k-welcome.glass', K.koin(22), el('span', el('b', { text: `Your ${wl.koins}-Koin welcome gift is on its way` }), el('small.muted', { text:
      wl.chaptersLeft > 0 ? `Read ${wl.chaptersLeft} more chapter${wl.chaptersLeft === 1 ? '' : 's'} and it arrives once your account is a day old, or in ${wlDays} day${wlDays === 1 ? '' : 's'} anyway.`
        : `It arrives in about ${wlDays === 1 ? 'a day' : wlDays + ' days'}, when your account is a day old.` }))) : null;
    const seg = el('div.seg.k-filter', ...FILTERS.map(([k, n]) => el('button' + (S.filter === k ? '.on' : ''), { onclick: e => { S.filter = k; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); paintList(); } }, n)));
    const chart = chartCard(), conv = converter();
    const again = () => { root.replaceChildren(); K.views.wallet(root, r, alive); };
    const recBox = el('div', seg, list, moreBox), pplBox = el('div.k-pplbox'), dl = el('button.btn.small', { onclick: csv, title: 'Download these records as a spreadsheet (CSV)' }, icon('download'), 'Download');
    const showTab = t => { S.tab = t; recBox.hidden = dl.hidden = t === 'people'; pplBox.hidden = t !== 'people'; tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); };
    const tabs = el('div.seg.k-tabs', ...[['records', 'Records'], ['people', 'Gift history']].map(([t, n]) => el('button', { dataset: { t }, onclick: () => { const first = pplBox.hidden && !pplBox.firstChild; showTab(t); if (t === 'people' && first) people(pplBox, again); } }, n)));
    const tabHead = el('div.section.k-tabhead', tabs, el('span.sp'), dl);
    showTab(S.tab === 'people' ? 'people' : 'records');
    box.replaceChildren(hero, welcome,
      el('div.row.k-acts', el('a.btn.primary', { href: '#/store' }, K.koin(18), 'Koin Shop'), el('button.btn', { onclick: () => sendKoins(() => { root.replaceChildren(); K.views.wallet(root, r, alive); }) }, icon('send'), 'Send'), el('button.btn', { onclick: () => getKoins(() => { root.replaceChildren(); K.views.wallet(root, r, alive); }) }, icon('plus'), 'Get Koins')),
      S.koruId ? el('div.k-myid', el('small.muted', { text: 'Your Koru ID, for getting gifts' }), el('b.mono', { text: S.koruId }),
        el('button.btn.small', { onclick: () => navigator.clipboard?.writeText(S.koruId).then(() => K.toast('Koru ID copied', 'ok'), () => {}) }, icon('copy'), 'Copy')) : null,
      el('div.k-charts', chart, conv),
      tabHead, recBox, pplBox);
    paintList();
    if (S.tab === 'people') people(pplBox, again);
  };
  // Gift history: everyone you sent Koins to and everyone who sent you some, with their Koru ID, to send again
  async function people(box, again) {
    box.replaceChildren(el('div.spinner'));
    let j; try { j = await T().api('/v1/koins/people'); } catch (e) { box.replaceChildren(K.errorBox(e)); return; }
    const copy = id => navigator.clipboard?.writeText(id).then(() => K.toast('Koru ID copied', 'ok'), () => {});
    const row = (p, sent) => el('div.k-person',
      p.avatar ? el('img', { src: p.avatar, alt: '', referrerpolicy: 'no-referrer' }) : el('b.k-ava', { text: (p.name || '?').charAt(0).toUpperCase() }),
      el('div.k-person-t', el('b', { text: p.name || 'Someone' }),
        p.koruId ? el('span.k-pid', el('small.mono', { text: p.koruId }), el('button.k-copy', { title: 'Copy Koru ID', 'aria-label': 'Copy Koru ID', onclick: () => copy(p.koruId) }, icon('copy'))) : el('small.muted', { text: 'No Koru ID yet' }),
        el('small.muted', { text: `${p.times} gift${p.times === 1 ? '' : 's'} · ${fmt(p.koins)} Koins · last on ${shortDate(p.last, true)}` }),
        p.note ? el('small.k-pnote', { text: '“' + p.note + '”' }) : null),
      p.koruId ? el('button.btn.small' + (sent ? '.primary' : ''), { onclick: () => sendKoins(again, p.koruId) }, icon('send'), sent ? 'Send again' : 'Send back') : null);
    const col = (title, sub, list, sent) => el('div.k-ppl-col', el('h3', { text: title }), el('small.muted', { text: sub }),
      ...(list.length ? list.map(p => row(p, sent)) : [el('p.muted.k-none', { text: sent ? 'You haven’t sent anyone Koins yet.' : 'Nobody has sent you Koins yet.' })]));
    box.replaceChildren(el('div.k-ppl', col('You sent to', 'Newest first. Send again with one click.', j.sent || [], true), col('Sent you', 'People who gave you Koins.', j.got || [], false)));
  }

  // ---------- your Koins over time (from your records) and a converter ----------
  // Every record keeps the balance after it, so the line is exact: it steps at each record and is flat in between.
  const RANGES = [['1W', 7], ['1M', 30], ['3M', 90], ['1Y', 365], ['All', 0]];
  async function allRecords() {
    if (S.all && S.allAt === S.loaded) return S.all;
    const got = [...S.records]; let more = S.more;
    for (let i = 0; more && i < 10; i++) {   // up to about 2,000 records back
      const last = got.at(-1); if (!last) break;
      const j = await T().api('/v1/koins/history?limit=200&before=' + last.at);
      got.push(...j.records.filter(x => !got.some(y => y.id === x.id))); more = j.more;
    }
    S.all = got.sort((a, b) => a.at - b.at); S.allAt = S.loaded;
    return S.all;
  }
  const shortDate = (t, long) => new Date(t).toLocaleDateString(undefined, long ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
  function chartCard() {
    const range = () => K.data.settings.koinRange || '1M';
    const big = el('div.k-ch-big'), change = el('div.k-ch-change'), plot = el('div.k-ch-plot', el('div.spinner')), axis = el('div.k-ch-axis');
    const seg = el('div.seg.k-ch-seg', ...RANGES.map(([k]) => el('button' + (k === range() ? '.on' : ''), { onclick: e => { K.data.settings.koinRange = k; K.save('settings'); seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); draw(); } }, k)));
    const card = el('div.k-chart.glass', el('div.k-ch-head', el('div', el('small.muted', { text: 'Your Koins over time' }), big, change), seg), plot, axis);
    let recs = null;
    async function draw() {
      if (!recs) { try { recs = await allRecords(); } catch (e) { plot.replaceChildren(el('p.muted', { text: 'The chart didn\'t load: ' + e.message })); return; } }
      const now = Date.now(), days = RANGES.find(x => x[0] === range())?.[1] ?? 30, first = recs[0]?.at ?? now;
      const from = days ? now - days * 864e5 : Math.min(first, now - 864e5);
      const before = [...recs].reverse().find(x => x.at < from), start = before ? before.balance : 0;
      const pts = [{ t: from, v: start }, ...recs.filter(x => x.at >= from).map(x => ({ t: x.at, v: x.balance, r: x })), { t: now, v: S.wallet?.balance ?? recs.at(-1)?.balance ?? 0 }];
      const vals = pts.map(p => p.v), lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo) * .1 || Math.max(1, hi * .1);
      const y0 = Math.max(0, lo - pad), y1 = hi + pad, W = 600, H = 200;
      const X = t => (t - from) / (now - from || 1) * W, Y = v => H - (v - y0) / (y1 - y0 || 1) * H;
      let d = `M0 ${Y(pts[0].v).toFixed(1)}`;
      for (let i = 1; i < pts.length; i++) d += ` H${X(pts[i].t).toFixed(1)} V${Y(pts[i].v).toFixed(1)}`;
      const up = pts.at(-1).v >= start;
      const svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="kchg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".32"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>`
        + `<path d="${d} V${H} H0 Z" fill="url(#kchg)"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
      const line = el('i.k-ch-line', { hidden: true }), dot = el('i.k-ch-dot', { hidden: true }), tip = el('div.k-ch-tip', { hidden: true });
      const area = el('div.k-ch-area.' + (up ? 'up' : 'down'), { innerHTML: svg });
      area.append(line, dot, tip, el('span.k-ch-y.top', { text: fmt(Math.round(y1)) }), el('span.k-ch-y.bot', { text: fmt(Math.round(y0)) }));
      const at = t => { let v = pts[0].v, r = null; for (const p of pts) { if (p.t > t) break; v = p.v; r = p.r || r; } return { v, r }; };
      const show = e => {
        const box = area.getBoundingClientRect(), fx = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)), t = from + fx * (now - from), { v, r } = at(t);
        line.hidden = dot.hidden = tip.hidden = false;
        line.style.left = dot.style.left = fx * 100 + '%'; dot.style.top = Y(v) / H * 100 + '%';
        tip.replaceChildren(el('b', { text: fmt(v) + ' Koins' }), el('span', { text: (money(v) ? '≈ ' + money(v) + ' · ' : '') + shortDate(t, true) }), r ? el('small.muted', { text: (KIND[r.kind]?.[1] || (() => r.kind))(r) }) : null);
        tip.style.left = Math.min(Math.max(fx * 100, 18), 82) + '%';
      };
      area.addEventListener('pointermove', show); area.addEventListener('pointerdown', show);
      area.addEventListener('pointerleave', () => { line.hidden = dot.hidden = tip.hidden = true; });
      plot.replaceChildren(area);
      const mid = from + (now - from) / 2;
      axis.replaceChildren(el('span', { text: shortDate(from, days >= 365 || !days) }), el('span', { text: shortDate(mid, days >= 365 || !days) }), el('span', { text: 'Now' }));
      const bal = pts.at(-1).v, diff = bal - start;
      big.replaceChildren(el('b', { text: fmt(bal) + ' Koins' }), money(bal) ? el('span', { text: ' = ' + money(bal) }) : null);
      change.className = 'k-ch-change ' + (diff > 0 ? 'in' : diff < 0 ? 'out' : '');
      change.textContent = (diff > 0 ? '+' : diff < 0 ? '−' : '') + fmt(Math.abs(diff)) + ' Koins' + (money(diff) && diff ? ' (' + money(diff) + ')' : '') + ' ' + ({ '1W': 'this week', '1M': 'this month', '3M': 'in 3 months', '1Y': 'this year', All: 'since you joined' })[range()];
    }
    draw();
    card.redraw = draw;
    return card;
  }
  // Koins ⇄ your money, at the price Koins sell for
  function converter() {
    const r = () => S.rates?.rates?.[cur()] ?? (cur() === 'USD' ? 1 : null), per = () => (S.rates?.perKoin || 0.1);
    const k = el('input.txt', { type: 'number', min: 0, step: 1, value: 100, 'aria-label': 'Koins' });
    const m = el('input.txt', { type: 'number', min: 0, step: 'any', 'aria-label': 'Money' });
    const one = el('small.muted'), sym = el('span.k-cv-cur');
    const round = v => Math.round(v * 100) / 100;
    const fromK = () => { const v = Number(k.value) || 0, x = r(); m.value = x == null ? '' : round(v * per() * x); };
    const fromM = () => { const v = Number(m.value) || 0, x = r(); k.value = x ? Math.round(v / (per() * x)) : ''; };
    const paint = () => { sym.textContent = cur(); one.textContent = `1 Koin = ${money(1) || '$0.10'}` + (S.rates?.updated ? ' · rates from ' + shortDate(S.rates.updated, true) : ''); fromK(); };
    k.oninput = fromK; m.oninput = fromM;
    paint();
    const box = el('div.k-conv.glass', el('small.muted', { text: 'Convert (pick the money at the top)' }),
      el('div.k-cv-row', el('label.k-cv-f', el('span.k-cv-cur', K.koin(16), 'Koins'), k), el('span.k-cv-eq', { text: '⇄' }), el('label.k-cv-f', sym, m)),
      one);
    box.paint = paint;
    return box;
  }

  // ---------- small dialogs ----------
  function dialog(kids) {
    const close = () => { wrap.classList.add('out'); setTimeout(() => wrap.remove(), 180); removeEventListener('keydown', esc); };
    const esc = e => { if (e.key === 'Escape') close(); };
    const wrap = el('div.k-dlg', { onclick: e => { if (e.target === wrap) close(); } }, el('div.k-dlg-box.glass', ...kids(close)));
    document.body.append(wrap); addEventListener('keydown', esc);
    return close;
  }
  // ---------- sending Koins as a gift, to someone's Koru ID ----------
  // Only Koins you bought or earned can be sent, up to a limit a day; they arrive as free Koins (koru-api koins.js gift).
  // Paying for things (Market, services) goes through escrow, never through gifts.
  function sendKoins(after, to) {
    const w = S.wallet || {}, g = S.gifts || { max: 500, day: 1000, left: 1000 }, can = Math.min(w.sendable || 0, g.max, g.left);
    const id = el('input.txt', { placeholder: 'KR-XXXX-XXXX', maxLength: 14, autocomplete: 'off', spellcheck: false, value: to || '' });
    const n = el('input.txt', { type: 'number', min: 1, max: Math.max(1, can), step: 1, placeholder: 'How many' });
    const note = el('input.txt', { placeholder: 'A note (optional)', maxLength: 140 });
    const out = el('p.err', { hidden: true });
    const say = t => { out.hidden = !t; out.textContent = t || ''; };
    dialog(close => [el('div.k-dlg-coin', K.koin(56, '.spin')), el('h3', { text: 'Send Koins' }),
      g.owner ? el('p.muted', { text: 'Send a gift to anyone’s Koru ID. As Koru’s owner you can send any of your Koins, any amount, as often as you like. They arrive as free Koins.' }) : el('p.muted', { text: `Send a gift to anyone's Koru ID. Only Koins you bought or earned can be sent, up to ${fmt(g.max)} at a time and ${fmt(g.day)} a day. They arrive as free Koins: for spending, not for sending on.` }),
      el('div.k-dlg-sum', el('span', { text: 'You can send' }), amountEl(Math.max(0, can)), el('span', { text: 'Left today' }), g.owner ? el('b', { text: 'No limit' }) : amountEl(g.left)),
      el('label.k-field', el('span', { text: 'Their Koru ID' }), id), el('label.k-field', el('span', { text: 'Koins' }), n), el('label.k-field', el('span', { text: 'Note' }), note), out,
      el('div.row', { style: { justifyContent: 'flex-end', gap: '8px' } }, el('button.btn', { onclick: close }, 'Cancel'),
        el('button.btn.primary', { onclick: async e => {
          const b = e.currentTarget, amount = Number(n.value), to = id.value.trim().toUpperCase();
          if (!/^KR-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(to)) return say('A Koru ID looks like KR-XXXX-XXXX.');
          if (!(Number.isInteger(amount) && amount > 0)) return say('Say how many Koins, as a whole number.');
          if (amount > can) return say(can > 0 ? `You can send up to ${fmt(can)} Koins right now.` : 'You don\'t have Koins you can send. Free Koins (the welcome gift and gifts) are for spending.');
          say(''); b.disabled = true; b.textContent = 'Checking…';
          let who; try { who = await T().api('/v1/koins/gift/check', { method: 'POST', body: { to } }); } catch (er) { b.disabled = false; b.textContent = 'Next'; return say(er.message); }
          close(); confirmSend(who, amount, note.value.trim(), after);
        } }, 'Next'))]);
    setTimeout(() => (to ? n : id).focus(), 60);
  }
  function confirmSend(who, amount, note, after) {
    const request = reqId();   // the same request can't send twice, even if the button is pressed again
    dialog(close => [el('div.k-dlg-to', who.avatar ? el('img', { src: who.avatar, alt: '', referrerpolicy: 'no-referrer' }) : el('b', { text: (who.name || '?').charAt(0).toUpperCase() }),
        el('div', el('b', { text: who.name }), el('small.muted.mono', { text: who.koruId }))),
      el('h3', { text: `Send ${fmt(amount)} Koins to ${who.name}?` }),
      el('div.k-dlg-sum', el('span', { text: 'Sending' }), amountEl(amount), el('span', { text: 'Worth about' }), el('b', { text: money(amount) }), note ? el('span', { text: 'Note' }) : null, note ? el('b', { text: note }) : null),
      el('p.muted', { text: 'Gifts can\'t be taken back. Check it\'s the right person.' }),
      el('div.row', { style: { justifyContent: 'flex-end', gap: '8px' } }, el('button.btn', { onclick: close }, 'Cancel'),
        el('button.btn.primary', { onclick: async e => {
          const b = e.currentTarget; b.disabled = true; b.textContent = 'Sending…';
          try {
            const j = await T().api('/v1/koins/gift', { method: 'POST', body: { to: who.koruId, amount, note, request } });
            S.wallet = j.wallet; if (j.record && !S.records.some(r => r.id === j.record.id)) S.records.unshift(j.record);
            if (S.gifts) S.gifts.left = Math.max(0, S.gifts.left - (j.again ? 0 : amount));
            paintChip(); close(); K.toast(`Sent ${fmt(amount)} Koins to ${who.name}`, 'ok'); after?.();
          } catch (er) { K.toast(er.message, 'error'); b.disabled = false; b.textContent = 'Send'; }
        } }, icon('send'), 'Send'))]);
  }
  // ---------- tipping the creator of one of Koru's own works (koru-api tips.js) ----------
  // Free Koins arrive as free Koins and bought or earned ones as earned Koins; Koru keeps 10%, like Market.
  async function tipCreator(work, title, creator) {
    if (!signedIn()) { K.toast('Sign in (Settings → Your Koru account) to tip creators.', 'error'); return; }
    if (!S.wallet) { try { await load(); } catch (e) { K.toast(e.message, 'error'); return; } }
    const have = S.wallet?.balance || 0, who = creator || 'the creator';
    let pick = 10;
    const n = el('input.txt', { type: 'number', min: 1, max: 1000, step: 1, placeholder: 'Other amount' });
    const note = el('input.txt', { placeholder: 'A message for them (optional)', maxLength: 140 });
    const out = el('p.err', { hidden: true }), say = t => { out.hidden = !t; out.textContent = t || ''; };
    const chips = el('div.k-tipchips', ...[5, 10, 25, 50, 100].map(v => el('button.chip' + (v === pick ? '.on' : ''), { type: 'button', onclick: e => { pick = v; n.value = ''; chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === e.currentTarget)); } }, K.koin(14), String(v))));
    n.addEventListener('input', () => { if (n.value) { pick = 0; chips.querySelectorAll('.chip').forEach(c => c.classList.remove('on')); } });
    const request = reqId();   // the same tip can't go through twice, even if the button is pressed again
    dialog(close => [el('div.k-dlg-coin', K.koin(56, '.spin')), el('h3', { text: 'Tip ' + who }),
      el('p.muted', { text: `Say thanks for “${title}” with Koins. Koru keeps 10%; the rest goes to ${who}. Free Koins reach them as free Koins.` }),
      el('div.k-dlg-sum', el('span', { text: 'You have' }), amountEl(have)),
      chips, el('label.k-field', el('span', { text: 'Or' }), n), el('label.k-field', el('span', { text: 'Message' }), note), out,
      el('div.row', { style: { justifyContent: 'flex-end', gap: '8px' } }, el('button.btn', { onclick: close }, 'Cancel'),
        el('button.btn.primary', { onclick: async e => {
          const b = e.currentTarget, amount = n.value ? Number(n.value) : pick;
          if (!(Number.isInteger(amount) && amount > 0 && amount <= 1000)) return say('Tip a whole number of Koins, from 1 to 1,000.');
          if (amount > have) return say(`You have ${fmt(have)} Koins.`);
          say(''); b.disabled = true; b.textContent = 'Tipping…';
          try {
            const j = await T().api('/v1/koins/tip', { method: 'POST', body: { work, amount, note: note.value.trim(), request } });
            S.wallet = j.wallet; if (j.record && S.records && !S.records.some(r => r.id === j.record.id)) S.records.unshift(j.record);
            paintChip(); close(); K.toast(`You tipped ${who} ${fmt(amount)} Koins. Thank you!`, 'ok');
          } catch (er) { say(er.message); b.disabled = false; b.textContent = 'Tip'; }
        } }, K.koin(16), 'Tip'))]);
  }
  K.tipCreator = tipCreator;
  const PACKS = [[50, 5], [100, 10], [250, 25], [500, 50]];
  // ---------- buying Koins (koru-api pay.js): Paystack, charged in Naira, any method Paystack has on ----------
  // The server sets every price and adds the Koins only when Paystack confirms the payment; the app just opens the
  // checkout in the browser and asks the server how it went.
  const openOut = url => K.native?.() ? K.api.post('/k/open-external', { url }).catch(() => window.open(url, '_blank')) : window.open(url, '_blank');
  const naira = n => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'NGN', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 }).format(n); } catch { return '₦' + fmt(n); } };
  async function getKoins(after) {
    let info = null; try { info = await T().api('/v1/koins/packs'); } catch {}
    if (!info?.mode || !info.packs?.[0]?.ngn) {
      dialog(close => [el('h3', { text: 'Get Koins' }),
        el('p.muted', { text: 'Buying Koins isn\'t open yet. For now Koins come as gifts: 25 when you join, and more from Koru events later.' }),
        el('div.k-packs', ...PACKS.map(([n, usd]) => el('div.k-pack', K.koin(30), el('b', { text: fmt(n) + ' Koins' }), el('small.muted', { text: '$' + usd + (cur() !== 'USD' && money(n) ? ' · ≈ ' + money(n) : '') }), el('span.tag', { text: 'Soon' })))),
        el('div.row', { style: { justifyContent: 'flex-end' } }, el('button.btn', { onclick: close }, 'Close'))]);
      return;
    }
    const email = el('input.txt', { type: 'email', placeholder: 'you@example.com', value: K.data.settings.koinEmail || '', autocomplete: 'email', maxLength: 120 });
    const out = el('p.err', { hidden: true }), say = t => { out.hidden = !t; out.textContent = t || ''; };
    dialog(close => [el('h3', { text: 'Get Koins' }),
      info.mode === 'test' ? el('div.k-test', { text: 'Test mode: no real money. Use a Paystack test card.' }) : null,
      el('p.muted', { text: 'Paid through Paystack in Naira (₦): by bank transfer, USSD, card or your bank, whichever Paystack offers you. A card that isn\'t in Naira is converted by your bank, which may add a small fee.' }),
      el('label.k-field', el('span', { text: 'Email for your receipt (Paystack sends it)' }), email),
      el('div.k-packs', ...info.packs.map(p => el('button.k-pack.buy', { type: 'button', onclick: async e => {
        const em = email.value.trim(); if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(em)) return say('Type your email first: Paystack needs it for the receipt.');
        say(''); const b = e.currentTarget; b.disabled = true;
        try {
          const j = await T().api('/v1/koins/pay', { method: 'POST', body: { pack: p.id, email: em } });
          if (K.data.settings.koinEmail !== em) { K.data.settings.koinEmail = em; K.save('settings'); }
          close(); openOut(j.url); waitPay(j, after);
        } catch (er) { say(er.message); b.disabled = false; }
      } }, K.koin(30), el('b', { text: fmt(p.koins) + ' Koins' }), el('span.k-ngn', { text: naira(p.ngn) }), el('small.muted', { text: '≈ $' + p.usd + (!['USD', 'NGN'].includes(cur()) && money(p.koins) ? ' · ≈ ' + money(p.koins) : '') })))),
      out,
      el('small.muted', { text: `Up to 1,000 Koins a day. Bought Koins can be spent or sent as gifts; they can't be turned into money yet.` }),
      el('div.row', { style: { justifyContent: 'flex-end' } }, el('button.btn', { onclick: close }, 'Close'))]);
    setTimeout(() => (email.value ? null : email.focus()), 60);
  }
  // the checkout is open in the browser: ask the server every few seconds until Paystack has said yes (or you stop)
  function waitPay(j, after) {
    let stop = false, timer = null;
    const msg = el('p.muted', { text: 'Finish paying in the browser window that opened. Your Koins show up here as soon as Paystack confirms it.' });
    const check = async (byHand) => {
      try {
        const r = await T().api('/v1/koins/pay/check?ref=' + encodeURIComponent(j.reference));
        if (r.paid) { stop = true; S.wallet = r.wallet; S.loaded = 0; paintChip(); close(); K.toast(`+${fmt(r.koins || j.koins)} Koins added`, 'ok'); after?.(); return; }
        if (r.status === 'failed') { stop = true; msg.textContent = 'The payment didn\'t go through. No money was taken for Koins; you can try again.'; return; }
        if (r.error) { stop = true; msg.textContent = r.error; return; }
        if (byHand) K.toast('Not confirmed yet. If you\'ve paid, give it a moment.', 'info');
      } catch (er) { if (byHand) K.toast(er.message, 'error'); }
      if (!stop) timer = setTimeout(check, 4000);
    };
    const close = dialog(c => [el('div.k-dlg-coin', K.koin(56, '.spin')), el('h3', { text: `Buying ${fmt(j.koins)} Koins` }), el('div.k-dlg-sum', el('span', { text: 'Charged' }), el('b', { text: naira(j.ngn) })), msg,
      el('div.row', { style: { justifyContent: 'flex-end', gap: '8px' } },
        el('button.btn', { onclick: () => { stop = true; clearTimeout(timer); c(); } }, 'Stop waiting'),
        el('button.btn', { onclick: () => openOut(j.url) }, icon('external'), 'Open checkout again'),
        el('button.btn.primary', { onclick: () => { clearTimeout(timer); check(true); } }, 'I\'ve paid'))]);
    timer = setTimeout(check, 5000);
    setTimeout(() => { stop = true; clearTimeout(timer); }, 30 * 60e3);   // stop asking after half an hour (the Koins still arrive from Paystack's message)
  }
  function confirmBuy(it, after) {
    const bal = S.wallet?.balance || 0, left = bal - it.price;
    dialog(close => [el('div.k-dlg-coin', K.koin(56, '.spin')), el('h3', { text: it.name }), el('p.muted', { text: it.about }),
      el('div.k-dlg-sum', el('span', { text: 'Price' }), amountEl(it.price), el('span', { text: 'You have' }), amountEl(bal), el('span', { text: 'After' }), left >= 0 ? amountEl(left) : el('b.bad', { text: 'Not enough' })),
      el('div.row', { style: { justifyContent: 'flex-end', gap: '8px' } }, el('button.btn', { onclick: close }, 'Cancel'),
        el('button.btn.primary', { disabled: left < 0, onclick: async e => {
          const b = e.currentTarget; b.disabled = true; b.textContent = 'Buying…';
          try {
            const j = await T().api('/v1/koins/buy', { method: 'POST', body: { item: it.id, price: it.price, request: reqId() } });
            Object.assign(S, { wallet: j.wallet, owned: j.owned }); if (j.record) S.records.unshift(j.record);
            paintChip(); close(); K.toast(`${it.name}: yours`, 'ok'); after?.();
          } catch (er) { K.toast(er.message, 'error'); b.disabled = false; b.textContent = 'Buy'; }
        } }, 'Buy'))]);
  }

  // ---------- premium themes: sent by the server to owners only (and for a minute to anyone trying one on) ----------
  // Full themes (Studio's theme studio) carry nearly everything the look editor has; the first, simple ones carry colours,
  // glows, a transition and a moving background. Either way a theme goes on top of the look you had before premium, and
  // that look comes back when you stop using it. Your layout and sizes (sidebar, cover size, text size) stay yours.
  const LAYOUT = ['side', 'sideStyle', 'sideMin', 'sideSize', 'sideLabels', 'coverW', 'fontScale', 'anim', 'glassUi', 'name'];
  const T2KEYS = ['blur', 'sat', 'sideBlur', 'edgeW', 'shineAmt', 'orbSize', 'orbBlur', 'bgAngle', 'accentAngle', 'glassAngle', 'bgSpeed', 'radius', 'orbMotion',
    'bg3On', 'bgMove', 'glassGrad', 'sideGrad', 'titleGrad', 'noise', 'bgType', 'accentType', 'feel'];
  const fontOf = n => K.theme.FONTS.find(f => f[1] === n)?.[0];
  const noLayout = t => { const o = structuredClone(t); for (const k of LAYOUT) delete o[k]; return o; };
  // the look you had before any premium theme
  const before = () => noLayout(K.data.settings.themeBefore || (K.theme.current().premium ? K.theme.BASE : K.theme.current()));
  function themeLook(t, id) {
    const p = { ...before(), fx: t.fx || null, premium: id };
    p.colors = { ...p.colors, ...structuredClone(t.colors) };
    for (const k of ['accentGlow', 'coverGlow', 'textGlow', 'transition']) if (t[k] != null) p[k] = t[k];
    if (t.v === 2) {
      for (const k of T2KEYS) if (t[k] != null) p[k] = t[k];
      if (fontOf(t.font)) p.font = fontOf(t.font);
      if (fontOf(t.titleFont)) p.titleFont = fontOf(t.titleFont);
    }
    return p;
  }
  async function applyTheme(id) {
    const j = await T().api('/v1/koins/theme/' + encodeURIComponent(id)), t = j.theme;
    endTry(true);
    if (!K.theme.current().premium) K.data.settings.themeBefore = structuredClone(K.theme.current());
    K.theme.set(themeLook(t, id));
    await setLook({ theme: id }).catch(() => {});
    K.toast(j.name + ' is on', 'ok');
  }
  async function stopTheme() {
    const b = K.data.settings.themeBefore;
    if (b) { K.theme.set({ ...noLayout(b), fx: null, premium: null }); delete K.data.settings.themeBefore; K.save('settings'); }
    else K.theme.usePreset(K.theme.PRESETS[0]);
    await setLook({ theme: null });
    K.toast('Back to your own look', 'ok');
  }
  // Trying a creator's theme on: on this screen only, for a minute, and nothing is saved or synced.
  let trying = null;
  function endTry(quiet) {
    if (!trying) return;
    clearInterval(trying.timer); trying.bar.remove(); trying = null;
    K.theme.apply();
    if (!quiet) K.toast('Back to your look', 'ok');
  }
  async function tryTheme(it, buy) {
    endTry(true);
    let j; try { j = await T().api('/v1/koins/theme/' + encodeURIComponent(it.id) + '?try=1'); } catch (e) { K.toast(e.message, 'error'); return; }
    K.theme.apply({ ...K.theme.current(), ...themeLook(j.theme, it.id) });
    let left = 60;
    const secs = el('b', { text: String(left) });
    const bar = el('div.k-try.glass', K.koin(20), el('span', 'Trying on ', el('b', { text: '“' + it.name + '”' }), el('small.muted', ' · back to your look in ', secs, 's')),
      buy ? el('button.btn.primary.small', { onclick: () => { endTry(true); buy(); } }, K.koin(14), 'Buy · ' + fmt(it.price)) : null,
      el('button.btn.small', { onclick: () => endTry() }, 'Stop'));
    document.body.append(bar);
    trying = { bar, timer: setInterval(() => { left--; secs.textContent = String(left); if (left <= 0) endTry(); }, 1000) };
  }
  // a creator theme's picture in the shop: its background, glows, a glass card, the accent and the moving background
  function themePic(pv) {
    if (!pv.full) return el('div.k-pv.theme', el('i', { dataset: { fx: pv.fx || '' }, style: { '--bg': pv.bg || '#111', '--a': pv.accent || '#888', '--b': pv.accent2 || '#ccc' } }));
    const g = pv.glow || [];
    return el('div.k-pv.theme', el('div.k-tpv', { style: { '--bg': pv.bg || '#111', '--bg2': pv.bg2 || pv.bg || '#111', '--a': pv.accent || '#888', '--b': pv.accent2 || '#ccc',
      '--g1': g[0] || '#000', '--g2': g[1] || '#000', '--g3': g[2] || '#000', '--tx': pv.text || '#fff' } },
      el('span.k-fx', { dataset: { fx: pv.fx || '' } }), el('span.k-mini', el('em'), el('s'), el('s.short'), el('u'))));
  }
  async function setLook(patch) {
    const j = await T().api('/v1/koins/look', { method: 'POST', body: patch });
    S.look = j.look; T()?.refresh?.().catch?.(() => {});
    return j.look;
  }
  // a theme preview without the theme itself (that only comes to owners)
  const PREVIEW = {
    'theme.sakura-night': ['#12040d', '#ff5fa8', '#ffc2dc', 'petals'],
    'theme.neon-rain': ['#02030f', '#00e5ff', '#ff2bd6', 'rain'],
    'theme.golden-hour': ['#160a02', '#ffb347', '#ffe2a1', 'rays']
  };

  // ---------- the store ----------
  const MK_KIND = { theme: 'Theme', name: 'Name effect', frame: 'Frame', badge: 'Badge', sticker: 'Sticker' };
  const SECTIONS = [['theme', 'Premium themes', 'The whole app in a new look, with its own moving background. Others see it on your profile too.'],
    ['bundle', 'Bundles', ''], ['frame', 'Frames', 'A frame around your picture in chat, on your profile and in friends lists.'],
    ['name', 'Name effects', 'How your name shows in chat and on your profile.'], ['restore', 'Streaks', 'More restores for missed days, on top of the 5 free ones each month.']];
  K.views.store = async function (root, r, alive) {
    root.append(el('div.head', el('div', el('h1', { text: 'Koin Shop' }), el('div.sub', { text: 'Themes, frames and more, paid with Koins.' }))));
    if (!signedIn()) return root.append(el('div.empty', K.koin(64), el('h3', { text: 'Sign in to use the Koin Shop' }), el('p', { text: 'Koins belong to your Koru account.' }), el('a.btn.primary', { href: '#/settings' }, 'Sign in')));
    const box = el('div', el('div.spinner')); root.append(box);
    let items, market = [];
    try { const j = await T().api('/v1/koins/store'); items = j.items; market = j.market || []; Object.assign(S, { owned: j.owned || {}, wallet: j.wallet, look: j.look }); await rates(); } catch (e) { if (alive()) box.replaceChildren(K.errorBox(e)); return; }
    if (!alive()) return;
    const me = T().me?.() || {};
    const paint = () => {
      paintChip();
      const cur = K.theme.current().premium;
      const card = it => {
        const own = S.owned[it.id], using = it.kind === 'theme' ? cur === it.id : it.kind === 'frame' ? S.look?.frame === it.id : it.kind === 'name' ? S.look?.name === it.id : false;
        let chosen = S.look?.frameColor || S.pickColor || '#8b7cff';   // the custom colour frame's colour
        const pv = it.kind === 'theme' || it.kind === 'bundle' ? (() => { const ids = it.gives || [it.id]; return el('div.k-pv.theme', ...ids.map(id => { const [bg, a, b, fx] = PREVIEW[id] || ['#111', '#888', '#ccc', '']; return el('i', { dataset: { fx }, style: { '--bg': bg, '--a': a, '--b': b } }); })); })()
          : it.kind === 'frame' ? el('div.k-pv', el('span.k-face.lk-' + it.id.replace('.', '-'), { style: it.color ? { '--lk-c': chosen } : {} }, me.avatar ? el('img', { src: me.avatar, alt: '', referrerpolicy: 'no-referrer' }) : el('b', { text: (me.name || '?').charAt(0).toUpperCase() })))
          : it.kind === 'name' ? el('div.k-pv', el('b.k-nameprev.lk-' + it.id.replace('.', '-'), { text: me.name || 'Your name' }))
          : el('div.k-pv', el('span.k-restore', icon('refresh')), own ? el('span.tag', { text: own + ' left' }) : null);
        const act = it.uses ? el('button.btn.primary.small', { onclick: () => confirmBuy(it, paint) }, K.koin(16), fmt(it.price))
          : own ? (it.kind === 'bundle' ? el('span.tag.ok', { text: 'Owned' })
            : el('button.btn.small' + (using ? '.on' : ''), { onclick: async e => {
              e.currentTarget.disabled = true;
              try {
                if (it.kind === 'theme') { if (using) await stopTheme(); else await applyTheme(it.id); }
                else await setLook({ [it.kind]: using ? null : it.id });
              } catch (er) { K.toast(er.message, 'error'); }
              paint();
            } }, using ? (it.kind === 'theme' ? 'Using · stop' : 'Showing · take off') : (it.kind === 'theme' ? 'Use theme' : 'Show it')))
          : el('button.btn.primary.small', { onclick: () => confirmBuy(it, it.color ? async () => { try { await setLook({ frame: it.id, frameColor: chosen }); } catch (er) { K.toast(er.message, 'error'); } paint(); } : paint) }, K.koin(16), fmt(it.price));
        // pick any colour: the preview follows as you pick; once it's yours, the colour is saved (and shows to others if you're showing the frame)
        const pick = it.color ? el('label.k-pick', { title: 'Pick the colour' }, el('input', { type: 'color', value: chosen,
          oninput: e => { chosen = e.target.value; S.pickColor = chosen; pv.querySelector('.k-face')?.style.setProperty('--lk-c', chosen); },
          onchange: async () => { if (!own) return; try { await setLook({ frameColor: chosen }); K.toast(using ? 'Colour changed' : 'Colour saved', 'ok'); } catch (er) { K.toast(er.message, 'error'); } } }), el('span', { text: own ? 'Change colour' : 'Pick a colour' })) : null;
        return el('div.k-item.glass' + (own && !it.uses ? '.own' : ''), pv, el('div.k-item-t', el('b', { text: it.name }), el('small.muted', { text: it.about }), el('small.k-worth2', { text: '≈ ' + money(it.price) })), pick, act);
      };
      // made by Koru creators, checked by the Koru team; the creator gets 90% of the price
      const mkCard = it => {
        const own = S.owned[it.id], using = it.kind === 'theme' ? cur === it.id : S.look?.[it.kind] === it.id, pv = it.preview || {};
        const look = { name: me.name, avatar: me.avatar, look: it.kind === 'frame' ? { frame: it.id, frameImg: it.pic } : it.kind === 'name' ? { name: it.id, nameColors: pv.colors, nameMove: pv.move } : it.kind === 'badge' ? { badge: it.id, badgeImg: it.pic } : {} };
        const pic = it.kind === 'theme' ? themePic(pv)
          : it.kind === 'frame' ? el('div.k-pv', el('span.k-face' + K.koinLook.face(look), { style: K.koinLook.vars(look) }, me.avatar ? el('img', { src: me.avatar, alt: '', referrerpolicy: 'no-referrer' }) : el('b', { text: (me.name || '?').charAt(0).toUpperCase() })))
          : it.kind === 'name' ? el('div.k-pv', el('b.k-nameprev' + K.koinLook.name(look), { style: K.koinLook.nameVars(look), text: me.name || 'Your name' }))
          : it.kind === 'sticker' ? el('div.k-pv', el('img.k-sticker-big', { src: it.pic, alt: it.name, loading: 'lazy' }))
          : el('div.k-pv', el('b.k-nameprev', { text: me.name || 'Your name' }, K.koinLook.badge(look)), el('img.k-badge-big', { src: it.pic, alt: '' }));
        // a sticker isn't worn: once it's yours, send it from the sticker button in Chat
        const act = own && it.kind === 'sticker' ? el('button.btn.small.on', { disabled: true, title: 'Send it from the sticker button in Chat' }, 'Yours · in Chat stickers')
          : own ? el('button.btn.small' + (using ? '.on' : ''), { onclick: async e => {
            e.currentTarget.disabled = true;
            try {
              if (it.kind === 'theme') { if (using) await stopTheme(); else await applyTheme(it.id); }
              else await setLook({ [it.kind]: using ? null : it.id });
            } catch (er) { K.toast(er.message, 'error'); }
            paint();
          } }, using ? (it.kind === 'theme' ? 'Using · stop' : 'Showing · take off') : (it.kind === 'theme' ? 'Use theme' : 'Show it'))
          : it.kind === 'theme' ? el('div.k-two', el('button.btn.small', { title: 'See it on the whole app for a minute', onclick: () => tryTheme(it, () => confirmBuy(it, paint)) }, icon('eye'), 'Try it'),
            el('button.btn.primary.small', { onclick: () => confirmBuy(it, paint) }, K.koin(16), fmt(it.price)))
          : el('button.btn.primary.small', { onclick: () => confirmBuy(it, paint) }, K.koin(16), fmt(it.price));
        return el('div.k-item.glass.mk' + (own ? '.own' : ''), pic, el('div.k-item-t', el('b', { text: it.name }), el('small.k-by', { text: `${MK_KIND[it.kind] || ''} by ${it.by?.name || 'a Koru creator'}` }), it.about ? el('small.muted', { text: it.about }) : null, el('small.k-worth2', { text: '≈ ' + money(it.price) })), act);
      };
      const mkSec = market.length ? el('div.k-sec', el('div.section', el('h2', { text: 'Made by creators' }), el('span.muted', { text: 'Made by Koru creators and checked by the Koru team. The creator gets 90% of the Koins.' })), el('div.k-grid', ...market.map(mkCard))) : null;
      box.replaceChildren(mkSec, ...SECTIONS.map(([k, n, sub]) => { const list = items.filter(i => i.kind === k); return list.length ? el('div.k-sec', el('div.section', el('h2', { text: n }), sub ? el('span.muted', { text: sub }) : null), el('div.k-grid', ...list.map(card))) : null; }).filter(Boolean),
        el('p.muted.k-fine', { text: 'Bought items stay on your account, in Koru Reader and Koru Studio. Prices are set by Koru and can change; what you bought stays yours.' }));
    };
    paint();
  };

  // ---------- how Koins show elsewhere ----------
  // the frame and name effect someone shows (from their profile; set only through the server, which checks they own it)
  // Creator items (Koru Market) bring their picture or colours along; the server checked them, and they're checked again
  // here before they go into a style (only a picture on Koru's server, only #rrggbb colours).
  const MK = /\.mk-[a-z0-9]{10}$/, HEXC = /^#[0-9a-f]{6}$/i, MKPIC = /^https?:\/\/[a-z0-9.:-]{1,80}\/v1\/market\/pic\/mk\/[a-z0-9.-]{1,40}\/[a-z0-9]{8,24}\.(png|webp|gif)$/i;
  const grad = c => { c = (Array.isArray(c) ? c : []).filter(x => HEXC.test(x || '')).slice(0, 3); return c.length >= 2 ? { '--lk-g': `linear-gradient(90deg, ${[...c, c[0]].join(', ')})` } : {}; };
  // earned badges (koru-api badges.js): the server works them out, so they're real; the app only draws them
  const EARNED = {
    team: ['🛡️', 'Koru team', 'Part of the team that runs Koru'], creator: ['✍️', 'Creator', 'Has a published work on Koru'],
    supporter: ['💜', 'Supporter', 'Bought Koins and helps keep Koru going'], early: ['🌱', 'Early supporter', 'Joined Koru in 2026'],
    streak365: ['🔥', '365-day streak', 'Read every day for a year'], streak100: ['🔥', '100-day streak', 'Read 100 days in a row'],
    streak30: ['🔥', '30-day streak', 'Read 30 days in a row'], streak7: ['🔥', '7-day streak', 'Read 7 days in a row'],
    ch5000: ['📚', '5,000 chapters', 'Read 5,000 chapters'], ch1000: ['📚', '1,000 chapters', 'Read 1,000 chapters'], ch100: ['📚', '100 chapters', 'Read 100 chapters']
  };
  K.EARNED = EARNED;
  K.koinLook = {
    face: p => { const f = p?.look?.frame; return !f ? '' : MK.test(f) ? (MKPIC.test(p.look.frameImg || '') ? '.lk-pic' : '') : '.lk-' + f.replace('.', '-'); },   // a class for K.el specs
    vars: p => { const l = p?.look || {}, o = {}; if (HEXC.test(l.frameColor || '')) o['--lk-c'] = l.frameColor; if (MK.test(l.frame || '') && MKPIC.test(l.frameImg || '')) o['--lk-img'] = `url("${l.frameImg}")`; return o; },   // for the face's style
    name: p => { const n = p?.look?.name; return !n ? '' : MK.test(n) ? (grad(p.look.nameColors)['--lk-g'] ? '.lk-grad' + (p.look.nameMove ? '.lk-move' : '') : '') : '.lk-' + n.replace('.', '-'); },
    nameVars: p => MK.test(p?.look?.name || '') ? grad(p.look.nameColors) : {},   // a creator name effect's colours, for the name's style
    badge: p => MKPIC.test(p?.look?.badgeImg || '') ? el('img.lk-badge', { src: p.look.badgeImg, alt: 'Badge', title: 'Badge', loading: 'lazy' }) : null,
    // earned badges next to a name: the first few (max), or all of them with their names (named, for profile cards)
    earned: (p, max = 3, named = false) => {
      const ids = (Array.isArray(p?.earned) ? p.earned : []).filter(id => EARNED[id]).slice(0, named ? 20 : max);
      if (!ids.length) return null;
      return el('span.lk-earned' + (named ? '.named' : ''), ...ids.map(id => { const [e, n, about] = EARNED[id]; return el('span.lk-e', { title: n + ': ' + about, 'aria-label': n }, e, named ? el('small', { text: n }) : null); }));
    }
  };
  // ---------- your Koins at the top right of every page (not while reading); a tap opens the wallet ----------
  // On a phone it sits in the top bar (android.js); in Studio it's at the top of its pages.
  const top = el('a.k-top', { href: '#/wallet' });
  const topNum = n => n < 1e5 ? fmt(n) : short(n);   // 12,345 in full, 1.2M and 1B shortened
  function paintChip() {
    // on a PC's Library it sits just under Check updates; everywhere else at the top right
    const lib = !document.documentElement.classList.contains('android') && [...document.querySelectorAll('.lib-check')].find(b => !b.closest('.view.leave'))?.parentNode;
    const home = document.querySelector('.an-top .an-acts') || lib || document.querySelector('.main, #main');
    if (home && top.parentNode !== home) home.prepend(top);
    const n = signedIn() && S.wallet ? S.wallet.balance : null;
    top.replaceChildren(K.koin(20), el('b', { text: n === null ? 'Koins' : topNum(n) }));
    top.title = n === null ? 'Your Koru Wallet' : `Your Koru Wallet: ${fmt(n)} Koins`;
    top.setAttribute('aria-label', top.title);
    const r = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0];
    top.classList.toggle('on', r === 'wallet' || r === 'store');
  }
  // streak restores bought with Koins (lively.js asks before using the free ones up)
  K.koinRestores = { left: () => S.owned?.restore || 0, use: async n => { for (let i = 0; i < n; i++) { const j = await T().api('/v1/koins/use', { method: 'POST', body: { item: 'restore' } }); S.owned = j.owned; } } };
  K.koins = { load, rates, money, fmt, state: S, applyTheme, setLook, amountEl, paintChip };
  // keep the balance fresh after sign-in, when you come back to Koru and as you move between pages
  const quiet = () => { if (!signedIn()) { S.wallet = null; return paintChip(); } if (!S.loaded || Date.now() - S.loaded > 60e3) load().catch(() => {}); else paintChip(); };
  addEventListener('focus', quiet); addEventListener('hashchange', quiet); document.addEventListener('koru-ready', () => setTimeout(quiet, 800));
  setTimeout(quiet, 2500); setTimeout(paintChip, 300);
})();
