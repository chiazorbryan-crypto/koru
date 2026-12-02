// Koru Wrapped, the story: your year (or month) as full-screen slides you tap through, like the wrapped stories of music apps.
// It turns up by itself on the Library from 8 December to 15 January (the year just read), and plays from the Wrapped page any time.
// Tap or click the right side for the next slide and the left for the one before, hold to pause, arrows and Space work, Esc or Back closes.
// Nothing is sent anywhere: it's drawn from the stats on this device (and your other devices', with sync).
'use strict';
(function () {
  const { el, icon } = K, S = K.story = {}, SEEN = 'koru-wrapped-story', TIME = 6500;
  const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const fmtH = ms => { const m = Math.round((ms || 0) / 60000); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm'; };
  const P = id => K.providers?.[id], plural = (n, one, many) => n.toLocaleString() + ' ' + (n === 1 ? one : (many || one + 's'));
  const hourLabel = h => new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' });
  const mood = h => h < 5 ? ['Night owl', 'The pages are quiet and so is everyone else.'] : h < 9 ? ['Early bird', 'A chapter before the day starts.'] : h < 12 ? ['Morning reader', 'Coffee and a chapter.'] : h < 17 ? ['Afternoon reader', 'A break well spent.'] : h < 21 ? ['Evening reader', 'The day is done, the story isn\'t.'] : ['Late-night reader', 'Just one more chapter. Again.'];
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  S.now = () => new Date();   // tests move the date

  // the year a story is waiting for: 8 December to 15 January
  S.season = (d = S.now()) => d.getMonth() === 11 && d.getDate() >= 8 ? d.getFullYear() : d.getMonth() === 0 && d.getDate() <= 15 ? d.getFullYear() - 1 : null;
  const yearData = y => K.lively2?.crunch?.('y:' + y);
  // months of a year, for the bar chart
  function months(y) {
    const days = ((K.statsAll?.() || K.data.stats) || {}).days || {}, out = new Array(12).fill(0);
    for (const [d, x] of Object.entries(days)) if (d.startsWith(y + '-')) out[Number(d.slice(5, 7)) - 1] += x.ms || 0;
    return out;
  }

  // ---------- the card on the Library ----------
  S.prompt = container => {
    try {
      const y = S.season(); if (!y || !container) return; const d = yearData(y); if (!d || d.empty) return;
      const seen = ls.get(SEEN, {}); if (seen[y] === 'hidden' || container.querySelector('.ws-card')) return;
      const card = el('div.ws-card', { role: 'region', 'aria-label': `Your ${y} Wrapped` },
        el('div.ws-card-t', el('small', { text: 'Koru Wrapped' }), el('b', { text: seen[y] ? `Your ${y} Wrapped` : `Your ${y} Wrapped is here` }), el('span', { text: `${fmtH(d.total)} of reading, ${plural(d.chapters, 'chapter')}. See how your year went.` })),
        el('div.row.ws-card-b', el('button.btn.primary', { type: 'button', onclick: () => S.play('y:' + y) }, icon('play'), seen[y] ? 'Watch again' : 'Watch it'),
          el('button.btn.icon', { type: 'button', title: 'Hide until next year', 'aria-label': 'Hide until next year', onclick: () => { ls.set(SEEN, { ...ls.get(SEEN, {}), [y]: 'hidden' }); card.remove(); } }, icon('x'))));
      container.prepend(card);
    } catch {}
  };

  // ---------- the story ----------
  S.play = kind => {
    if (document.querySelector('.ws')) return;
    const d = K.lively2.crunch(kind); if (!d || d.empty) { K.toast('Nothing read in that time yet.', 'error'); return; }
    const year = /^y:/.test(kind) || kind === 'year', y = d.r.file.slice(0, 4);
    if (/^y:/.test(kind)) ls.set(SEEN, { ...ls.get(SEEN, {}), [y]: ls.get(SEEN, {})[y] || 'seen' });
    const slides = build(d, year, y), bars = el('div.ws-bars', slides.map(() => el('i', el('b')))), stage = el('div.ws-stage');
    const close = el('button.ws-x', { type: 'button', title: 'Close (Esc)', 'aria-label': 'Close' }, icon('x')), pauseB = el('button.ws-x.ws-p', { type: 'button', title: 'Pause (Space)', 'aria-label': 'Pause' }, icon('pause'));
    const root = el('div.ws', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Koru Wrapped ' + d.r.label, tabIndex: -1 }, bars, el('div.ws-top', el('span.ws-brand', K.fox('ws-fox'), 'Koru Wrapped'), el('span.sp'), pauseB, close), stage);
    let i = -1, t0 = 0, left = TIME, paused = false, raf = 0, holdAt = 0;
    const show = n => {
      if (n < 0) n = 0; if (n >= slides.length) { end(); return; }
      i = n; left = slides[i].time || TIME; t0 = performance.now();
      [...bars.children].forEach((b, k) => { b.className = k < i ? 'done' : k === i ? 'now' : ''; b.firstChild.style.transform = k < i ? 'scaleX(1)' : 'scaleX(0)'; });
      const s = slides[i], node = el('section.ws-slide' + (s.cls ? '.' + s.cls : ''), { style: { '--g1': s.g[0], '--g2': s.g[1] } }, ...s.body());
      stage.replaceChildren(node); root.style.setProperty('--g1', s.g[0]); root.style.setProperty('--g2', s.g[1]);
      for (const c of node.querySelectorAll('[data-count]')) count(c);
      setPause(!!s.end); pauseB.style.display = s.end ? 'none' : '';   // the last slide waits for you; any other one plays
    };
    const tick = now => {
      raf = requestAnimationFrame(tick); if (i < 0) return;
      const bar = bars.children[i]?.firstChild; if (!bar) return;
      if (paused || holdAt || document.hidden) { t0 = now - ((slides[i].time || TIME) - left); return; }
      const total = slides[i].time || TIME, done = Math.min(1, (now - t0) / total); left = total * (1 - done); bar.style.transform = `scaleX(${done})`;
      if (done >= 1) show(i + 1);
    };
    const setPause = p => { paused = p; pauseB.replaceChildren(icon(p ? 'play' : 'pause')); pauseB.title = p ? 'Play (Space)' : 'Pause (Space)'; root.classList.toggle('held', p); };
    function end() { cancelAnimationFrame(raf); removeEventListener('keydown', key, true); window.KoruBack = back0; root.classList.add('out'); setTimeout(() => root.remove(), 260); document.documentElement.classList.remove('ws-open'); }
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); } else if (e.key === 'ArrowRight') { e.preventDefault(); show(i + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); show(i - 1); } else if (e.key === ' ' && !slides[i]?.end) { e.preventDefault(); setPause(!paused); } };
    // tapping: left third back, the rest forward; holding pauses
    stage.addEventListener('pointerdown', e => { if (e.target.closest('button,a')) return; holdAt = performance.now(); if (!slides[i]?.end) root.classList.add('held'); });
    stage.addEventListener('pointerup', e => { if (e.target.closest('button,a') || !holdAt) return; const held = performance.now() - holdAt; holdAt = 0; root.classList.toggle('held', paused); if (held > 350) return; const r = stage.getBoundingClientRect(); if (e.clientX - r.left < r.width / 3) show(i - 1); else if (!slides[i]?.end) show(i + 1); });
    stage.addEventListener('pointercancel', () => { holdAt = 0; root.classList.toggle('held', paused); });
    close.onclick = end; pauseB.onclick = () => setPause(!paused);
    const back0 = window.KoruBack; window.KoruBack = () => { end(); return true; };   // the phone's Back button closes it
    addEventListener('keydown', key, true);
    document.documentElement.classList.add('ws-open'); document.body.append(root); root.focus();
    show(0); raf = requestAnimationFrame(tick);
    S.open = { show, end, get i() { return i; }, n: slides.length, slides: slides.map(s => s.id) };   // tests
  };

  function count(node) {
    const to = Number(node.dataset.count) || 0, f = node.dataset.fmt, put = v => { node.textContent = f === 'h' ? fmtH(v) : Math.round(v).toLocaleString(); };
    if (still() || to < 2) { put(to); return; }
    const t0 = performance.now(), dur = 1400; put(0);
    const step = now => { const k = Math.min(1, (now - t0) / dur); put(to * (1 - Math.pow(1 - k, 3))); if (k < 1 && node.isConnected) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  const big = (n, fmt) => el('div.ws-big', { dataset: { count: Math.round(fmt === 'h' ? n : n), ...(fmt ? { fmt } : {}) }, text: fmt === 'h' ? fmtH(n) : n.toLocaleString() });
  const line = (cls, text) => el('div.' + cls, { text });
  // a cover, or the title's first letter when there's no picture
  const cover = (s, w) => s.cover ? K.img(s.cover, s.title, '', w) : el('span.ws-letter', { text: (s.title || '?').trim().charAt(0).toUpperCase() });
  const hrs = ms => ms >= 36e5 ? Math.round(ms / 36e5).toLocaleString() + 'h' : fmtH(ms);

  // each slide: id, two colours, and what's on it. Slides without anything to say are left out.
  function build(d, year, y) {
    const theme = (() => { const css = getComputedStyle(document.documentElement), v = k => css.getPropertyValue(k).trim(); return [v('--accent') || '#8f7dff', v('--accent2') || '#38d6ff']; })();
    const G = [theme, ['#ff5f6d', '#ffc371'], ['#7f00ff', '#e100ff'], ['#00b4db', '#0083b0'], ['#f7971e', '#ffd200'], ['#11998e', '#38ef7d'], ['#fc466b', '#3f5efb'], ['#ee0979', '#ff6a00'], ['#4e54c8', '#8f94fb'], ['#e65c00', '#f9d423'], ['#c94b4b', '#4b134f']];
    const what = year ? y : d.r.name, out = [], add = (id, body, extra = {}) => out.push({ id, body, g: G[out.length % G.length], ...extra });
    const top = d.seriesList.slice(0, 5), mins = Math.round(d.total / 60000);
    add('hello', () => [el('div.ws-in', K.fox('ws-bigfox'), line('ws-k', 'Koru Wrapped'), el('h2.ws-h', { text: year ? `Your ${y} in Koru` : `Your ${d.r.name} in Koru` }), line('ws-sub', 'Let\'s look back at what you read. Tap to go on.'))], { g: theme, cls: 'hello' });
    add('time', () => [el('div.ws-in', line('ws-k', year ? `In ${y} you read for` : `In ${d.r.name} you read for`), big(mins), line('ws-unit', mins === 1 ? 'minute' : 'minutes'), line('ws-sub', `That's ${fmtH(d.total)}, about ${d.total / d.spanDays < 60000 ? 'under a minute' : fmtH(d.total / d.spanDays)} a day.` + (d.total > 864e5 ? ` More than ${Math.floor(d.total / 864e5)} whole ${Math.floor(d.total / 864e5) === 1 ? 'day' : 'days'} of reading.` : '')))]);
    add('chapters', () => [el('div.ws-in', line('ws-k', 'You finished'), big(d.chapters), line('ws-unit', d.chapters === 1 ? 'chapter' : 'chapters'), line('ws-sub', `across ${plural(d.seriesList.length, 'series', 'series')}, on ${plural(d.daysRead, 'day')} of reading.`))]);
    if (top[0]) add('top1', () => { const s = top[0]; return [s.cover ? el('div.ws-blur', K.img(s.cover, '', '', 300)) : null, el('div.ws-in', line('ws-k', 'Your number one'), el('div.ws-cover', cover(s, 300)), el('h2.ws-h.ws-title', { text: s.title }), line('ws-sub', `${fmtH(s.ms)} with it` + (s.ch ? `, ${plural(s.ch, 'chapter')}` : '') + '. Nothing else came close.'))]; }, { cls: 'cov' });
    if (top.length > 1) add('top5', () => [el('div.ws-in', line('ws-k', `Your top ${top.length}`), el('ol.ws-list', top.map((s, j) => el('li', { style: { '--j': j } }, el('span.ws-n', { text: String(j + 1) }), el('span.ws-th', cover(s, 60)), el('span.ws-li', el('b', { text: s.title }), el('small', { text: (P(s.provider)?.name || s.provider) + ' · ' + fmtH(s.ms) }))))))]);
    if (year) { const m = months(y), mx = Math.max(...m), used = m.filter(Boolean).length; if (used >= 2) { const best = m.indexOf(mx), name = new Date(2000, best, 1).toLocaleDateString(undefined, { month: 'long' }); add('months', () => [el('div.ws-in', line('ws-k', 'Your biggest month'), el('h2.ws-h', { text: name }), line('ws-sub', `${fmtH(mx)} of reading in ${name}.`), el('div.ws-months', m.map((ms, k) => el('div', { style: { '--h': ms ? Math.max(.05, ms / mx).toFixed(3) : '.02', '--j': k }, class: k === best ? 'top' : '' }, el('i'), el('small', { text: new Date(2000, k, 1).toLocaleDateString(undefined, { month: 'narrow' }) })))))]); } }
    if (d.fav) { const p = P(d.fav.id), share = d.total ? Math.round(d.fav.ms / d.total * 100) : 0; add('source', () => [el('div.ws-in', line('ws-k', 'Where you read the most'), el('h2.ws-h', { text: p?.name || d.fav.id }), line('ws-sub', `${share ? share + '% of your reading, ' : ''}${plural(d.fav.n, 'series', 'series')} there.`))]); }
    if (d.busiest) { const day = new Date(d.busiest.day + 'T00:00'); add('day', () => [el('div.ws-in', line('ws-k', 'Your biggest day'), el('h2.ws-h', { text: day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) }), line('ws-sub', `${fmtH(d.busiest.ms)} of reading` + (d.busiest.ch ? ` and ${plural(d.busiest.ch, 'chapter')}` : '') + '. What a day.'))]); }
    if (d.best.n > 1) { const sh = x => x.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); add('streak', () => [el('div.ws-in', line('ws-k', 'Your longest streak'), big(d.best.n), line('ws-unit', 'days in a row'), line('ws-sub', `${sh(d.best.start)} to ${sh(d.best.end)}, reading every single day.`))]); }
    if (d.hasHours) { const [name, why] = mood(d.peak), mx = Math.max(...d.hours) || 1; add('clock', () => [el('div.ws-in', line('ws-k', 'You\'re a'), el('h2.ws-h', { text: name }), line('ws-sub', `You read the most around ${hourLabel(d.peak)}. ${why}`), el('div.ws-clock', d.hours.map((ms, h) => el('i', { class: h === d.peak ? 'top' : '', style: { '--h': ms ? Math.max(.06, ms / mx).toFixed(3) : '.03', '--j': h } }))))]); }
    if (d.badges.length) add('badges', () => [el('div.ws-in', line('ws-k', 'Badges you earned'), big(d.badges.length), el('div.ws-badges', d.badges.slice(0, 12).map((b, j) => el('span', { style: { '--j': j }, title: b.desc }, el('i', { text: b.e }), b.name))), d.badges.length > 12 ? line('ws-sub', `and ${d.badges.length - 12} more`) : null)]);
    // the last one stays until you leave: a summary to save
    add('end', () => {
      const save = el('button.btn.primary', { type: 'button', onclick: async () => { save.disabled = true; try { const b = await K.wrappedImage(d), u = URL.createObjectURL(b), a = el('a', { href: u, download: `koru-wrapped-${d.r.file}.png` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); K.toast('Saved your Wrapped picture', 'ok'); } catch (e) { K.toast(e?.message || 'Couldn\'t save the picture.', 'error'); } save.disabled = false; } }, icon('download'), 'Save as image');
      return [el('div.ws-in.ws-sum', line('ws-k', `Koru Wrapped · ${d.r.label}`), el('div.ws-sumgrid', el('div', el('b', { text: hrs(d.total) }), el('small', { text: 'read' })), el('div', el('b', { text: d.chapters.toLocaleString() }), el('small', { text: 'chapters' })), el('div', el('b', { text: String(d.seriesList.length) }), el('small', { text: 'series' })), el('div', el('b', { text: String(d.best.n || 0) }), el('small', { text: 'best streak' }))),
        top.length ? el('ol.ws-mini', top.map(s => el('li', el('span', { text: s.title }), el('small', { text: fmtH(s.ms) })))) : null,
        el('div.row.ws-acts', save, el('button.btn', { type: 'button', onclick: () => S.open?.show(0) }, icon('refresh'), 'Watch again'), el('a.btn', { href: '#/wrapped', onclick: () => S.open?.end() }, 'See all of it')),
        line('ws-sub', 'Thanks for reading with Koru.'))];
    }, { end: true, g: theme, cls: 'endc' });
    return out;
  }
})();
