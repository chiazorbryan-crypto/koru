// Koru Wrapped: a look back at a month or a year of reading, saved as a picture if you like.
// Also "Surprise me" (a random series you don't have yet) and "Today's pick" (one suggestion a day).
// Smoothness: only transform/opacity animate (wrapped.css), entrances run once, nothing reads layout in a loop.
'use strict';
(function () {
  const { icon } = K;
  // K.el, plus `vars` for CSS custom properties (style['--x'] = … doesn't set them; setProperty does)
  const el = (spec, props, ...kids) => {
    if (!props || typeof props !== 'object' || !props.vars) return K.el(spec, props, ...kids);
    const { vars, ...rest } = props, n = K.el(spec, rest, ...kids);
    for (const [k, v] of Object.entries(vars)) n.style.setProperty(k, String(v));
    return n;
  };
  const P = id => K.providers?.[id];
  const DAY = 864e5;

  // ---------- small helpers ----------
  const fmt = ms => { const m = Math.round((ms || 0) / 60000); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm'; };
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));
  const hourLabel = h => new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' });
  const hourMood = h => h < 5 ? 'Night owl' : h < 9 ? 'Early bird' : h < 12 ? 'Morning reader' : h < 17 ? 'Afternoon reader' : h < 21 ? 'Evening reader' : 'Late-night reader';
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} }
  };
  const inLib = (provider, slug) => !!K.data.library?.[K.key(provider, slug)];
  const blocked = (provider, slug) => { const f = K.flag(provider, slug); return !!(f.trash || f.hidden); };
  const seriesHref = (provider, slug) => `#/series/${provider}/${encodeURIComponent(slug)}`;
  // a small string hash, so the daily pick is the same all day
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  const popular = (p, page) => K.cached(`l:${p.id}:popular:${page}`, 5 * 60e3, () => p.list({ sort: 'popular', page }));

  // ---------- the numbers for a period ----------
  function periodRange(kind) {
    const now = new Date(); now.setHours(0, 0, 0, 0);
    if (kind === 'year' || /^y:\d{4}$/.test(kind)) {   // this year, or a given one (the story in January looks back at the year before)
      const y = kind === 'year' ? now.getFullYear() : Number(kind.slice(2)), start = new Date(y, 0, 1), end = new Date(y, 11, 31);
      return { start, end, name: String(y), label: String(y), file: String(y) };
    }
    const back = kind === 'last' ? 1 : 0;
    const start = new Date(now.getFullYear(), now.getMonth() - back, 1), end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
    return { start, end, name: start.toLocaleDateString(undefined, { month: 'long' }), label: start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      file: start.getFullYear() + '-' + String(start.getMonth() + 1).padStart(2, '0') };
  }

  function crunch(kind) {
    const r = periodRange(kind);
    const st = (K.statsAll?.() || K.data.stats) || {}, days = st.days || {}, meta = st.series || {};
    const from = K.dayKey(r.start), to = K.dayKey(r.end);
    const inRange = Object.entries(days).filter(([d]) => d >= from && d <= to);
    let total = 0, chapters = 0, daysRead = 0, busiest = null, hasHours = false;
    const per = {}, hours = new Array(24).fill(0);
    for (const [d, x] of inRange) {
      total += x.ms || 0; chapters += x.ch || 0;
      if ((x.ms || 0) >= 60000 || x.ch) daysRead++;
      if ((x.ms || 0) > 0 && (!busiest || x.ms > busiest.ms)) busiest = { day: d, ms: x.ms, ch: x.ch || 0 };
      for (const [k, ms] of Object.entries(x.s || {})) (per[k] ||= { ms: 0, ch: 0 }).ms += ms;
      for (const [k, n] of Object.entries(x.c || {})) (per[k] ||= { ms: 0, ch: 0 }).ch += n;
      if (x.h && typeof x.h === 'object') for (const [h, ms] of Object.entries(x.h)) { const i = Number(h); if (i >= 0 && i < 24 && ms > 0) { hours[i] += ms; hasHours = true; } }
    }
    const seriesList = Object.entries(per).filter(([, x]) => x.ms >= 60000 || x.ch).sort((a, b) => b[1].ms - a[1].ms || b[1].ch - a[1].ch)
      .map(([k, x]) => {
        const m = meta[k] || {}, [provider, ...rest] = k.split(':'), slug = m.slug || rest.join(':');
        return { key: k, provider, slug, title: m.title || K.data.library?.[k]?.title || K.data.history?.[k]?.title || slug,
          cover: m.cover || K.data.library?.[k]?.cover || K.data.history?.[k]?.cover || null, ms: x.ms, ch: x.ch };
      });
    // favourite source: the one you spent the most time in
    const bySrc = {};
    for (const s of seriesList) { const b = bySrc[s.provider] ||= { id: s.provider, ms: 0, n: 0 }; b.ms += s.ms; b.n++; }
    const fav = Object.values(bySrc).sort((a, b) => b.ms - a.ms)[0] || null;
    // best streak inside the period: days in a row with a minute or more
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const last = r.end > today ? today : r.end;
    let best = { n: 0 }, run = 0, runStart = null;
    for (let d = new Date(r.start); d <= last; d.setDate(d.getDate() + 1)) {
      if ((days[K.dayKey(d)]?.ms || 0) >= 60000) {
        if (!run) runStart = new Date(d);
        run++;
        if (run > best.n) best = { n: run, start: runStart, end: new Date(d) };
      } else run = 0;
    }
    const spanDays = Math.max(1, Math.round((last - r.start) / DAY) + 1);
    // badges earned in the period
    const endMs = r.end.getTime() + DAY;
    const defs = K.lively?.BADGES || [];
    const badges = Object.entries(st.badges || {})
      .map(([id, at]) => ({ id, at: typeof at === 'number' ? at : Date.parse(at) }))
      .filter(b => b.at >= r.start.getTime() && b.at < endMs)
      .sort((a, b) => a.at - b.at)
      .map(b => { const d = defs.find(x => x.id === b.id); return { id: b.id, at: b.at, e: d?.e || '🏅', name: d?.name || b.id, desc: d?.desc || '' }; });
    const peak = hasHours ? hours.indexOf(Math.max(...hours)) : -1;
    return { r, total, chapters, daysRead, busiest, seriesList, fav, best, spanDays, badges, hours, hasHours, peak,
      empty: total < 60000 && !chapters };
  }

  // ---------- the page ----------
  K.views = K.views || {};
  K.views.wrapped = async function (root, r, alive) {
    let kind = sessionStorage.getItem('koru-wrapp') || 'month';
    if (!['month', 'last', 'year'].includes(kind)) kind = 'month';
    let data = null;
    const save = el('button.btn', { title: 'Save this as a picture', onclick: () => saveImage(data, save) }, icon('download'), 'Save as image');
    const story = el('button.btn.primary', { title: 'Watch it as a story, slide by slide', onclick: () => K.story?.play(kind) }, icon('play'), 'Watch the story');
    root.append(el('div.head.wr-head',
      el('a.btn.icon', { href: '#/stats', title: 'Back to Stats', 'aria-label': 'Back to Stats' }, icon('back')),
      el('div', el('h1', { text: 'Koru Wrapped' }), el('div.sub', { text: 'Your reading, all wrapped up' })),
      el('div.sp'), story, save));
    const pick = (K.segmented || fallbackSeg)([['month', 'This month'], ['last', 'Last month'], ['year', 'This year']], kind, v => {
      kind = v; sessionStorage.setItem('koru-wrapp', v); draw();
    });
    const body = el('div.wr-body');
    root.append(el('div.row.wr-bar', pick), body);

    function draw() {
      data = crunch(kind);
      save.disabled = data.empty; story.disabled = data.empty;
      if (data.empty) {
        body.replaceChildren(el('div.empty.wr-empty', K.fox(),
          el('h3', { text: kind === 'year' ? 'Nothing read this year yet' : `Nothing read in ${data.r.name} yet` }),
          el('p', { text: 'Open a chapter and read for a bit. Your Wrapped fills in as you go.' }),
          el('div.row', { style: { justifyContent: 'center' } }, el('a.btn.primary', { href: '#/explore' }, icon('explore'), 'Find something'))));
        return;
      }
      let i = 0;
      const card = (cls, ic, title, ...kids) => el('div.glass.wr-card' + (cls ? '.' + cls : ''), { vars: { '--i': ++i } },
        el('div.wr-c', el('h3', icon(ic), title), ...kids));
      const cards = [
        topCard(card), favCard(card), dayCard(card), streakCard(card), clockCard(card), badgeCard(card)
      ];
      body.replaceChildren(hero(), el('div.wr-grid', ...cards));
    }

    function hero() {
      const d = data;
      return el('div.wr-hero',
        K.fox('wr-fox'),
        el('div.wr-k', { text: 'Koru Wrapped · ' + d.r.label }),
        el('h2', { text: `Your ${d.r.name} in Koru` }),
        el('div.wr-big', { text: fmt(d.total) }),
        el('div.wr-cap', { text: `of reading, ${d.total / d.spanDays < 60000 ? "under a minute" : "about " + fmt(d.total / d.spanDays)} a day` }),
        el('div.wr-nums',
          num(d.chapters, d.chapters === 1 ? 'chapter' : 'chapters'),
          num(d.seriesList.length, d.seriesList.length === 1 ? 'series' : 'series'),
          num(d.daysRead, d.daysRead === 1 ? 'day read' : 'days read')));
    }
    const num = (n, label) => el('div.wr-num', el('b', { text: String(n) }), el('small', { text: label }));

    function topCard(card) {
      const top = data.seriesList.slice(0, 5);
      if (!top.length) return card('wr-wide', 'chart', 'Top series', el('p.wr-note', { text: 'Finish a chapter or read for a minute and your top series show up here.' }));
      const best = top[0].ms || 1;
      return card('wr-wide', 'chart', top.length > 1 ? `Your top ${top.length}` : 'Your top series',
        el('div.wr-top', ...top.map((s, j) => el('a.wr-row', { href: seriesHref(s.provider, s.slug), vars: { '--j': j } },
          el('span.wr-rank', { text: String(j + 1) }),
          el('div.wr-th', K.img(s.cover, '', '', 48)),
          el('div.wr-tinfo', el('b', { text: s.title }),
            el('small.muted', { text: (P(s.provider)?.name || s.provider) + (s.ch ? ' · ' + plural(s.ch, 'chapter') : '') }),
            el('div.wr-tbar', el('i', { vars: { '--w': Math.max(0.02, s.ms / best).toFixed(3) } }))),
          el('b.wr-time', { text: fmt(s.ms) })))));
    }
    function favCard(card) {
      const f = data.fav;
      if (!f) return card('', 'explore', 'Favourite source', el('p.wr-note', { text: 'Read a little more to find out.' }));
      const share = data.total ? Math.round(f.ms / data.total * 100) : 0;
      const p = P(f.id);
      return card('', 'explore', 'Favourite source',
        el('div.wr-val', el('i.wr-dot', { style: { background: p?.hue || 'var(--accent-solid)' } }), p?.name || f.id),
        el('p.wr-note', { text: `${fmt(f.ms)} there${share ? `, ${share}% of your reading` : ''} · ${plural(f.n, 'series', 'series')}` }));
    }
    function dayCard(card) {
      const b = data.busiest;
      if (!b) return card('', 'clock', 'Busiest day', el('p.wr-note', { text: 'No full reading day yet.' }));
      const d = new Date(b.day + 'T00:00');
      return card('', 'clock', 'Busiest day',
        el('div.wr-val', { text: d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) }),
        el('p.wr-note', { text: fmt(b.ms) + ' of reading' + (b.ch ? ' · ' + plural(b.ch, 'chapter') : '') }));
    }
    function streakCard(card) {
      const s = data.best;
      const short = d => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
      return card('', 'sparkle', 'Best streak',
        el('div.wr-val', { text: s.n ? plural(s.n, 'day') + ' in a row' : 'No streak yet' }),
        el('p.wr-note', { text: s.n > 1 ? `${short(s.start)} – ${short(s.end)}, a minute or more each day` : s.n === 1 ? short(s.start) + '. Read two days running to start a streak.' : 'Read a minute or more on days in a row to build one.' }));
    }
    function clockCard(card) {
      if (!data.hasHours) return card('', 'clock', 'Reading clock', el('p.wr-note', { text: 'This fills in as you read. Koru now notes the time of day you read, so check back soon.' }));
      const max = Math.max(...data.hours) || 1;
      return card('', 'clock', 'Reading clock',
        el('div.wr-val', { text: hourMood(data.peak) }),
        el('p.wr-note', { text: 'You read the most around ' + hourLabel(data.peak) }),
        el('div.wr-clock', ...data.hours.map((ms, h) => el('div.wr-hb' + (h === data.peak ? '.peak' : ''), { title: hourLabel(h) + ': ' + (ms ? fmt(ms) : 'no reading'), vars: { '--j': h } },
          el('i', { vars: { '--h': ms ? Math.max(0.06, ms / max).toFixed(3) : '0.03' } })))),
        el('div.wr-ticks', ...[0, 6, 12, 18].map(h => el('span', { text: hourLabel(h) }))));
    }
    function badgeCard(card) {
      const b = data.badges;
      return card(b.length > 3 ? 'wr-wide' : '', 'check', b.length ? `Badges earned · ${b.length}` : 'Badges',
        b.length ? el('div.wr-badges', ...b.map(x => el('div.wr-badge', { title: x.desc },
          el('span.e', { text: x.e }), el('span', el('b', { text: x.name }), el('small.muted', { text: new Date(x.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) })))))
          : el('p.wr-note', { text: 'No new badges this time. Keep reading and they turn up.' }));
    }

    draw();
  };

  // only used if views.js didn't provide K.segmented
  function fallbackSeg(options, value, onChange) {
    const seg = el('div.row');
    const paint = v => [...seg.children].forEach(b => b.classList.toggle('on', b.dataset.v === v));
    for (const [v, label] of options) seg.append(el('button.chip', { dataset: { v }, onclick: () => { paint(v); onChange(v); } }, label));
    paint(value);
    return seg;
  }

  // ---------- Save as image: the page itself, drawn on a canvas ----------
  const hexOk = c => typeof c === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim());
  function themeColors() {
    let c = {};
    try { c = K.theme?.current?.().colors || {}; } catch {}
    const sc = K.data.settings?.theme?.colors || {};
    const pick = (k, def) => { const v = (c[k] || sc[k])?.[0]; return hexOk(v) ? v.trim() : def; };
    return { a1: pick('accent', '#8f7dff'), a2: pick('accent2', '#38d6ff'), bg: pick('bg', '#07081a'), bg2: pick('bg2', null) };
  }
  function lum(hex) {
    let h = hex.replace('#', ''); if (h.length === 3) h = [...h].map(x => x + x).join('');
    const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function fit(ctx, text, maxW) {
    text = String(text || '');
    if (ctx.measureText(text).width <= maxW) return text;
    let lo = 0, hi = text.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid; else hi = mid - 1; }
    return text.slice(0, lo).trimEnd() + '…';
  }
  async function loadCover(src) {
    if (!src) return null;
    try {
      const res = await withTimeout(fetch(/^https:\/\//.test(src) ? K.viaKoru(src) : src), 10000);
      if (!res.ok) return null;
      return await createImageBitmap(await res.blob());
    } catch { return null; }
  }
  async function saveImage(d, btn) {
    if (!d || d.empty) return;
    const label = btn.lastChild;
    btn.disabled = true; btn.classList.add('wr-busy'); if (label) label.textContent = 'Drawing…';
    try {
      const blob = await pageImage(d);
      const url = URL.createObjectURL(blob);
      const a = el('a', { href: url, download: `koru-wrapped-${d.r.file}.png` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      K.toast('Saved your Wrapped picture', 'ok');
    } catch (e) {
      K.toast(e?.message || 'Couldn\'t save the picture.', 'error');
    } finally {
      btn.disabled = false; btn.classList.remove('wr-busy'); if (label) label.textContent = 'Save as image';
    }
  }
  // the Wrapped page as you see it: the big coloured card, your top series, the four cards and the badges, in your theme's colours.
  // Drawn, not photographed, so it works the same on a PC and a phone and never shows anything else on the screen.
  async function pageImage(d) {
    const S = 2, W = 1200, X = 40, IW = W - X * 2, GAP = 14;
    const css = getComputedStyle(document.documentElement), v = (k, def) => { const x = css.getPropertyValue(k).trim(); return x && !/var\(/.test(x) ? x : def; };
    const col = themeColors(), light = lum(col.bg) > 0.5;
    const a1 = v('--accent', col.a1), a2 = v('--accent2', col.a2), solid = v('--accent-solid', a1), onAcc = v('--on-accent', '#fff');
    const text = v('--text', light ? '#15162a' : '#f3f4ff'), muted = v('--muted', light ? 'rgba(21,22,42,.6)' : 'rgba(196,199,238,.7)');
    const glass = v('--glass', light ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.08)'), edge = v('--edge', 'rgba(255,255,255,.18)'), radius = Math.min(28, parseFloat(v('--radius', '18')) || 18);
    let font = 'Segoe UI Variable Display, Segoe UI, system-ui, sans-serif', tfont = font;
    try { const f = v('--font', ''); if (f) font = f; const t = v('--title-font', ''); if (t) tfont = t; } catch {}
    const F = (w, s, t) => `${w} ${s}px ${t ? tfont : font}`;
    const top = d.seriesList.slice(0, 5), covers = await Promise.all(top.map(s => loadCover(s.cover)));
    const m = document.createElement('canvas').getContext('2d');
    const wrap = (t, w, f) => { m.font = f; const out = []; let line = ''; for (const word of String(t).split(' ')) { const tryL = line ? line + ' ' + word : word; if (m.measureText(tryL).width > w && line) { out.push(line); line = word; } else line = tryL; } if (line) out.push(line); return out; };
    const short = x => x.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

    // the four small cards: [title, big text, note, extra height]
    const cw4 = (IW - GAP * 3) / 4, f = d.fav, fp = f && P(f.id), b = d.busiest, s = d.best;
    const small = [
      ['FAVOURITE SOURCE', f ? (fp?.name || f.id) : '', f ? `${fmt(f.ms)} there${d.total ? `, ${Math.round(f.ms / d.total * 100)}% of your reading` : ''} · ${plural(f.n, 'series', 'series')}` : 'Read a little more to find out.', 0, f ? (fp?.hue || solid) : null],
      ['BUSIEST DAY', b ? new Date(b.day + 'T00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) : '', b ? fmt(b.ms) + ' of reading' + (b.ch ? ' · ' + plural(b.ch, 'chapter') : '') : 'No full reading day yet.', 0],
      ['BEST STREAK', s.n ? plural(s.n, 'day') + ' in a row' : 'No streak yet', s.n > 1 ? `${short(s.start)} – ${short(s.end)}, a minute or more each day` : s.n === 1 ? short(s.start) + '. Read two days running to start a streak.' : 'Read a minute or more on days in a row to build one.', 0],
      ['READING CLOCK', d.hasHours ? hourMood(d.peak) : '', d.hasHours ? 'You read the most around ' + hourLabel(d.peak) : 'This fills in as you read.', d.hasHours ? 104 : 0]
    ].map(c => ({ c, big: c[1] ? wrap(c[1], cw4 - 36 - (c[4] ? 22 : 0), F(700, 23, 1)) : [], note: wrap(c[2], cw4 - 36, F(400, 14)) }));
    const smallH = Math.max(...small.map(x => 18 + 22 + x.big.length * 29 + (x.big.length ? 8 : 0) + x.note.length * 20 + x.c[3] + 18));
    // badges, as chips that wrap to new lines
    m.font = F(700, 15); const chips = []; let cx = 0, cy = 0;
    for (const x of d.badges) { const w = 8 + 26 + 10 + Math.max(m.measureText(x.name).width, 50) + 14; if (cx && cx + w > IW - 36) { cx = 0; cy += 52; } chips.push({ x, at: [cx, cy], w }); cx += w + 8; }
    const badgeH = 18 + 30 + (chips.length ? cy + 44 : 22) + 18;
    const heroH = 286, topH = 18 + 30 + (top.length ? top.length * 82 : 24) + 14;
    const H = X + heroH + GAP + topH + GAP + smallH + GAP + badgeH + 70;

    const cv = document.createElement('canvas'); cv.width = W * S; cv.height = H * S;
    const ctx = cv.getContext('2d'); ctx.scale(S, S); ctx.textBaseline = 'alphabetic';
    const grad = (x, y, w, h) => { const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, a1); g.addColorStop(1, a2); return g; };
    const panel = (x, y, w, h) => { rr(ctx, x, y, w, h, radius); ctx.fillStyle = glass; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = edge; ctx.stroke(); };
    const T = (t, x, y, f2, c, maxW) => { ctx.font = f2; ctx.fillStyle = c; ctx.fillText(maxW ? fit(ctx, t, maxW) : t, x, y); };
    const head = (t, x, y) => { ctx.save(); ctx.font = F(700, 12); ctx.fillStyle = muted; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '1px'; ctx.fillText(t, x, y); ctx.restore(); };

    // the background, like the app's: theme colour and two soft glows
    ctx.fillStyle = col.bg; ctx.fillRect(0, 0, W, H);
    if (col.bg2) { const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, col.bg); g.addColorStop(1, col.bg2); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
    const glow = (x, y, r, c, al) => { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, c); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.globalAlpha = al; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; };
    glow(W * .55, H * .4, 520, a1, light ? .25 : .35); glow(W * .9, H * .85, 480, a2, light ? .2 : .3);

    // the big coloured card
    let y = X;
    ctx.save(); ctx.shadowColor = a1; ctx.shadowBlur = 40; ctx.shadowOffsetY = 18; rr(ctx, X, y, IW, heroH, radius * 1.25); ctx.fillStyle = grad(X, y, IW, heroH); ctx.globalAlpha = .55; ctx.fill(); ctx.restore();
    rr(ctx, X, y, IW, heroH, radius * 1.25); ctx.fillStyle = grad(X, y, IW, heroH); ctx.fill();
    ctx.save(); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '1.2px'; T('KORU WRAPPED · ' + d.r.label.toUpperCase(), X + 30, y + 44, F(700, 12), onAcc); ctx.restore();
    T(`Your ${d.r.name} in Koru`, X + 30, y + 90, F(700, 33, 1), onAcc, IW - 60);
    T(fmt(d.total), X + 28, y + 168, F(800, 68, 1), onAcc);
    ctx.globalAlpha = .88; T(`of reading, ${d.total / d.spanDays < 60000 ? 'under a minute' : 'about ' + fmt(d.total / d.spanDays)} a day`, X + 30, y + 196, F(400, 15), onAcc); ctx.globalAlpha = 1;
    let nx = X + 30; for (const [n, l] of [[d.chapters, d.chapters === 1 ? 'chapter' : 'chapters'], [d.seriesList.length, 'series'], [d.daysRead, d.daysRead === 1 ? 'day read' : 'days read']]) {
      T(String(n), nx, y + 246, F(700, 26, 1), onAcc); ctx.globalAlpha = .88; T(l, nx, y + 266, F(400, 13), onAcc); ctx.globalAlpha = 1;
      ctx.font = F(700, 26, 1); const w1 = ctx.measureText(String(n)).width; ctx.font = F(400, 13); nx += Math.max(w1, ctx.measureText(l).width) + 34;
    }
    y += heroH + GAP;

    // your top series
    panel(X, y, IW, topH); head(top.length > 1 ? `YOUR TOP ${top.length}` : 'YOUR TOP SERIES', X + 20, y + 34);
    const best = top[0]?.ms || 1;
    top.forEach((s, j) => {
      const ry = y + 48 + j * 82, ix = X + 20;
      T(String(j + 1), ix + 6, ry + 41, F(800, 16), j === 0 ? solid : muted);
      ctx.save(); rr(ctx, ix + 36, ry + 4, 48, 66, 9); ctx.clip(); const bm = covers[j];
      if (bm) { const sc = Math.max(48 / bm.width, 66 / bm.height); ctx.drawImage(bm, ix + 36 + (48 - bm.width * sc) / 2, ry + 4 + (66 - bm.height * sc) / 2, bm.width * sc, bm.height * sc); } else { ctx.fillStyle = glass; ctx.fillRect(ix + 36, ry + 4, 48, 66); }
      ctx.restore();
      ctx.font = F(700, 15); const tw = ctx.measureText(fmt(s.ms)).width, tx = ix + 98, bw = IW - 20 - 98 - tw - 40;
      T(s.title, tx, ry + 26, F(700, 15), text, bw); T((P(s.provider)?.name || s.provider) + (s.ch ? ' · ' + plural(s.ch, 'chapter') : ''), tx, ry + 45, F(400, 13), muted, bw);
      rr(ctx, tx, ry + 54, bw, 5, 2.5); ctx.fillStyle = light ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.08)'; ctx.fill();
      rr(ctx, tx, ry + 54, Math.max(6, bw * Math.max(.02, s.ms / best)), 5, 2.5); ctx.fillStyle = grad(tx, 0, bw, 0); ctx.fill();
      T(fmt(s.ms), X + IW - 20 - tw, ry + 42, F(700, 15), text);
    });
    bmpClose(covers);
    if (!top.length) T('Finish a chapter or read for a minute and your top series show up here.', X + 20, y + 64, F(400, 14), muted);
    y += topH + GAP;

    // the four cards
    small.forEach(({ c, big, note }, i) => {
      const x = X + i * (cw4 + GAP); panel(x, y, cw4, smallH); head(c[0], x + 18, y + 34);
      let ty = y + 34 + 34;
      if (c[4] && big.length) { ctx.beginPath(); ctx.arc(x + 24, ty - 8, 6, 0, Math.PI * 2); ctx.fillStyle = c[4]; ctx.fill(); }
      for (const l of big) { T(l, x + 18 + (c[4] ? 22 : 0), ty, F(700, 23, 1), text); ty += 29; }
      if (big.length) ty += 4;
      for (const l of note) { T(l, x + 18, ty, F(400, 14), muted); ty += 20; }
      if (c[3]) {   // the reading clock's bars
        const bx = x + 18, bwid = cw4 - 36, bh = 70, by = ty + 2, mx = Math.max(...d.hours) || 1, step = bwid / 24;
        d.hours.forEach((ms, h) => { const hh = bh * (ms ? Math.max(.06, ms / mx) : .03); rr(ctx, bx + h * step + 1, by + bh - hh, step - 3, hh, 2); ctx.fillStyle = h === d.peak ? grad(bx, by, bwid, bh) : solid; ctx.globalAlpha = h === d.peak ? 1 : .4; ctx.fill(); ctx.globalAlpha = 1; });
        [0, 6, 12, 18].forEach((h, k) => T(hourLabel(h), bx + k * bwid / 4, by + bh + 18, F(400, 11), muted));
      }
    });
    y += smallH + GAP;

    // badges
    panel(X, y, IW, badgeH); head(d.badges.length ? `BADGES EARNED · ${d.badges.length}` : 'BADGES', X + 20, y + 34);
    for (const { x: bd, at, w } of chips) {
      const px = X + 18 + at[0], py = y + 48 + at[1];
      rr(ctx, px, py, w, 44, 22); ctx.fillStyle = light ? 'rgba(0,0,0,.05)' : 'rgba(255,255,255,.07)'; ctx.fill(); ctx.strokeStyle = edge; ctx.stroke();
      T(bd.e, px + 10, py + 29, F(400, 21), text); T(bd.name, px + 44, py + 20, F(700, 15), text); T(new Date(bd.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), px + 44, py + 36, F(400, 11), muted);
    }
    if (!chips.length) T('No new badges this time. Keep reading and they turn up.', X + 20, y + 66, F(400, 14), muted);
    y += badgeH;

    ctx.textAlign = 'center'; T('Koru · Made by B0nX', W / 2, y + 44, F(600, 15), muted); ctx.textAlign = 'left';
    return new Promise((res, rej) => cv.toBlob(bl => (bl ? res(bl) : rej(new Error('Couldn\'t make the picture.'))), 'image/png'));
  }
  K.wrappedImage = pageImage;   // for tests
  const bmpClose = list => list.forEach(b => { try { b?.close?.(); } catch {} });

  // ---------- Surprise me + Today's pick ----------
  const pool = items => (items || []).filter(s => s && s.slug && s.provider && !inLib(s.provider, s.slug) && !blocked(s.provider, s.slug));

  function surpriseButton() {
    const label = el('span', { text: 'Surprise me' });
    const btn = el('button.btn.lv-surprise', { title: 'Open a random popular series you don\'t have yet', onclick: go }, icon('sparkle'), label);
    let busy = false;
    async function go() {
      if (busy) return;
      busy = true; btn.disabled = true; btn.classList.add('busy'); label.textContent = 'Looking…';
      try {
        const list = [...(K.providerList || [])];
        for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
        for (const p of list.slice(0, 4)) {
          try {
            const page = Math.random() < 0.5 ? 1 : 2;
            let res = await withTimeout(popular(p, page), 15000);
            let items = pool((res?.items || []).map(s => ({ ...s, provider: s.provider || p.id })));
            if (!items.length && page === 2) { res = await withTimeout(popular(p, 1), 15000); items = pool((res?.items || []).map(s => ({ ...s, provider: s.provider || p.id }))); }
            if (!items.length) continue;
            const s = items[Math.floor(Math.random() * items.length)];
            K.go(`/series/${s.provider}/${encodeURIComponent(s.slug)}`);
            return;
          } catch {}
        }
        K.toast('Couldn\'t reach the sources right now. Try again in a bit.', 'error');
      } finally {
        busy = false; btn.disabled = false; btn.classList.remove('busy'); label.textContent = 'Surprise me';
      }
    }
    return btn;
  }

  const DAILY = 'koru-daily', DAILY_HIDE = 'koru-daily-hide';
  async function findDaily(day) {
    try { const c = JSON.parse(store.get(DAILY) || 'null'); if (c?.day === day && c.item?.slug && K.providers?.[c.item.provider]) return c.item; } catch {}
    const list = K.providerList || [], n = list.length;
    if (!n) return null;
    const seed = hash(day);
    for (let t = 0; t < Math.min(3, n); t++) {
      const p = list[(seed + t) % n];
      try {
        const res = await withTimeout(popular(p, 1), 15000);
        const items = pool((res?.items || []).map(s => ({ ...s, provider: s.provider || p.id })));
        if (!items.length) continue;
        const s = items[hash(day + ':' + p.id) % items.length];
        const item = { provider: s.provider, slug: s.slug, title: s.title || s.slug, cover: s.cover || null };
        store.set(DAILY, JSON.stringify({ day, item }));
        return item;
      } catch {}
    }
    return null;
  }

  function dailyPick(container) {
    if (!container) return;
    const day = K.dayKey();
    if (store.get(DAILY_HIDE) === day) return;
    const idle = window.requestIdleCallback ? fn => requestIdleCallback(fn, { timeout: 2500 }) : fn => setTimeout(fn, 1200);
    idle(async () => {
      try {
        if (!container.isConnected || container.querySelector('.lv-daily')) return;
        const item = await findDaily(day);
        if (!item || !container.isConnected || container.querySelector('.lv-daily') || store.get(DAILY_HIDE) === day) return;
        const open = () => K.go(`/series/${item.provider}/${encodeURIComponent(item.slug)}`);
        const box = el('div.lv-daily',
          el('div.lv-cv', { onclick: open, title: 'Open ' + item.title }, K.img(item.cover, item.title, '', 60)),
          el('div.lv-info',
            el('div.lv-k', icon('sparkle'), 'Today\'s pick'),
            el('b.lv-t', { text: item.title, title: item.title }),
            el('small.muted', { text: (P(item.provider)?.name || item.provider) + (inLib(item.provider, item.slug) ? ' · in your favourites' : ' · popular right now') }),
            el('div.row.lv-act', el('button.btn.small.primary', { onclick: open }, icon('play'), 'Take a look'))),
          el('button.lv-x', { title: 'Hide for today', 'aria-label': 'Hide for today', onclick: e => {
            e.stopPropagation(); store.set(DAILY_HIDE, day);
            box.classList.add('lv-out'); setTimeout(() => box.remove(), 260);
          } }, icon('x')));
        container.append(box);
      } catch {}
    });
  }

  K.lively2 = { surpriseButton, dailyPick, crunch };
})();
