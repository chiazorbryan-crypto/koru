// Koru pages: Library, Explore, Search, Series, Downloads. (Reader and Settings have their own files.)
'use strict';
(function () {
  const { el, icon, img } = K;
  K.views = {};
  const P = id => K.providers[id];

  // ---------- shared pieces ----------
  function card(s, i = 0, extra = {}) {
    const a = el('a.card', { href: extra.href || `#/series/${s.provider}/${encodeURIComponent(s.slug)}`, style: { '--i': i } });
    const cv = el('div.cv', img(s.cover, s.title));
    cv.append(el('span.src', { text: P(s.provider)?.short || s.provider, style: { color: P(s.provider)?.hue } }));
    if (extra.newCount) cv.append(el('span.newb', { text: extra.newCount > 99 ? '99+' : String(extra.newCount), title: 'New chapters' }));
    cv.append(el('div.cap', el('div.t', { text: s.title }), el('div.s', { text: extra.sub ?? s.latest ?? s.status ?? '' })));
    const f = K.flag(s.provider, s.slug);
    if (f.completed) cv.append(el('span.ribbon', { text: 'Completed' }));
    if (f.trash) cv.append(el('span.ribbon.trash', { text: 'Absolute trash' }));
    if (f.hidden) a.classList.add('is-hidden');
    if (extra.progress != null) cv.append(el('div.prog', el('i', { style: { width: Math.round((f.completed ? 1 : extra.progress) * 100) + '%' } })));
    K.libx?.cardBadge?.(s, cv);
    a.append(cv);
    if (extra.menu) {
      const open = e => { e.preventDefault(); e.stopPropagation(); K.bookMenu(s, e, extra.onChange); };
      cv.append(el('button.more', { title: 'Options', 'aria-label': 'Options', onclick: open }, icon('more')));
      a.addEventListener('contextmenu', open);
    }
    return a;
  }

  // ---------- a small pop-up menu: items are [icon, label, action, 'danger'?] or '-' ----------
  K.popMenu = function (ev, title, items) {
    document.querySelector('.menu')?.remove();
    const menu = el('div.menu.glass', title ? el('div.menu-h', el('b', { text: title })) : null);
    for (const it of items.filter(Boolean)) {
      if (it === '-') { menu.append(el('hr')); continue; }
      const [ic, label, fn, cls] = it;
      menu.append(el('button.mi' + (cls ? '.' + cls : ''), { onclick: e => { e.stopPropagation(); close(); fn(); } }, icon(ic), label));
    }
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    const x = ev.clientX || ev.currentTarget?.getBoundingClientRect().left || 100, y = ev.clientY || ev.currentTarget?.getBoundingClientRect().bottom || 100;
    menu.style.left = Math.max(10, Math.min(x, innerWidth - r.width - 10)) + 'px';
    menu.style.top = Math.max(10, Math.min(y, innerHeight - r.height - 10)) + 'px';
    function close() { menu.classList.add('out'); setTimeout(() => menu.remove(), 160); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc); }
    const outside = e => { if (!menu.contains(e.target)) close(); };
    const esc = e => { if (e.key === 'Escape') close(); };
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc); }, 0);
  };

  // ---------- the options menu under every book ----------
  K.bookMenu = function (s, ev, onChange) {
    document.querySelector('.menu')?.remove();
    const key = K.key(s.provider, s.slug);
    const f = K.data.flags[key] || {};
    const setFlag = (name, v) => { const n = { ...(K.data.flags[key] || {}), [name]: v }; if (!n.hidden && !n.completed && !n.trash) delete K.data.flags[key]; else K.data.flags[key] = n; K.save('flags'); };
    const meta = { provider: s.provider, slug: s.slug, title: s.title, cover: s.cover };
    const done = (msg, kind) => { if (msg) K.toast(msg, kind || 'ok'); close(); onChange?.(); document.dispatchEvent(new CustomEvent('koru-library')); };
    const items = [
      ['play', K.data.history[key] ? 'Continue reading' : 'Open', () => { close(); const h = K.data.history[key]; K.go(h ? `/read/${s.provider}/${encodeURIComponent(s.slug)}/${encodeURIComponent(h.chapterSlug)}` : `/series/${s.provider}/${encodeURIComponent(s.slug)}`); }],
      '-',
      K.data.library[key] ? ['heart', 'Remove from favourites', () => { delete K.data.library[key]; K.save('library'); done('Removed from favourites'); }]
        : ['heart', 'Add to favourites', () => { K.data.library[key] = { ...meta, addedAt: Date.now(), newCount: 0 }; K.save('library'); done('Added to favourites'); }],
      K.data.liked[key] ? ['like', 'Unlike', () => { delete K.data.liked[key]; K.save('liked'); done('Removed from Liked'); }]
        : ['like', 'Like', () => { K.data.liked[key] = { ...meta, at: Date.now() }; K.save('liked'); done('Added to Liked'); }],
      f.completed ? ['undo', 'Mark as not completed', () => { setFlag('completed', false); done('Marked as not completed'); }]
        : ['done', 'Mark as completed', async () => {
          setFlag('completed', true); done('Marked as completed');
          try { const chs = await K.getChapters(s.provider, s.slug); if (!K.incognito()) { const r = K.data.read[key] = K.data.read[key] || {}; chs.filter(c => !c.locked).forEach(c => { r[c.slug] = 1; }); K.save('read'); onChange?.(); } } catch {}
        }],
      f.hidden ? ['eye', 'Unhide', () => { setFlag('hidden', false); done('Visible again'); }]
        : ['eyeoff', 'Hide', () => { setFlag('hidden', true); done('Hidden. Use the Hidden filter to see it.'); }],
      '-',
      K.data.history[key] ? ['clock', 'Remove from history', () => { delete K.data.history[key]; K.save('history'); done('Removed from history'); }] : null,
      K.data.read[key] ? ['refresh', 'Reset reading progress', () => { delete K.data.read[key]; K.save('read'); done('Progress reset'); }] : null,
      ['download', 'Download all free chapters', async () => { close(); try { const ser = await K.getSeries(s.provider, s.slug); const chs = await K.getChapters(s.provider, s.slug); K.downloadChapters(ser, [...chs].reverse().filter(c => !c.locked)); } catch (e) { K.toast(e.message, 'error'); } }],
      ['external', 'Open on the site', async () => { close(); try { const ser = await K.getSeries(s.provider, s.slug); K.api.post('/k/open-external', { url: ser.url }); } catch {} }],
      '-',
      f.trash ? ['undo', 'Restore from trash', () => { setFlag('trash', false); done('Restored'); }]
        : ['trash', 'ABSOLUTE TRASH', () => {
          // Gone from everything: favourites, likes, history, continue reading, bookmarks, Explore and Search.
          setFlag('trash', true);
          K.data.flags[key].title = s.title; K.data.flags[key].cover = s.cover; K.save('flags');
          delete K.data.library[key]; delete K.data.liked[key]; delete K.data.history[key];
          for (const id of Object.keys(K.data.bookmarks)) if (id.startsWith(key + ':')) delete K.data.bookmarks[id];
          ['library', 'liked', 'history', 'bookmarks'].forEach(k => K.save(k));
          done('Absolute trash. It\'s gone from your feed for good.', 'info');
        }, 'danger']
    ].filter(Boolean);
    const menu = el('div.menu.glass', el('div.menu-h', el('b', { text: s.title }), el('small', { text: K.providers[s.provider]?.name || '' })));
    for (const it of items) {
      if (it === '-') { menu.append(el('hr')); continue; }
      const [ic, label, fn, cls] = it;
      menu.append(el('button.mi' + (cls ? '.' + cls : ''), { onclick: e => { e.stopPropagation(); fn(); } }, icon(ic), label));
    }
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    const x = Math.min(ev.clientX, innerWidth - r.width - 10), y = Math.min(ev.clientY, innerHeight - r.height - 10);
    menu.style.left = Math.max(10, x) + 'px'; menu.style.top = Math.max(10, y) + 'px';
    function close() { menu.classList.add('out'); setTimeout(() => menu.remove(), 160); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc); }
    const outside = e => { if (!menu.contains(e.target)) close(); };
    const esc = e => { if (e.key === 'Escape') close(); };
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc); }, 0);
  };
  K.card = card;
  const skeletonGrid = n => el('div.grid', Array.from({ length: n }, () => el('div.skel.cover')));
  function segmented(options, value, onChange) {
    const seg = el('div.seg'), knob = el('i.knob');
    seg.append(knob);
    const place = () => { const on = seg.querySelector('button.on'); if (on) { knob.style.left = on.offsetLeft + 'px'; knob.style.width = on.offsetWidth + 'px'; } };
    for (const [v, label, ic] of options) {
      seg.append(el('button' + (v === value ? '.on' : ''), { onclick: e => {
        seg.querySelectorAll('button').forEach(b => b.classList.remove('on'));
        e.currentTarget.classList.add('on'); place(); onChange(v);
      } }, ic ? icon(ic) : null, label));
    }
    requestAnimationFrame(() => requestAnimationFrame(place));
    new ResizeObserver(place).observe(seg);
    return seg;
  }
  K.segmented = segmented;

  // ---------- read state + history ----------
  K.isRead = (provider, slug, ch) => !!K.data.read[K.key(provider, slug)]?.[ch];
  K.readCount = (provider, slug) => Object.keys(K.data.read[K.key(provider, slug)] || {}).length;
  K.markRead = (provider, slug, ch, on = true) => {
    if (K.incognito()) return;
    const k = K.key(provider, slug);
    K.data.read[k] = K.data.read[k] || {};
    if (on) K.data.read[k][ch] = 1; else delete K.data.read[k][ch];
    K.save('read');
  };

  // ---------- downloads state (shared by Series, Reader and Downloads) ----------
  K.dl = { index: new Map(), jobs: [] }; // index: id -> { dir, files }
  K.refreshDownloads = async function () {
    try {
      const { series, disk } = await K.api.get('/k/dl/list');
      K.dl.series = series; K.dl.disk = disk || null;
      K.dl.index = new Map();
      for (const s of series) for (const c of s.chapters) K.dl.index.set(c.id, c);
    } catch {}
    document.dispatchEvent(new CustomEvent('koru-downloads'));
  };
  // ---------- smooth download progress (5 December 2026) ----------
  // The queue answers in whole pages every half second or so. In between, each bar and ring glides towards where the
  // download is by now (from how fast its pages have been coming), so progress moves all the time instead of in jumps.
  // Bars only change transform (or a ring's stroke), which costs almost nothing; the loop stops when nothing moves.
  K.dl.prog ||= {};
  K.dl.frac = j => {
    if (!j) return 1;
    if (j.state === 'done') return 1;
    if (!j.total) return 0;
    const p = K.dl.prog[j.id];
    let d = j.done || 0;
    if (p && j.state === 'downloading' && p.rate > 0) d = Math.min(d + p.rate * (performance.now() - p.t) / 1000, d + 0.92, j.total - 0.08);
    return Math.max(0, Math.min(1, d / j.total));
  };
  function noteProgress(jobs) {
    const now = performance.now();
    for (const j of jobs) {
      let p = K.dl.prog[j.id];
      if (!p) p = K.dl.prog[j.id] = { done: j.done || 0, t: now, rate: 0 };
      if ((j.done || 0) !== p.done) {
        const r = ((j.done || 0) - p.done) / Math.max(0.05, (now - p.t) / 1000);
        p.rate = r > 0 ? (p.rate ? p.rate * 0.55 + r * 0.45 : r) : 0; p.done = j.done || 0; p.t = now;
      }
      if (j.state !== 'downloading') p.rate = 0;
      if (j.state === 'done' && !p.doneAt) p.doneAt = Date.now();
    }
  }
  const bars = new Set();
  let raf = 0, lastT = 0;
  const kick = () => { if (!raf && bars.size && document.visibilityState === 'visible') { lastT = performance.now(); raf = requestAnimationFrame(tick); } };
  function tick(t) {
    raf = 0;
    const dt = Math.min(64, t - lastT); lastT = t;
    const k = 1 - Math.exp(-dt / 170);
    let moving = false;
    for (const b of bars) {
      if (!b.node.isConnected) { bars.delete(b); continue; }
      const want = b.target();
      let c = want < b.cur - 0.25 ? want : b.cur + (want - b.cur) * k;   // a big step back (cancelled, started over) is shown at once
      if (Math.abs(want - c) < 0.0006) c = want; else moving = true;
      if (c !== b.cur) { b.cur = c; b.apply(c); }
    }
    if (bars.size && (moving || K.dl.jobs.some(j => j.state === 'downloading'))) kick();
  }
  document.addEventListener('visibilitychange', kick);
  // a bar (or ring) that follows target() (0 to 1) smoothly; apply(v) draws it
  K.dlBar = (node, target, apply) => { const b = { node, target, apply, cur: target() }; apply(b.cur); bars.add(b); kick(); return b; };
  let refreshTimer = 0;
  const refreshSoon = () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => K.refreshDownloads(), 250); };
  let polling = false;
  async function pollQueue() {
    if (polling) return;
    polling = true;
    let wasActive = false;
    try {
      while (true) {
        const { jobs } = await K.api.get('/k/dl/queue');
        const before = new Set(K.dl.jobs.filter(j => j.state === 'downloading' || j.state === 'queued').map(j => j.id));
        K.dl.jobs = jobs;
        noteProgress(jobs);
        const active = jobs.some(j => j.state === 'downloading' || j.state === 'queued');
        if (jobs.some(j => j.state === 'done' && before.has(j.id))) refreshSoon();   // the library catches up on its own, without holding up progress
        for (const j of jobs) if (j.state === 'failed' && before.has(j.id) && !j.auto) K.toast(`${j.chapterName}: ${j.error || 'download failed'}`, 'error');
        document.dispatchEvent(new CustomEvent('koru-queue'));
        kick();
        K.setNavBadge('downloads', active);
        if (!active) { if (wasActive && !jobs.some(j => j.state === 'paused') && jobs.some(j => !j.auto)) K.toast('Downloads finished', 'ok'); setTimeout(() => document.dispatchEvent(new CustomEvent('koru-queue')), 2700); break; }
        wasActive = true;
        // quicker while you can see progress (the Downloads page, a ring on a series page), slower in the background
        await new Promise(r => setTimeout(r, bars.size && document.visibilityState === 'visible' ? 450 : 1200));
      }
    } catch {} finally { polling = false; }
  }
  K.pollQueue = pollQueue;
  // opts.auto: Koru saved it by itself (next chapters while reading); those are quiet and can be cleaned up
  K.downloadChapters = async function (series, chapters, opts = {}) {
    let queued = 0;
    const todo = chapters.filter(c => !c.locked && !K.dl.index.has(`${series.provider}:${series.slug}:${c.slug}`));
    // up to 2 page lists at a time (gentle on the site), so the downloader never sits waiting for the next chapter.
    // A site that turns a list away (busy, or too many requests while a whole range is asked for) is asked again a few
    // times, a little later each time; the chapters are still queued in order.
    let busy = 0; const wait = [];
    const pagesOf = async c => {
      for (let t = 0; ; t++) {
        try { return await P(series.provider).pages(series.slug, c.slug); }
        catch (e) { if (e.locked || e.status === 404 || t >= 3) throw e; await new Promise(r => setTimeout(r, [2500, 7000, 15000][t])); }
      }
    };
    const lists = todo.map(async c => {
      while (busy >= 2) await new Promise(r => wait.push(r));
      busy++;
      try { return await pagesOf(c); } finally { busy--; wait.shift()?.(); }
    });
    lists.forEach(p => p.catch(() => {}));
    const failed = [];
    for (const [i, c] of todo.entries()) {
      try {
        const pages = await lists[i];
        await K.api.post('/k/dl/start', { provider: series.provider, seriesSlug: series.slug, seriesTitle: series.title, cover: series.cover,
          chapterSlug: c.slug, chapterName: c.name, number: c.number, pages: pages.map(p => p.url), auto: !!opts.auto });
        queued++;
        pollQueue();
      } catch (e) { failed.push({ c, e }); }
    }
    if (queued && !opts.auto) K.toast(queued === 1 ? 'Download started' : `${queued} chapters queued`, 'ok');
    if (failed.length && !opts.auto) K.toast(failed.length === 1 ? `${failed[0].c.name}: ${failed[0].e.message}`
      : `${failed.length} chapters couldn't be fetched (${failed.slice(0, 3).map(f => f.c.name).join(', ')}${failed.length > 3 ? '…' : ''}). The site may be busy: try them again in a minute.`, 'error');
    return queued;
  };
  // Chapters Koru saved by itself are removed once you've read them (if that's on); yours always stay.
  let cleaning = false;
  K.cleanAutoDownloads = async function () {
    if (cleaning || K.readerSettings?.().autoDlClean === false) return;
    cleaning = true;
    try {
      if (!K.dl.series) await K.refreshDownloads();
      let n = 0;
      for (const s of K.dl.series || []) for (const c of s.chapters) {
        if (!c.auto || !K.isRead(s.provider, s.seriesSlug, c.chapterSlug)) continue;
        if (K.readingSeries?.() === s.provider + ':' + s.seriesSlug) continue;   // never under the series you have open
        try { await K.api.post('/k/dl/delete', { id: c.id }); n++; } catch {}
      }
      if (n) await K.refreshDownloads();
    } finally { cleaning = false; }
  };
  K.localPages = id => {
    const c = K.dl.index.get(id);
    if (!c) return null;
    const [a, b] = c.dir.split('/');
    return c.files.map(f => ({ url: `/k/dl/file/${encodeURIComponent(a)}/${encodeURIComponent(b)}/${encodeURIComponent(f)}` }));
  };

  // ---------- new chapter checks for your library ----------
  // Each favourite keeps a baseline: baseNum, the highest free chapter number you had already seen.
  // newCount is worked out again on every check: free chapters numbered above baseNum that you haven't read.
  // So it never adds up twice, ignores locked chapters (until they become free), doesn't care how a site orders
  // its list, and goes down as you read. Opening the series page (which sets newCount = 0 and known = the top
  // chapter) moves the baseline up to what you saw there. A source that fails or answers with nothing leaves
  // the entry exactly as it was. Chapter lists are always fetched fresh, never from the 5-minute cache.
  const AUTO_EVERY = 30 * 60e3, AUTO_SKIP = 25 * 60e3, FOCUS_AFTER = 15 * 60e3;
  let running = null, lastRun = 0;
  const finiteNums = list => list.map(c => c.number).filter(n => typeof n === 'number' && Number.isFinite(n));
  function updateEntry(key, item, chs) {
    const free = chs.filter(c => !c.locked);
    const freeNums = finiteNums(free);
    const knownIdx = item.known ? chs.findIndex(c => c.slug === item.known) : -1;
    // You opened the series page since the last check: it moves `known` to its top chapter and zeroes newCount.
    const acked = item.ackSlug !== item.known || (item.lastNew > 0 && !item.newCount);
    let base = typeof item.baseNum === 'number' && Number.isFinite(item.baseNum) ? item.baseNum : null;
    if (item.ackSlug === undefined && item.newCount > 0 && freeNums.length) {
      // saved by an older Koru (known = latest, newCount = pending): keep that many as new
      const distinct = [...new Set(freeNums)].sort((a, b) => b - a);
      base = distinct[item.newCount] ?? distinct[distinct.length - 1] - 1;
    } else if (base == null || acked) {
      // first check, or after opening the series page: the top chapter you saw and everything below it is "seen"
      const seenNums = knownIdx >= 0 ? finiteNums(chs.slice(knownIdx).filter(c => !c.locked)) : freeNums;
      base = seenNums.length ? Math.max(...seenNums) : knownIdx >= 0 ? Math.min(...finiteNums(chs)) - 1 : null;
      if (!Number.isFinite(base)) base = null;
    }
    const read = K.data.read[key] || {};
    const fresh = base == null ? new Set()
      : new Set(free.filter(c => Number.isFinite(c.number) && c.number > base && !read[c.slug]).map(c => c.number));
    const before = item.newCount || 0;
    Object.assign(item, { baseNum: base, newCount: fresh.size, lastNew: fresh.size, total: chs.length, checkedAt: Date.now() });
    if (chs[0]) item.known = chs[0].slug;
    item.ackSlug = item.known ?? null;
    return { now: fresh.size, gained: Math.max(0, fresh.size - before) };
  }
  function notify(gainedSeries, total) {
    if (K.data.settings.notifyNew === false || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    if (document.hasFocus()) return; // you're looking at Koru: the toast is enough
    try {
      const one = gainedSeries.length === 1 ? gainedSeries[0] : null;
      const n = new Notification(one ? one.title : `New chapters in ${gainedSeries.length} series`, {
        body: one ? `${one.gained} new chapter${one.gained > 1 ? 's' : ''}` : gainedSeries.slice(0, 4).map(s => s.title).join(', ') + (gainedSeries.length > 4 ? '…' : '') + ` · ${total} chapters`,
        icon: 'img/icon.svg', tag: 'koru-new', silent: false
      });
      n.onclick = () => {
        window.focus(); n.close();
        if (one) K.go(`/series/${one.provider}/${encodeURIComponent(one.slug)}`);
        else { sessionStorage.setItem('koru-libfilter', 'new'); sessionStorage.setItem('koru-libtab', 'fav'); K.go('/library'); }
      };
    } catch { /* notifications not available here */ }
  }
  // force: check everything now and always say how it went (the Library button). Otherwise only entries not
  // checked in the last 25 minutes, and only speak up when something is new.
  let runningForced = false;
  // Background checks stay out of the way: they wait while you read or scroll and use idle moments only,
  // so a slow PC never stutters because of them. A check you start yourself runs right away.
  let lastBusy = 0;
  document.addEventListener('scroll', () => { lastBusy = performance.now(); }, { capture: true, passive: true });
  const calm = async () => {
    while (document.documentElement.classList.contains('reading') || performance.now() - lastBusy < 2000) await new Promise(r => setTimeout(r, 1500));
    await new Promise(r => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 3000 }) : setTimeout(r, 200)));
  };
  K.checkUpdates = function (force) {
    // a click while a background check runs waits for it, then checks everything (and reports)
    if (running) return force && !runningForced ? running.then(() => K.checkUpdates(true)) : running;
    runningForced = !!force;
    running = (async () => {
      const entries = Object.entries(K.data.library).filter(([, it]) => it && K.providers[it.provider] && !K.providers[it.provider].hidden
        && (force || !it.checkedAt || Date.now() - it.checkedAt >= AUTO_SKIP));
      const failed = new Map(), gainedSeries = [];
      let withNew = 0, chapters = 0, gained = 0;
      // One queue per source (gentle on each site), a few sources at a time.
      const bySource = new Map();
      for (const e of entries) { const q = bySource.get(e[1].provider) || []; q.push(e); bySource.set(e[1].provider, q); }
      const queues = [...bySource.values()];
      const worker = async () => {
        while (queues.length) {
          const q = queues.shift();
          for (const [key, item] of q) {
            if (!runningForced) await calm();
            try {
              const chs = await K.getChapters(item.provider, item.slug, true);
              if (K.data.library[key] !== item) continue; // removed while we were checking
              if (!Array.isArray(chs) || !chs.length) throw new Error('empty chapter list');
              // A list that suddenly lost the chapter we knew and most of its length is a broken answer, not news.
              if (item.known && item.total && chs.length < item.total / 2 && !chs.some(c => c.slug === item.known)) throw new Error('chapter list looks incomplete');
              const r = updateEntry(key, item, chs);
              if (r.gained) { gained += r.gained; gainedSeries.push({ provider: item.provider, slug: item.slug, title: item.title || item.slug, gained: r.gained }); }
            } catch (e) {
              const name = K.providers[item.provider]?.short || item.provider;
              failed.set(name, (failed.get(name) || 0) + 1);
            }
            await new Promise(r => setTimeout(r, 300));
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(runningForced ? 4 : 1, queues.length) }, worker));
      for (const it of Object.values(K.data.library)) if (it?.newCount && K.providers[it.provider]) { withNew++; chapters += it.newCount; }
      lastRun = Date.now();
      if (entries.length) K.save('library');
      const s = n => (n === 1 ? '' : 's');
      if (gainedSeries.length) {
        K.toast(`New chapters in ${gainedSeries.length} series (${gained} chapter${s(gained)})`, 'ok');
        if (!/^#\/?(library)?$/.test(location.hash)) K.setNavBadge('library', true);
        notify(gainedSeries, gained);
        document.dispatchEvent(new CustomEvent('koru-new-chapters', { detail: { gained } }));
      } else if (force) {
        if (!entries.length) K.toast('Add series to your favourites to get new chapter checks.');
        else if (withNew) K.toast(`No newer chapters. ${withNew} series still ha${withNew === 1 ? 's' : 've'} unread new chapters.`);
        else if (failed.size < entries.length) K.toast('No new chapters yet');
      }
      if (failed.size && (force || failed.size === bySource.size)) {
        const list = [...failed.keys()];
        K.toast(`Couldn't check ${list.slice(0, 3).join(', ')}${list.length > 3 ? ' and ' + (list.length - 3) + ' more' : ''}. Their counts were kept; trying again later.`, 'error');
      }
      document.dispatchEvent(new CustomEvent('koru-library'));
      return { checked: entries.length, gained, seriesWithNew: withNew, newChapters: chapters, failed: [...failed.keys()] };
    })();
    const done = () => { running = null; };
    running.then(done, done);
    return running;
  };
  // While Koru stays open: every 30 minutes, and when you come back to the window after a while.
  setInterval(() => { if (Object.keys(K.data.library || {}).length) K.checkUpdates(); }, AUTO_EVERY);
  const onBack = () => { if (lastRun && Date.now() - lastRun > FOCUS_AFTER && document.visibilityState !== 'hidden') K.checkUpdates(); };
  window.addEventListener('focus', onBack);
  document.addEventListener('visibilitychange', onBack);

  // Which books a Library filter shows. Hidden and trashed books only show under their own filter.
  K.flagPass = (x, filter) => {
    const own = K.libx?.filterPass?.(x, filter);   // Rated and your shelves (library-extra.js)
    if (own != null) return own;
    const f = K.flag(x.provider, x.slug);
    if (filter === 'hidden') return !!f.hidden;
    if (filter === 'trash') return !!f.trash;
    if (f.hidden || f.trash) return false;
    if (filter === 'all') return true;
    if (filter === 'completed') return !!f.completed;
    if (filter === 'new') return !!K.data.library[K.key(x.provider, x.slug)]?.newCount;
    return x.provider === filter;
  };

  // ---------- Library ----------
  K.views.library = async function (root) {
    let filter = sessionStorage.getItem('koru-libfilter') || 'all';
    K.setNavBadge('library', false);
    const hour = new Date().getHours();
    const hello = hour < 5 ? 'Late night reading' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const refresh = el('button.btn.lib-check', { title: 'Check for new chapters', onclick: async () => {
      refresh.disabled = true; refresh.querySelector('.ic').style.animation = 'spin 1s linear infinite';
      // A first manual check is a good moment to ask for desktop notifications (only matters in a browser;
      // the Koru app allows them already). checkUpdates shows its own result.
      try { if (typeof Notification !== 'undefined' && Notification.permission === 'default' && K.data.settings.notifyNew !== false) Notification.requestPermission().catch(() => {}); } catch {}
      try { await K.checkUpdates(true); } finally { refresh.disabled = false; refresh.querySelector('.ic').style.animation = ''; }
    } }, icon('refresh'), 'Check updates');
    root.append(el('div.head', el('div', el('h1', { text: 'Library' }), el('div.sub', el('span', { text: hello }), K.lively?.streakChip?.() || '')), el('div.sp'), refresh));
    requestAnimationFrame(() => K.koins?.paintChip());   // your Koins sit just under Check updates here (koins.js)
    const pick = el('div.lv-pickslot');
    const body = el('div');
    root.append(pick, body);
    K.lively2?.dailyPick?.(pick);
    K.story?.prompt?.(pick);   // Koru Wrapped, from 8 December

    function draw() {
      body.replaceChildren();
      if (K.libx?.filterOk && !K.libx.filterOk(filter)) { filter = 'all'; sessionStorage.setItem('koru-libfilter', filter); }   // a shelf that was deleted
      const hist = Object.values(K.data.history).filter(h => { const f = K.flag(h.provider, h.slug); return !f.hidden && !f.trash && !f.completed; }).sort((a, b) => b.at - a.at).slice(0, 12);
      if (hist.length) {
        body.append(el('div.section', el('h2', { text: 'Continue reading' })));
        const rail = el('div.rail');
        hist.forEach((h, i) => {
          const pct = h.total ? Math.min(1, (h.page + 1) / h.total) : 0;
          rail.append(el('div.cont.glass.card', { style: { '--i': i }, onclick: () => K.go(`/read/${h.provider}/${encodeURIComponent(h.slug)}/${encodeURIComponent(h.chapterSlug)}`) },
            el('div.th', img(h.cover, h.title)),
            el('div.meta', el('div.t', { text: h.title }), el('div.s', { text: `${h.chapterName} · ${K.ago(h.at)}` }), el('div.bar', el('i', { style: { width: Math.round(pct * 100) + '%' } }))),
            el('div.play', icon('play'))));
        });
        body.append(rail);
      }
      // History when Koru starts; the tab you pick stays while Koru is open
      let tab = sessionStorage.getItem('koru-libtab') || 'history';
      const tabs = [['fav', 'Favourites', 'heart'], ['liked', 'Liked', 'like'], ['marks', 'Bookmarks', 'bookmark'], ['history', 'History', 'clock'], ...(K.disc ? [['cal', 'Release days', 'calendar']] : [])];
      if (tab === 'cal' && !K.disc) tab = 'history';
      body.append(el('div.section', segmented(tabs, tab, v => { tab = v; sessionStorage.setItem('koru-libtab', v); drawGrid(); })));
      const chips = el('div.row', { style: { marginBottom: '14px' } });
      const sources = [['all', 'All'], ['new', 'New chapters'], ['completed', 'Completed'], ['hidden', 'Hidden'], ['trash', 'Trash'], ...K.providerList.map(p => [p.id, p.short])];
      const setFilter = v => { filter = v; sessionStorage.setItem('koru-libfilter', v); drawChips(); drawGrid(); };
      const drawChips = () => { chips.replaceChildren(...sources.map(([v, l]) => el('button.chip' + (filter === v ? '.on' : ''), { onclick: () => setFilter(v) }, l))); K.libx?.libraryChips?.(chips, filter, setFilter); };
      drawChips();
      body.append(chips);
      const items = Object.values(K.data.library);
      const gridBox = el('div');
      body.append(gridBox);
      const progressOf = x => { const total = x.total || K.data.library[K.key(x.provider, x.slug)]?.total; return total ? Math.min(1, K.readCount(x.provider, x.slug) / total) : null; };
      function drawGrid() {
        chips.style.display = tab === 'marks' || tab === 'cal' ? 'none' : '';
        if (tab === 'cal') return K.disc.calendar(gridBox, () => tab === 'cal' && root.isConnected);   // discover.js
        if (tab !== 'fav') return drawOther();
        let list = filter === 'trash' ? Object.keys(K.data.flags).filter(k => K.data.flags[k].trash).map(k => { const [provider, ...rest] = k.split(':'); const slug = rest.join(':'); const h = K.data.flags[k]; return { provider, slug, title: h.title || slug, cover: h.cover || null }; }) : (K.libx?.listFor?.(filter, items) || items.slice());
        list = list.filter(x => K.flagPass(x, filter));
        list.sort((a, b) => (b.newCount || 0) - (a.newCount || 0) || (K.data.history[K.key(b.provider, b.slug)]?.at || b.addedAt || 0) - (K.data.history[K.key(a.provider, a.slug)]?.at || a.addedAt || 0));
        K.libx?.sortFor?.(filter, list);
        if (!list.length) {
          gridBox.replaceChildren(el('div.empty', K.fox(), el('h3', { text: items.length ? 'Nothing here' : 'Start your library' }),
            el('p', { text: items.length ? 'No series match this filter.' : 'Find a series in Explore or Search and tap the heart to keep it here.' }),
            items.length ? null : el('div.row', { style: { justifyContent: 'center' } }, el('a.btn.primary', { href: '#/explore' }, icon('explore'), 'Explore'), el('a.btn', { href: '#/search' }, icon('search'), 'Search'))));
          return;
        }
        gridBox.replaceChildren(el('div.grid', list.map((x, i) => {
          const h = K.data.history[K.key(x.provider, x.slug)];
          const read = K.readCount(x.provider, x.slug);
          return card(x, i, { menu: true, onChange: drawGrid, newCount: x.newCount, progress: progressOf(x), sub: x.total ? `${read} / ${x.total} read` : (h ? 'Read · ' + h.chapterName : P(x.provider)?.name) });
        })));
      }
      function drawOther() {
        const pass = x => K.flagPass(x, filter);
        if (tab === 'marks') {
          const marks = Object.values(K.data.bookmarks).sort((a, b) => b.at - a.at);
          if (!marks.length) { gridBox.replaceChildren(el('div.empty', K.fox(), el('h3', { text: 'No bookmarks yet' }), el('p', { text: 'While reading, tap the bookmark at the top to save the page you\'re on.' }))); return; }
          gridBox.replaceChildren(el('div.list', marks.map((m, i) => el('div.item', { style: { '--i': i }, onclick: () => K.go(`/read/${m.provider}/${encodeURIComponent(m.slug)}/${encodeURIComponent(m.chapterSlug)}?page=${m.page}`) },
            el('div.mthumb', img(m.cover, m.title)),
            el('div.n', el('b', { text: m.title }), el('small', { text: `${m.chapterName} · page ${m.page + 1} · ${K.ago(m.at)}` })),
            el('button.dlbtn', { title: 'Remove bookmark', onclick: e => { e.stopPropagation(); delete K.data.bookmarks[m.id]; K.save('bookmarks'); drawGrid(); } }, icon('x'))))));
          return;
        }
        const src = tab === 'liked' ? Object.values(K.data.liked) : Object.values(K.data.history);
        const list = src.filter(pass).sort((a, b) => (b.at || 0) - (a.at || 0));
        if (!list.length) {
          gridBox.replaceChildren(el('div.empty', K.fox(), el('h3', { text: tab === 'liked' ? 'Nothing liked yet' : 'No history yet' }),
            el('p', { text: tab === 'liked' ? 'Tap the thumbs-up on any series to keep it here.' : (K.incognito() ? 'Incognito is on, so nothing you read is saved.' : 'Series you read show up here.') })));
          return;
        }
        gridBox.replaceChildren(el('div.grid', list.map((x, i) => card(x, i, { menu: true, onChange: drawGrid, progress: progressOf(x), sub: tab === 'history' ? `${x.chapterName} · ${K.ago(x.at)}` : (P(x.provider)?.name || '') }))));
      }
      drawGrid();
    }
    draw();
    const onLib = () => draw();
    document.addEventListener('koru-library', onLib);
    root.closest('.view')?.addEventListener('animationstart', () => {}, { once: true });
    new MutationObserver((_, o) => { if (!root.isConnected) { document.removeEventListener('koru-library', onLib); o.disconnect(); } }).observe(document.getElementById('main'), { childList: true });
  };

  // ---------- Explore ----------
  K.views.explore = async function (root, r, alive) {
    const first = K.providerList[0]?.id || 'omega';   // Koru's own works open first (src-koru.js puts Koru at the front)
    let src = sessionStorage.getItem('koru-src') || first;
    if (!K.providerList.some(p => p.id === src)) src = first;
    let sort = sessionStorage.getItem('koru-sort') || 'latest';
    if (sort === 'trending' && !K.disc) sort = 'latest';
    root.append(el('div.head', el('div', el('h1', { text: 'Explore' }), el('div.sub', { text: 'Browse your sources' })), el('div.sp'), K.lively2?.surpriseButton?.() || ''));
    if (!K.providers[src]) src = first;
    const srcRow = el('div.srcs');
    const drawSrcs = () => srcRow.replaceChildren(...K.providerList.map(p => el('button.chip' + (src === p.id ? '.on' : ''), { onclick: () => { if (src === p.id) return; src = p.id; sessionStorage.setItem('koru-src', src); drawSrcs(); load(true); } }, el('i.dot', { style: { background: p.hue, boxShadow: '0 0 8px ' + p.hue } }), p.name)));
    drawSrcs();
    const bar = el('div.row', { style: { marginBottom: '18px', gap: '12px' } },
      segmented([['latest', 'Latest', 'clock'], ['popular', 'Popular', 'sparkle'], ...(K.disc ? [['trending', 'Trending', 'chart']] : [])], sort, v => { sort = v; sessionStorage.setItem('koru-sort', v); load(true); }),
      K.disc?.doneChip?.(() => load(true)) || null);
    root.append(K.fans?.row?.() || '', K.creators?.row?.() || '', K.disc?.recsRow?.() || '', srcRow, bar);   // More like this, Trending, Completed only: discover.js
    const grid = el('div.grid'), more = el('div', { style: { height: '60px' } });
    root.append(grid, more);
    let page = 1, hasMore = true, busy = false, gen = 0, dry = 0, quiet = 0, said = false;   // quiet: pages in a row with nothing to show (Completed only); said: a card on this source had a status
    const seen = new Set();
    async function load(reset) {
      if (reset) { gen++; page = 1; hasMore = true; seen.clear(); dry = 0; quiet = 0; said = false; more.replaceChildren(); grid.replaceChildren(...Array.from({ length: 12 }, () => el('div.skel.cover'))); srcRow.style.display = sort === 'trending' ? 'none' : ''; }
      if (sort === 'trending') { if (reset) { hasMore = false; const my = gen; K.disc.trending(grid, () => my === gen && root.isConnected); } return; }
      if (busy && !reset) return;
      if (!reset && quiet >= 5) return;
      if (!hasMore) return;
      busy = true;
      const my = gen;
      let ok = false;
      try {
        const res = await K.cached(`l:${src}:${sort}:${page}`, 5 * 60e3, () => P(src).list({ sort, page }));
        if (my !== gen || !root.isConnected) return;
        if (page === 1) grid.replaceChildren();
        const fresh = res.items.filter(s => s.slug && !seen.has(s.slug) && K.notTrash(s));
        res.items.forEach(s => seen.add(s.slug));
        const doneOnly = !!K.disc?.doneOnly?.(), show = doneOnly ? fresh.filter(s => K.disc.isDone(s.status)) : fresh;
        if (show.length) grid.querySelector(':scope > .empty')?.remove();
        const start = grid.children.length;
        show.forEach((s, i) => grid.append(card(s, start + i < 24 ? i : i % 12)));
        dry = fresh.length ? 0 : dry + 1;
        quiet = show.length || !doneOnly ? 0 : quiet + 1;
        hasMore = res.hasMore && dry < 2; page++;
        said ||= fresh.some(s => s.status);
        const noStatus = doneOnly && page >= 3 && !said;   // two pages and no card says: this source's lists don't
        if (noStatus) hasMore = false;
        if (!grid.querySelector(':scope > .card')) grid.replaceChildren(el('div.empty', { style: { gridColumn: '1/-1' } }, el('p', { text: noStatus ? 'This source\'s lists don\'t say which series are completed.' : doneOnly ? (hasMore && quiet < 5 ? 'Looking for completed series…' : 'No completed series on the pages so far.') : src === 'koru' ? 'No comics on Koru yet. Creators publish them with Koru Studio, and they show up here.' : 'Nothing to show.' })));
        ok = true;
      } catch (e) {
        if (my === gen) { if (page === 1) grid.replaceChildren(K.errorBox(e)); else more.replaceChildren(el('button.btn', { onclick: () => { more.replaceChildren(); load(); } }, icon('refresh'), 'Load more')); }
      } finally {
        busy = false;
        requestAnimationFrame(measure);
        if (ok && my === gen && hasMore && quiet >= 5) more.replaceChildren(el('button.btn', { onclick: () => { quiet = 0; more.replaceChildren(); load(); } }, icon('refresh'), 'Look further'));
        else if (ok && my === gen && hasMore) requestAnimationFrame(() => { if (near()) setTimeout(() => load(), 60); });
      }
    }
    const view = root.closest('.view');
    let fullH = 0;
    const measure = () => { fullH = view ? view.scrollHeight : 0; };
    const near = () => !!view && view.scrollTop + view.clientHeight > (fullH || view.scrollHeight) - 1600;
    view?.addEventListener('scroll', () => { if (page > 1 && near()) load(); }, { passive: true });
    load(true);
  };

  // ---------- Search ----------
  K.views.search = async function (root, r) {
    root.append(el('div.head', el('div', el('h1', { text: 'Search' }), el('div.sub', { text: 'Every source at once' }))));
    const input = el('input', { type: 'search', placeholder: 'Search titles', value: r.query.get('q') || '', spellcheck: false, autocomplete: 'off' });
    root.append(el('div.searchbox.glass', icon('search'), input));
    const out = el('div', { style: { marginTop: '10px' } });
    if (K.disc?.searchFilter && K.libx?.search) root.append(K.disc.searchFilter(out));   // Completed only (discover.js)
    root.append(out);
    let gen = 0;
    async function run(q) {
      const my = ++gen;
      history.replaceState(null, '', '#/search' + (q ? '?q=' + encodeURIComponent(q) : ''));
      const v = root.closest('.view'); if (v) v._q = q;
      if (!q.trim()) { out.replaceChildren(el('div.empty', K.fox(), el('h3', { text: 'Find something to read' }), el('p', { text: 'Type a title. Koru searches all ' + K.providerList.length + ' sources together.' }))); return; }
      out.replaceChildren();
      if (K.libx?.search) return K.libx.search(out, q, () => my === gen);   // one card per series, across sources
      for (const p of K.providerList) {
        const sec = el('div', el('div.section', el('h2', { text: p.name, style: { color: p.hue } }), el('span.count')), skeletonGrid(6));
        out.append(sec);
        p.list({ q, page: 1 }).then(res => {
          if (my !== gen) return;
          sec.querySelector('.count').textContent = res.items.length ? res.items.length + (res.hasMore ? '+' : '') + ' found' : '';
          const shown = res.items.filter(K.notTrash);
          sec.lastChild.replaceWith(shown.length ? el('div.grid', shown.map((s, i) => card(s, i))) : el('p.muted', { text: 'No matches.' }));
        }).catch(e => { if (my === gen) sec.lastChild.replaceWith(el('p.muted', { text: e.message })); });
      }
    }
    input.addEventListener('input', K.debounce(() => run(input.value), 420));
    run(input.value);
    setTimeout(() => input.focus(), 120);
  };

  // ---------- Series ----------
  K.views.series = async function (root, r, alive) {
    const [provider, slug] = r.parts;
    const key = K.key(provider, slug);
    root.append(el('div.spinner'));
    let s, chapters = [], offline = false;
    try {
      s = await K.getSeries(provider, slug);
      // the site moved this series to a new address: open it there, so favourites and progress line up
      if (s?.slug && s.slug !== slug) { K.go(`/series/${provider}/${encodeURIComponent(s.slug)}`, true); return; }
      K.seriesColors?.warm(s);   // the cover's colours, worked out while the chapters load (series-colors.js)
      chapters = await K.getChapters(provider, slug);
    } catch (e) {
      // No connection: show what's downloaded.
      const d = K.dl.series?.find(x => x.provider === provider && x.seriesSlug === slug);
      // nothing saved either: say the site didn't answer and look for the series on the other sources
      if (!d) { if (!K.libx?.failBox || !K.providers[provider]) throw e; if (alive()) root.replaceChildren(K.libx.failBox(e, provider, slug)); return; }
      offline = true;
      s = { provider, slug, title: d.title, cover: d.cover, description: 'You\'re offline. Showing downloaded chapters.', tags: [], status: '' };
      chapters = d.chapters.map(c => ({ slug: c.chapterSlug, name: c.chapterName, number: c.number, date: c.savedAt, locked: false }))
        .sort((a, b) => (b.number ?? 0) - (a.number ?? 0));
    }
    if (!alive()) return;
    root.replaceChildren();
    K.seriesColors?.paint(root, s);
    const lib = K.data.library[key];
    if (lib) { lib.newCount = 0; if (chapters[0]) lib.known = chapters[0].slug; lib.total = chapters.length; lib.title = s.title; lib.cover = s.cover || lib.cover; K.save('library'); }
    const hist = K.data.history[key];

    // hero
    const heart = el('button.btn.heart' + (lib ? '.on' : ''), { title: 'Favourite' }, icon('heart'), el('span', { text: lib ? 'In library' : 'Add to library' }));
    heart.onclick = () => {
      if (K.data.library[key]) { delete K.data.library[key]; heart.classList.remove('on'); heart.lastChild.textContent = 'Add to library'; K.toast('Removed from library'); }
      else {
        K.data.library[key] = { provider, slug, title: s.title, cover: s.cover, addedAt: Date.now(), known: chapters[0]?.slug, total: chapters.length, newCount: 0, checkedAt: Date.now() };
        heart.classList.add('on'); heart.lastChild.textContent = 'In library'; K.toast('Added to library', 'ok');
      }
      K.save('library');
    };
    const liked = el('button.btn.icon.likeb' + (K.data.liked[key] ? '.on' : ''), { title: 'Like' }, icon('like'));
    liked.onclick = () => {
      if (K.data.liked[key]) { delete K.data.liked[key]; liked.classList.remove('on'); K.toast('Removed from Liked'); }
      else { K.data.liked[key] = { provider, slug, title: s.title, cover: s.cover, at: Date.now() }; liked.classList.add('on'); K.toast('Added to Liked', 'ok'); }
      K.save('liked');
    };
    if (!offline) K.fans?.like?.(liked, s, key);
    const avail = chapters.filter(c => !c.locked).length;
    const readN = K.readCount(provider, slug);
    const prog = el('div.sprog', el('div.bar', el('i', { style: { width: (avail ? Math.min(100, Math.round(readN / avail * 100)) : 0) + '%' } })),
      el('small.muted', { text: `${Math.min(readN, avail)} of ${avail} available chapters read${chapters.length > avail ? ` · ${chapters.length - avail} locked` : ''}` }));
    const firstFree = [...chapters].reverse().find(c => !c.locked);
    const resume = hist && chapters.find(c => c.slug === hist.chapterSlug);
    const readBtn = el('button.btn.primary', { onclick: () => { const c = resume || firstFree; if (c) K.go(`/read/${provider}/${encodeURIComponent(slug)}/${encodeURIComponent(c.slug)}`); else K.toast('No free chapters to read yet.'); } },
      icon('play'), resume ? 'Continue ' + resume.name.replace(/ — .*/, '') : 'Start reading');
    const desc = el('div.desc', { text: s.description || 'No description.', onclick: () => desc.classList.toggle('open') });
    const hero = el('div.hero',
      el('div.bd', { style: s.cover ? { backgroundImage: `url("${s.cover.replace(/["\\]/g, '')}")` } : {} }),
      el('button.btn.backb', { title: 'Back (Alt+Left)', onclick: () => K.back() }, icon('back'), 'Back'),
      el('div.wrap',
        el('div.poster', img(s.cover, s.title, '', 320)),
        el('div.info',
          el('div.row', el('span.tag', { text: P(provider)?.name, style: { color: P(provider)?.hue } }), s.status ? el('span.tag', { text: s.status }) : null, offline ? el('span.tag', { text: 'Offline' }) : null),
          el('h1', { text: s.title }),
          K.fans?.author?.(s) || (s.author ? el('div.muted', { text: s.author }) : null),
          el('div.tags', (s.tags || []).slice(0, 10).map(t => el('span.tag', { text: t }))),
          K.seriesBadges?.chip?.(s, key, chapters) || null,
          prog,
          el('div.row', readBtn, heart, liked,
            provider === 'koru' && !offline && K.tipCreator ? el('button.btn', { title: 'Tip the creator with Koins', onclick: () => K.tipCreator(slug, s.title, s.author) }, K.koin(16), 'Tip') : null,
            offline || !s.url ? null : el('button.btn.icon', { title: 'Open on the site', onclick: () => K.api.post('/k/open-external', { url: s.url }).catch(() => {}) }, icon('external')),
            K.libx?.findButton?.(s, chapters) || null))));
    if (K.flag(provider, slug).trash) root.append(el('div.glass', { style: { padding: '12px 16px', margin: '0 0 14px', display: 'flex', gap: '10px', alignItems: 'center' } },
      icon('trash'), el('span', { style: { flex: 1 }, text: 'You put this in Absolute trash, so it\'s hidden from your feed.' }),
      el('button.btn.small', { onclick: () => { const f = { ...K.data.flags[key] }; delete f.trash; if (f.hidden || f.completed) K.data.flags[key] = f; else delete K.data.flags[key]; K.save('flags'); K.toast('Restored', 'ok'); K.go('/series/' + provider + '/' + encodeURIComponent(slug), true); location.reload(); } }, icon('undo'), 'Restore')));
    root.append(hero, K.srcCheck?.seriesNote?.(s) || '', K.rx?.recapCard?.(s, chapters) || '', K.music?.seriesRow?.(s) || '', el('div', { style: { marginTop: '18px' } }, desc), K.libx?.seriesPanel?.(s) || '', K.chars?.section?.(s, chapters) || '', (!offline && K.disc?.similarRow?.(s)) || '');

    // chapters — Kotatsu style: long-press or right-click a chapter to start selecting, Shift-click for a range
    let asc = false, selecting = false, view = 'all', anchor = null;
    const selected = new Set();
    const listBox = el('div.list');
    const countFree = chapters.filter(c => !c.locked).length;
    const isDl = c => K.dl.index.has(`${provider}:${slug}:${c.slug}`);
    const oldestFirst = list => [...list].sort((a, b) => chapters.indexOf(b) - chapters.indexOf(a)); // chapters arrive newest first
    const unreadFree = () => oldestFirst(chapters.filter(c => !c.locked && !K.isRead(provider, slug, c.slug) && !isDl(c)));
    const startSelect = c => { selecting = true; selected.clear(); if (c && !c.locked) selected.add(c.slug); anchor = c?.slug || null; draw(); };
    const stopSelect = () => { selecting = false; selected.clear(); anchor = null; draw(); };
    const dlMenu = e => K.popMenu(e, s.title, [
      ['download', 'Next chapter', () => { const n = unreadFree()[0]; n ? K.downloadChapters(s, [n]) : K.toast('No unread chapters left to download.'); }],
      ['download', 'Next 5 unread', () => K.downloadChapters(s, unreadFree().slice(0, 5))],
      ['download', 'Next 10 unread', () => K.downloadChapters(s, unreadFree().slice(0, 10))],
      ['download', 'All unread', () => K.downloadChapters(s, unreadFree())],
      ['download', 'All free chapters', () => K.downloadChapters(s, oldestFirst(chapters.filter(c => !c.locked)))],
      '-',
      ['select', 'Choose chapters…', () => startSelect(null)],
      chapters.some(isDl) ? ['trash', 'Delete all downloads', async () => {
        if (!confirm(`Delete every downloaded chapter of ${s.title}?`)) return;
        await K.api.post('/k/dl/delete', { series: `${provider}:${slug}` }); await K.refreshDownloads(); draw();
      }, 'danger'] : null
    ]);
    const filterChips = el('div.row.chfilter');
    const drawChips = () => filterChips.replaceChildren(...[['all', 'All'], ['unread', 'Unread'], ['downloaded', 'Downloaded']].map(([k, l]) =>
      el('button.chip' + (view === k ? '.on' : ''), { onclick: () => { view = k; drawChips(); draw(); } }, l)));
    drawChips();
    root.append(el('div.section', el('h2', { text: 'Chapters' }), el('span.count', { text: `${chapters.length}${countFree !== chapters.length ? ` · ${chapters.length - countFree} locked` : ''}` }), el('div', { style: { flex: 1 } }),
      el('button.btn.small', { title: 'Oldest or newest first', onclick: () => { asc = !asc; draw(); } }, icon('sort'), 'Sort'),
      offline ? null : el('button.btn.small', { title: 'Select chapters (or long-press one)', onclick: () => selecting ? stopSelect() : startSelect(null) }, icon('select'), 'Select'),
      offline ? null : el('button.btn.small.primary', { title: 'Download options', onclick: dlMenu }, icon('download'), 'Download')));
    root.append(filterChips, listBox);
    // comments on the whole series (Koru's own works; each chapter has its own in the reader)
    if (provider === 'koru' && K.comments?.inline && !offline) root.append(el('div.cm-series', K.comments.inline(slug, K.comments.WORK)));
    const selbar = el('div.selbar.glass');

    function dlButton(c) {
      const id = `${provider}:${slug}:${c.slug}`;
      const b = el('button.dlbtn', { title: 'Download' });
      const job = K.dl.jobs.find(j => j.id === id && (j.state === 'downloading' || j.state === 'queued' || j.state === 'paused'));
      const saved = K.dl.index.has(id) || K.dl.jobs.some(j => j.id === id && j.state === 'done');
      b.dataset.sig = saved ? 'done' : job ? 'job' + job.state : 'none';
      if (saved) { b.classList.add('done'); b.title = 'Downloaded'; b.append(icon('check')); }
      else if (job) {
        const C = 2 * Math.PI * 14;
        const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        ring.setAttribute('viewBox', '0 0 34 34'); ring.setAttribute('class', 'ring');
        ring.innerHTML = `<circle class="tr" cx="17" cy="17" r="14"/><circle class="pr" cx="17" cy="17" r="14" stroke-dasharray="${C}" stroke-dashoffset="${C}"/>`;
        const pr = ring.lastChild;
        K.dlBar(pr, () => K.dl.frac(K.dl.jobs.find(j => j.id === id)), v => pr.setAttribute('stroke-dashoffset', (C * (1 - v)).toFixed(2)));
        b.append(ring, icon('x')); b.title = job.state === 'paused' ? 'Paused (resume it in Downloads). Cancel' : 'Cancel';
        if (job.state === 'paused') b.classList.add('paused');
        b.onclick = e => { e.stopPropagation(); K.api.post('/k/dl/cancel', { id }).then(pollQueue); };
        return b;
      } else b.append(icon('download'));
      b.onclick = e => { e.stopPropagation(); if (!b.classList.contains('done')) K.downloadChapters(s, [c]); };
      return b;
    }
    let shown = [];
    function paintRow(row) {
      const c = row._ch, on = selected.has(c.slug);
      row.classList.toggle('picked', on);
      const box = row.querySelector('.sel');
      if (box) { box.classList.toggle('on', on); box.replaceChildren(on ? icon('check') : ''); }
    }
    function toggle(c, row, range) {
      if (c.locked) return;
      if (range && anchor) {
        const a = shown.findIndex(x => x.slug === anchor), b = shown.findIndex(x => x.slug === c.slug);
        if (a >= 0 && b >= 0) { for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (!shown[i].locked) selected.add(shown[i].slug); for (const r of listBox.children) if (r._ch) paintRow(r); drawBar(); return; }
      }
      selected.has(c.slug) ? selected.delete(c.slug) : selected.add(c.slug);
      anchor = c.slug;
      paintRow(row); drawBar();
    }
    function makeRow(c, i) {
      const read = K.isRead(provider, slug, c.slug);
      const row = el('div.item' + (read ? '.read' : '') + (c.locked ? '.locked' : '') + (hist?.chapterSlug === c.slug ? '.current' : ''), { style: { '--i': Math.min(i, 20) } });
      row._ch = c;
      if (selecting && !c.locked) row.append(el('span.sel'));
      row.append(el('div.n', el('b', { text: c.name }), el('small', { text: c.locked ? (c.freeAt ? 'Locked · free ' + K.ago(c.freeAt) : 'Locked on the site') : K.ago(c.date) + (read ? ' · read' : '') })));
      if (c.locked) row.append(icon('lock'));
      else if (!offline || isDl(c)) row.append(dlButton(c));
      let pressT = 0, pressed = false;
      row.onpointerdown = e => { if (e.button !== 0 || offline) return; pressed = false; pressT = setTimeout(() => { pressed = true; if (!selecting) startSelect(c); else toggle(c, row); }, 480); };
      row.onpointerup = row.onpointerleave = () => clearTimeout(pressT);
      row.onclick = e => {
        if (pressed) { pressed = false; return; }
        if (c.locked) return K.toast('This chapter is locked on the site.');
        if (selecting) return toggle(c, row, e.shiftKey);
        K.go(`/read/${provider}/${encodeURIComponent(slug)}/${encodeURIComponent(c.slug)}`);
      };
      row.oncontextmenu = e => { e.preventDefault(); if (c.locked || offline) return; if (!selecting) startSelect(c); else toggle(c, row, e.shiftKey); };
      if (selecting) paintRow(row);
      return row;
    }
    function drawBar() {
      if (!selecting) { selbar.remove(); return; }
      const sel = chapters.filter(c => selected.has(c.slug));
      const anyDl = sel.some(isDl);
      selbar.replaceChildren(...[
        el('button.btn.small.icon', { title: 'Stop selecting', onclick: stopSelect }, icon('x')),
        el('b', { text: `${selected.size} selected` }), el('div', { style: { flex: 1 } }),
        el('button.btn.small', { title: 'Select all', onclick: () => { shown.filter(c => !c.locked).forEach(c => selected.add(c.slug)); draw(); } }, 'All'),
        el('button.btn.small', { title: 'Invert selection', onclick: () => { shown.filter(c => !c.locked).forEach(c => selected.has(c.slug) ? selected.delete(c.slug) : selected.add(c.slug)); draw(); } }, 'Invert'),
        el('button.btn.small', { title: 'Fill everything between the first and last selected', onclick: () => {
          const idx = shown.map((c, i) => selected.has(c.slug) ? i : -1).filter(i => i >= 0);
          if (idx.length < 2) return K.toast('Select two chapters first, then fill the range.');
          for (let i = idx[0]; i <= idx[idx.length - 1]; i++) if (!shown[i].locked) selected.add(shown[i].slug);
          draw();
        } }, 'Range'),
        el('button.btn.small', { disabled: !selected.size, onclick: () => { sel.forEach(c => K.markRead(provider, slug, c.slug, true)); draw(); } }, icon('check'), 'Read'),
        el('button.btn.small', { disabled: !selected.size, onclick: () => { sel.forEach(c => K.markRead(provider, slug, c.slug, false)); draw(); } }, 'Unread'),
        anyDl ? el('button.btn.small', { onclick: async () => { for (const c of sel.filter(isDl)) await K.api.post('/k/dl/delete', { id: `${provider}:${slug}:${c.slug}` }); await K.refreshDownloads(); draw(); } }, icon('trash'), 'Delete downloads') : null,
        el('button.btn.small.primary', { disabled: !selected.size, onclick: () => { K.downloadChapters(s, oldestFirst(sel)); stopSelect(); } }, icon('download'), 'Download')].filter(Boolean));
      if (!selbar.isConnected) root.append(selbar);
    }
    function draw() {
      let list = asc ? [...chapters].reverse() : chapters;
      if (view === 'unread') list = list.filter(c => !c.locked && !K.isRead(provider, slug, c.slug));
      else if (view === 'downloaded') list = list.filter(isDl);
      shown = list.slice(0, 800);
      listBox.classList.toggle('selecting', selecting);
      listBox.replaceChildren(...shown.map(makeRow));
      if (!shown.length) listBox.append(el('p.muted', { text: view === 'downloaded' ? 'No downloaded chapters yet.' : 'Nothing here.' }));
      if (list.length > 800) listBox.append(el('p.muted', { text: `Showing 800 of ${list.length}. Use Sort to see the others.` }));
      drawBar();
    }
    draw();
    const refreshButtons = () => {
      if (!root.isConnected || document.querySelector('.reader')) return;
      for (const row of listBox.children) {
        const c = row._ch;
        if (!c || c.locked) continue;
        const old = row.querySelector('.dlbtn');
        if (!old) continue;
        const id = `${provider}:${slug}:${c.slug}`, job = K.dl.jobs.find(j => j.id === id && (j.state === 'downloading' || j.state === 'queued' || j.state === 'paused'));
        const sig = K.dl.index.has(id) || K.dl.jobs.some(j => j.id === id && j.state === 'done') ? 'done' : job ? 'job' + job.state : 'none';
        if (old.dataset.sig !== sig) { const nb = dlButton(c); if (sig === 'done' && old.dataset.sig.startsWith('job')) nb.classList.add('pop'); old.replaceWith(nb); }
      }
    };
    document.addEventListener('koru-queue', refreshButtons);
    document.addEventListener('koru-downloads', refreshButtons);
    new MutationObserver((_, o) => { if (!root.isConnected) { document.removeEventListener('koru-queue', refreshButtons); document.removeEventListener('koru-downloads', refreshButtons); o.disconnect(); } }).observe(document.getElementById('main'), { childList: true });
  };

  // ---------- Downloads ----------
  // ---------- Downloads: local storage (covers + titles) and the download queue, Kotatsu style ----------
  const dlKey = s => `${s.provider}:${s.seriesSlug}`;
  const coverOf = s => s.cover || K.data.library[dlKey(s)]?.cover || K.data.history[dlKey(s)]?.cover || null;
  const chapSort = (a, b) => (a.number ?? -1) - (b.number ?? -1) || String(a.chapterName).localeCompare(String(b.chapterName), undefined, { numeric: true });
  const savedAt = s => Math.max(0, ...s.chapters.map(c => Date.parse(c.savedAt) || 0));
  // what "Continue" opens for a downloaded series: the chapter you were in, else the next unread one, else the first
  K.localResume = s => {
    const chs = [...s.chapters].sort(chapSort), h = K.data.history[dlKey(s)];
    const cur = h && chs.find(c => c.chapterSlug === h.chapterSlug);
    if (cur && !h.done) return { c: cur, label: 'Continue ' + cur.chapterName.replace(/ — .*/, ''), page: h.page };
    const after = cur ? chs.slice(chs.indexOf(cur) + 1) : chs;
    const next = after.find(c => !K.isRead(s.provider, s.seriesSlug, c.chapterSlug)) || chs.find(c => !K.isRead(s.provider, s.seriesSlug, c.chapterSlug));
    if (next) return { c: next, label: (cur || chs.some(c => K.isRead(s.provider, s.seriesSlug, c.chapterSlug)) ? 'Continue ' : 'Read ') + next.chapterName.replace(/ — .*/, '') };
    return { c: chs[0], label: 'Read again from ' + chs[0].chapterName.replace(/ — .*/, '') };
  };
  const readLocal = (s, c) => K.go(`/read/${s.provider}/${encodeURIComponent(s.seriesSlug)}/${encodeURIComponent(c.chapterSlug)}`);

  K.views.downloads = async function (root) {
    let tab = sessionStorage.getItem('koru-dltab') || 'saved';
    let sort = localStorage.getItem('koru-dlsort') || 'recent', q = '';
    const sub = el('div.sub');
    root.append(el('div.head', el('div', el('h1', { text: 'Downloads' }), sub), el('div.sp'),
      K.info?.platform === 'desktop' ? el('button.btn', { onclick: () => K.api.post('/k/open-downloads') }, icon('folder'), 'Open folder') : null));
    const store = el('div.storage.glass');
    const tabsBox = el('div.section'), body = el('div');
    root.append(store, tabsBox, body);

    function drawStore() {
      const series = K.dl.series || [], used = series.reduce((a, s) => a + s.bytes, 0), d = K.dl.disk;
      const count = series.reduce((a, s) => a + s.chapters.length, 0);
      sub.textContent = count ? `${series.length} series · ${count} chapters · ${K.bytes(used)}` : 'Save chapters to read anywhere, even offline';
      const kids = [el('div.row', { style: { justifyContent: 'space-between' } }, el('b', { text: 'Local storage' }),
        el('span.muted', { text: d ? `${K.bytes(d.free)} free of ${K.bytes(d.total)}` : K.bytes(used) + ' used' }))];
      if (d?.total) {
        const other = Math.max(0, d.total - d.free - used);
        kids.push(el('div.sbar', el('i.koru', { style: { width: Math.max(used ? 0.6 : 0, used / d.total * 100) + '%' } }), el('i.other', { style: { width: other / d.total * 100 + '%' } })),
          el('div.legend', el('span', el('i.koru'), 'Koru ' + K.bytes(used)), el('span', el('i.other'), 'Other files ' + K.bytes(other)), el('span', el('i.free'), 'Free ' + K.bytes(d.free))));
      }
      store.replaceChildren(...kids);
    }
    function drawTabs() {
      const busy = K.dl.jobs.filter(j => j.state === 'downloading' || j.state === 'queued' || j.state === 'paused' || j.state === 'failed').length;
      tabsBox.replaceChildren(segmented([['saved', 'Saved', 'folder'], ['queue', busy ? `Queue (${busy})` : 'Queue', 'download']], tab,
        v => { tab = v; sessionStorage.setItem('koru-dltab', v); drawBody(); }));
    }
    function drawBody() { tab === 'queue' ? drawQueue() : drawSaved(); }

    function drawSaved() {
      const all = K.dl.series || [];
      if (!all.length) { body.replaceChildren(el('div.empty', K.fox(), el('h3', { text: 'Nothing saved yet' }), el('p', { text: 'Open a series and use the download button, or select chapters and tap Download.' }))); return; }
      const search = el('input', { type: 'search', placeholder: 'Filter saved series', value: q, oninput: () => { q = search.value; paint(); } });
      const sortSel = el('select.sel-in', [['recent', 'Recently saved'], ['title', 'Title A–Z'], ['chapters', 'Most chapters'], ['size', 'Biggest']].map(([v, l]) => el('option', { value: v, text: l, selected: v === sort })));
      sortSel.onchange = () => { sort = sortSel.value; localStorage.setItem('koru-dlsort', sort); paint(); };
      const grid = el('div.grid');
      body.replaceChildren(el('div.row.dltools', el('label.searchbox.glass.small', icon('search'), search), sortSel), grid);
      function paint() {
        const list = all.filter(s => !q || s.title.toLowerCase().includes(q.toLowerCase()));
        const by = { recent: (a, b) => savedAt(b) - savedAt(a), title: (a, b) => a.title.localeCompare(b.title), chapters: (a, b) => b.chapters.length - a.chapters.length, size: (a, b) => b.bytes - a.bytes }[sort];
        list.sort(by);
        grid.replaceChildren(...list.map((s, i) => {
          const read = s.chapters.filter(c => K.isRead(s.provider, s.seriesSlug, c.chapterSlug)).length;
          const a = card({ provider: s.provider, slug: s.seriesSlug, title: s.title, cover: coverOf(s) }, i,
            { sub: `${s.chapters.length} chapter${s.chapters.length > 1 ? 's' : ''} · ${K.bytes(s.bytes)}`, progress: read / s.chapters.length, href: `#/local/${s.provider}/${encodeURIComponent(s.seriesSlug)}` });
          a.querySelector('.cv').append(el('span.dlcount', { title: 'Downloaded chapters' }, icon('download'), String(s.chapters.length)));
          return a;
        }));
        if (!list.length) grid.replaceChildren(el('p.muted', { text: 'No saved series match.' }));
      }
      paint();
    }

    // The queue is drawn once and then only updated: bars glide (K.dlBar) and nothing flickers or jumps. A chapter that
    // finishes stays a moment with a tick, then slides away, and its series bar never goes backwards.
    const Q = { root: null, groups: new Map(), toolSig: '' };
    const going = j => j.state === 'downloading' || j.state === 'queued';
    const pauseBtn = (series, paused, small) => el('button.btn.small' + (small ? '.icon' : ''), { title: paused ? 'Resume' : 'Pause', 'aria-label': paused ? 'Resume' : 'Pause',
      onclick: async e => { e.currentTarget.disabled = true; await K.api.post(paused ? '/k/dl/resume' : '/k/dl/pause', { series }).catch(() => {}); if (paused) pollQueue(); else K.api.get('/k/dl/queue').then(q => { K.dl.jobs = q.jobs; noteProgress(q.jobs); document.dispatchEvent(new CustomEvent('koru-queue')); K.setNavBadge('downloads', q.jobs.some(going)); }).catch(() => {}); } },
      icon(paused ? 'play' : 'pause'), small ? null : (paused ? 'Resume' : 'Pause'));
    const leaving = (node, then) => { node.classList.add('gone'); setTimeout(() => { node.remove(); then?.(); }, 380); };
    const etaText = s => s < 60 ? `about ${Math.max(1, Math.round(s / 5) * 5)} s left` : `about ${Math.round(s / 60)} min left`;
    function makeGroup(key, j0) {
      const cover = j0.cover || K.data.library[key]?.cover;
      const G = { key, rows: new Map(), goneDone: 0, goneTotal: 0, pk: '' };
      G.meta = el('span.muted.qmeta'); G.pause = el('span.qpause'); G.fill = el('i'); G.rowsBox = el('div.qrows');
      G.el = el('div.qgroup.glass', el('div.th', img(cover, j0.seriesTitle)),
        el('div.qbody', el('div.row', { style: { justifyContent: 'space-between', gap: '8px' } }, el('b', { text: j0.seriesTitle }), el('span', { style: { flex: 1 } }), G.meta, G.pause),
          el('div.qbar', G.fill), G.rowsBox));
      K.dlBar(G.fill, () => { let d = G.goneDone, t = G.goneTotal; for (const R of G.rows.values()) { if (R.leaving) continue; const n = R.job.total || 0; d += K.dl.frac(R.job) * n; t += n; } return t ? d / t : 0; },
        v => { G.fill.style.transform = `scaleX(${v.toFixed(4)})`; });
      return G;
    }
    function makeRow(j) {
      const R = { job: j, st: '', info: el('small.muted'), act: el('span.qact'), fill: el('i') };
      R.el = el('div.qrow-w', el('div.qrow', el('span.qname', { text: j.chapterName.replace(/ — .*/, '') }), R.info, R.act, el('div.qbar.thin', R.fill)));
      K.dlBar(R.fill, () => K.dl.frac(R.job), v => { R.fill.style.transform = `scaleX(${v.toFixed(4)})`; });
      return R;
    }
    function updateRow(R, j) {
      R.job = j;
      R.info.textContent = j.state === 'queued' ? (j.retry ? `Trying again in a moment · ${j.done} / ${j.total} pages` : 'Waiting') : j.state === 'paused' ? `Paused · ${j.done} / ${j.total} pages` : j.state === 'failed' ? (j.error || 'Failed') : j.state === 'done' ? 'Saved' : `${j.done} / ${j.total} pages`;
      if (R.st === j.state) return;
      R.st = j.state;
      R.el.dataset.state = j.state;
      R.act.replaceChildren(j.state === 'done' ? el('span.qdone', icon('check')) : j.state === 'failed' ? '' : el('button.btn.small.icon', { title: 'Cancel', 'aria-label': 'Cancel', onclick: () => K.api.post('/k/dl/cancel', { id: j.id }).then(pollQueue) }, icon('x')));
    }
    function drawQueue() {
      const now = Date.now();
      const shown = j => going(j) || j.state === 'paused' || j.state === 'failed' || (j.state === 'done' && now - (K.dl.prog[j.id]?.doneAt || 0) < 2600);
      const jobs = K.dl.jobs.filter(shown);
      if (!Q.root?.isConnected) {
        Q.groups.clear(); Q.toolSig = '';
        Q.tools = el('div.row.qtools', { style: { justifyContent: 'flex-end', gap: '8px', marginBottom: '10px' } }); Q.list = el('div.qlist');
        Q.empty = el('div.empty', K.fox(), el('h3', { text: 'Nothing downloading' }), el('p', { text: 'Chapters you download show up here with their progress.' }));
        Q.root = el('div.qwrap', Q.tools, Q.list, Q.empty);
        body.replaceChildren(Q.root);
      }
      Q.empty.hidden = jobs.length > 0 || Q.groups.size > 0;
      const live = jobs.filter(j => j.state !== 'done'), anyGoing = live.some(going), anyPaused = live.some(j => j.state === 'paused');
      const sig = live.length ? `${anyGoing}${anyPaused}` : '';
      if (sig !== Q.toolSig) {
        Q.toolSig = sig;
        Q.tools.replaceChildren(...(live.length ? [
          anyGoing ? el('button.btn.small', { onclick: () => pauseBtn('*', false).click() }, icon('pause'), 'Pause all') : null,
          anyPaused ? el('button.btn.small', { onclick: () => pauseBtn('*', true).click() }, icon('play'), 'Resume all') : null,
          el('button.btn.small', { onclick: () => K.api.post('/k/dl/cancel', { id: '*' }).then(pollQueue) }, icon('x'), 'Cancel all')].filter(Boolean) : []));
      }
      const groups = new Map();
      for (const j of jobs) { const k = `${j.provider}:${j.seriesSlug}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(j); }
      for (const [k, G] of Q.groups) if (!groups.has(k) && !G.leaving) { G.leaving = true; leaving(G.el, () => { Q.groups.delete(k); if (!Q.groups.size && !K.dl.jobs.some(shown)) Q.empty.hidden = false; }); }
      for (const [k, js] of groups) {
        let G = Q.groups.get(k);
        if (!G || G.leaving) { G = makeGroup(k, js[0]); Q.groups.set(k, G); Q.list.append(G.el); }
        const ids = new Set(js.map(j => j.id));
        for (const [id, R] of G.rows) if (!ids.has(id) && !R.leaving) {
          R.leaving = true;
          if (R.job.state === 'done' || R.st === 'done') { G.goneDone += R.job.total || 0; G.goneTotal += R.job.total || 0; }
          leaving(R.el, () => G.rows.delete(id));
        }
        for (const j of js) {
          let R = G.rows.get(j.id);
          if (!R || R.leaving) { R = makeRow(j); G.rows.set(j.id, R); G.rowsBox.append(R.el); }
          updateRow(R, j);
        }
        const lj = js.filter(j => j.state !== 'done'), paused = lj.length > 0 && lj.every(j => j.state === 'paused' || j.state === 'failed') && lj.some(j => j.state === 'paused'), canPause = lj.some(going);
        G.el.classList.toggle('paused', paused);
        const left = lj.reduce((a, j) => a + Math.max(0, (j.total || 0) - (j.done || 0)), 0), rate = lj.reduce((a, j) => a + (K.dl.prog[j.id]?.rate || 0), 0);
        G.meta.textContent = (paused ? 'Paused · ' : '') + (lj.length ? `${lj.length} chapter${lj.length > 1 ? 's' : ''}` : 'Done') + (!paused && rate > 0.05 && left ? ' · ' + etaText(left / rate) : '');
        const pk = paused ? 'p' : canPause ? 'g' : '';
        if (pk !== G.pk) { G.pk = pk; G.pause.replaceChildren(pk ? pauseBtn(k, paused) : ''); }
      }
    }

    drawStore(); drawTabs(); drawBody();
    const onQ = () => { if (!root.isConnected || document.querySelector('.reader')) return; drawTabs(); if (tab === 'queue') drawQueue(); };
    const onD = () => { if (!root.isConnected || document.querySelector('.reader')) return; drawStore(); if (tab === 'saved') drawSaved(); };
    document.addEventListener('koru-queue', onQ); document.addEventListener('koru-downloads', onD);
    await K.refreshDownloads();
    pollQueue();
  };

  // ---------- one downloaded series: its saved chapters, Continue, delete, Kotatsu style ----------
  K.views.local = async function (root, r) {
    const [provider, slug] = r.parts;
    if (!K.dl.series) await K.refreshDownloads();
    const find = () => (K.dl.series || []).find(x => x.provider === provider && x.seriesSlug === slug);
    let s = find();
    if (!s) { root.append(el('div.empty', K.fox(), el('h3', { text: 'Not downloaded' }), el('p', { text: 'This series has no saved chapters on this ' + (K.info?.platform === 'android' ? 'phone.' : 'PC.') }),
      el('a.btn', { href: '#/downloads' }, icon('back'), 'Back to downloads'))); return; }
    let newest = localStorage.getItem('koru-localsort') !== 'old', picking = false;
    const picked = new Set();
    const hero = el('div.hero'), tools = el('div.section'), list = el('div.list.chlist');
    root.append(hero, tools, list);

    function drawHero() {
      const cover = coverOf(s), res = K.localResume(s);
      const read = s.chapters.filter(c => K.isRead(provider, slug, c.chapterSlug)).length;
      hero.replaceChildren(
        el('div.bd', { style: cover ? { backgroundImage: `url("${cover.replace(/["\\]/g, '')}")` } : {} }),
        el('button.btn.backb', { title: 'Back (Alt+Left)', onclick: () => K.back() }, icon('back'), 'Back'),
        el('div.wrap',
          el('div.poster', img(cover, s.title, '', 320)),
          el('div.info',
            el('span.tag', { text: (P(provider)?.name || provider) + (K.info?.platform === 'android' ? ' · saved on this phone' : ' · saved on this PC') }),
            el('h1', { text: s.title }),
            el('div.muted', { text: `${s.chapters.length} chapters downloaded · ${K.bytes(s.bytes)} · ${read} read` }),
            el('div.sprog', el('i', { style: { width: Math.round(read / s.chapters.length * 100) + '%' } })),
            el('div.row', { style: { marginTop: '16px' } },
              el('button.btn.primary', { onclick: () => readLocal(s, res.c) }, icon('play'), res.label),
              el('a.btn', { href: `#/series/${provider}/${encodeURIComponent(slug)}` }, icon('explore'), 'Series page'),
              K.libx?.cbzLink?.({ series: s.chapters[0].dir.split('/')[0] }, s.title, 'Export CBZ') || null,
              el('button.btn', { title: 'Delete every downloaded chapter of this series', onclick: async () => {
                if (!confirm(`Delete all ${s.chapters.length} downloaded chapters of ${s.title}? They can be downloaded again later.`)) return;
                await K.api.post('/k/dl/delete', { series: `${provider}:${slug}` }); await K.refreshDownloads(); K.toast('Downloads deleted'); K.go('/downloads', true);
              } }, icon('trash'), 'Delete all')))));
    }
    function drawTools() {
      tools.replaceChildren(el('h2', { text: 'Saved chapters' }), el('span.count', { text: String(s.chapters.length) }), el('div', { style: { flex: 1 } }),
        picking
          ? el('div.row', el('span.muted', { text: picked.size + ' selected' }),
            el('button.btn.small', { onclick: () => { s.chapters.forEach(c => picked.add(c.id)); drawList(); drawTools(); } }, 'All'),
            el('button.btn.small', { disabled: !picked.size, onclick: () => { for (const c of s.chapters) if (picked.has(c.id)) K.markRead(provider, slug, c.chapterSlug, true); done(); } }, icon('done'), 'Mark read'),
            el('button.btn.small', { disabled: !picked.size, onclick: () => { for (const c of s.chapters) if (picked.has(c.id)) K.markRead(provider, slug, c.chapterSlug, false); done(); } }, icon('undo'), 'Mark unread'),
            el('button.btn.small', { disabled: !picked.size, onclick: async () => {
              if (!confirm(`Delete ${picked.size} downloaded chapter${picked.size > 1 ? 's' : ''}?`)) return;
              for (const id of picked) await K.api.post('/k/dl/delete', { id });
              await K.refreshDownloads(); s = find(); if (!s) { K.go('/downloads', true); return; } done();
            } }, icon('trash'), 'Delete'),
            el('button.btn.small', { onclick: () => { picking = false; picked.clear(); drawTools(); drawList(); } }, icon('x'), 'Done'))
          : el('div.row',
            el('button.btn.small', { onclick: () => { newest = !newest; localStorage.setItem('koru-localsort', newest ? 'new' : 'old'); drawTools(); drawList(); } }, icon('refresh'), newest ? 'Newest first' : 'Oldest first'),
            el('button.btn.small', { onclick: () => { picking = true; drawTools(); drawList(); } }, icon('select'), 'Select')));
    }
    function done() { picking = false; picked.clear(); drawHero(); drawTools(); drawList(); }
    function drawList() {
      const h = K.data.history[`${provider}:${slug}`];
      const chs = [...s.chapters].sort(chapSort);
      if (newest) chs.reverse();
      list.replaceChildren(...chs.map((c, i) => {
        const read = K.isRead(provider, slug, c.chapterSlug), cur = h?.chapterSlug === c.chapterSlug && !h.done;
        const row = el('div.item' + (read ? '.read' : '') + (cur ? '.current' : '') + (picked.has(c.id) ? '.picked' : ''), { style: { '--i': Math.min(i, 20) } },
          picking ? el('span.check', picked.has(c.id) ? icon('done') : null) : null,
          el('div.n', el('b', { text: c.chapterName }),
            el('small', { text: [cur ? `Reading · page ${(h.page || 0) + 1} of ${c.files.length}` : read ? 'Read' : null, `${c.files.length} pages`, K.bytes(c.bytes || 0), c.savedAt ? 'saved ' + K.ago(c.savedAt) : null].filter(Boolean).join(' · ') })),
          picking ? null : K.libx?.cbzLink?.({ dir: c.dir }, `${s.title} - ${c.chapterName.replace(/ — .*/, '')}`) || null,
          picking ? null : el('button.btn.small.icon', { title: 'Delete this download', onclick: async e => {
            e.stopPropagation(); await K.api.post('/k/dl/delete', { id: c.id }); await K.refreshDownloads(); s = find();
            if (!s) { K.go('/downloads', true); return; } drawHero(); drawTools(); drawList();
          } }, icon('trash')));
        row.onclick = () => { if (picking) { picked.has(c.id) ? picked.delete(c.id) : picked.add(c.id); drawTools(); drawList(); } else readLocal(s, c); };
        row.addEventListener('contextmenu', e => { e.preventDefault(); if (!picking) { picking = true; picked.add(c.id); drawTools(); drawList(); } });
        return row;
      }));
    }
    drawHero(); drawTools(); drawList();
  };
  // ---------- Stats: reading time, chapters, series, and your top series for a period ----------
  K.views.stats = async function (root) {
    let period = sessionStorage.getItem('koru-statp') || 'month', offset = 0;
    root.append(el('div.head', el('div', el('h1', { text: 'Stats' }), el('div.sub', { text: 'Counted only while you’re actually reading' })), el('div.sp'),
      K.views.wrapped ? el('button.btn.primary', { onclick: () => K.go('/wrapped') }, icon('sparkle'), 'Your Wrapped') : ''));
    const bar = el('div.row.statbar'), body = el('div');
    root.append(bar, body);
    const fmt = ms => { const m = Math.round(ms / 60000); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm'; };
    const dk = d => K.dayKey(d);
    function range() {
      const now = new Date(); now.setHours(0, 0, 0, 0);
      if (period === 'week') { const end = new Date(now); end.setDate(end.getDate() - offset * 7); const start = new Date(end); start.setDate(start.getDate() - 6); return { start, end, label: offset ? `${start.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${end.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : 'Last 7 days' }; }
      if (period === 'month') { const start = new Date(now.getFullYear(), now.getMonth() - offset, 1); const end = new Date(start.getFullYear(), start.getMonth() + 1, 0); return { start, end, label: start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) }; }
      if (period === 'year') { const y = now.getFullYear() - offset; return { start: new Date(y, 0, 1), end: new Date(y, 11, 31), label: String(y) }; }
      return { start: new Date(2000, 0, 1), end: now, label: 'All time' };
    }
    function drawBar() {
      const r = range();
      bar.replaceChildren(
        segmented([['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['all', 'All time']], period, v => { period = v; offset = 0; sessionStorage.setItem('koru-statp', v); drawBar(); draw(); }),
        period === 'all' ? null : el('div.row.statnav',
          el('button.btn.small.icon', { title: 'Earlier', onclick: () => { offset++; drawBar(); draw(); } }, icon('back')),
          el('b', { text: r.label }),
          el('button.btn.small.icon', { title: 'Later', disabled: offset === 0, onclick: () => { offset = Math.max(0, offset - 1); drawBar(); draw(); } }, icon('next'))));
    }
    function draw() {
      const st = K.statsAll?.() || K.data.stats || {}, days = st.days || {}, meta = st.series || {};   // with GitHub sync: both PCs
      const r = range(), from = dk(r.start), to = dk(r.end);
      const inRange = Object.entries(days).filter(([d]) => d >= from && d <= to);
      if (!Object.keys(days).length) { body.replaceChildren(el('div.empty', K.fox(), el('h3', { text: 'No reading yet' }), el('p', { text: 'Open a chapter and read. Koru counts the time you’re actively reading, and your top series show up here.' }))); return; }
      const total = inRange.reduce((a, [, d]) => a + (d.ms || 0), 0), chapters = inRange.reduce((a, [, d]) => a + (d.ch || 0), 0);
      const per = {};
      for (const [, d] of inRange) {
        for (const [k, ms] of Object.entries(d.s || {})) (per[k] ||= { ms: 0, ch: 0 }).ms += ms;
        for (const [k, n] of Object.entries(d.c || {})) (per[k] ||= { ms: 0, ch: 0 }).ch += n;
      }
      const seriesN = Object.values(per).filter(x => x.ms >= 60000 || x.ch).length;
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const firstDay = Object.keys(days).sort()[0];
      const spanStart = period === 'all' ? new Date(firstDay + 'T00:00') : r.start;
      const spanEnd = r.end > today ? today : r.end;
      const dayCount = Math.max(1, Math.round((spanEnd - spanStart) / 864e5) + 1);
      // current streak: days in a row (ending today or yesterday) with at least a minute of reading
      let streak = 0; { const d = new Date(today); if (!((days[dk(d)]?.ms || 0) >= 60000)) d.setDate(d.getDate() - 1); while ((days[dk(d)]?.ms || 0) >= 60000) { streak++; d.setDate(d.getDate() - 1); } }
      if (K.lively?.streak) streak = K.lively.streak().n;   // the same streak as the Library's (restores and pauses count)
      const tiles = el('div.tiles',
        tile('Reading time', fmt(total), period === 'all' ? 'since ' + new Date(firstDay + 'T00:00').toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : r.label),
        tile('Chapters read', String(chapters), chapters ? (chapters / dayCount).toFixed(1) + ' a day' : 'finish a chapter to count it'),
        tile('Series read', String(seriesN), 'at least a minute each'),
        tile('Daily average', fmt(total / dayCount), dayCount + ' day' + (dayCount > 1 ? 's' : '')),
        tile('Streak', streak + (streak === 1 ? ' day' : ' days'), 'in a row, a minute or more'));
      body.replaceChildren(tiles, chart(r, days), topList(per, meta), ...[K.lively?.badgesCard?.(), K.seriesBadges?.card?.()].filter(Boolean));
    }
    function tile(label, value, sub) { return el('div.tile.glass', el('small', { text: label }), el('b', { text: value }), el('span.muted', { text: sub })); }
    // one bar per day (per month for a year or all time): how long you read
    function chart(r, days) {
      const bins = [];
      if (period === 'year' || period === 'all') {
        const months = period === 'year' ? Array.from({ length: 12 }, (_, i) => new Date(r.start.getFullYear(), i, 1))
          : Array.from({ length: 12 }, (_, i) => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth() - 11 + i, 1); });
        for (const m of months) {
          const pre = m.getFullYear() + '-' + String(m.getMonth() + 1).padStart(2, '0');
          const ms = Object.entries(days).filter(([d]) => d.startsWith(pre)).reduce((a, [, d]) => a + (d.ms || 0), 0);
          bins.push({ ms, label: m.toLocaleDateString(undefined, { month: 'short' }), tip: m.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), tick: true });
        }
      } else {
        for (let d = new Date(r.start), i = 0; d <= r.end; d.setDate(d.getDate() + 1), i++) {
          const ms = days[dk(d)]?.ms || 0;
          bins.push({ ms, label: period === 'week' ? d.toLocaleDateString(undefined, { weekday: 'short' }) : String(d.getDate()),
            tip: d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }), tick: period === 'week' || d.getDate() === 1 || d.getDate() % 5 === 0, future: d > new Date() });
        }
      }
      const max = Math.max(...bins.map(b => b.ms), 60000);
      const tip = el('div.ctip');
      const plot = el('div.plot', ...bins.map(b => {
        const col = el('div.col' + (b.future ? '.future' : ''), el('i', { style: { height: (b.ms ? Math.max(3, b.ms / max * 100) : 0) + '%' } }), el('span', { text: b.tick ? b.label : '' }));
        col.addEventListener('pointerenter', () => { tip.replaceChildren(el('b', { text: b.ms ? fmt(b.ms) : 'No reading' }), el('small', { text: b.tip })); tip.classList.add('on'); col.classList.add('hot'); });
        col.addEventListener('pointermove', e => { const box = plot.getBoundingClientRect(); tip.style.left = Math.min(box.width - 140, Math.max(0, e.clientX - box.left - 70)) + 'px'; });
        col.addEventListener('pointerleave', () => { tip.classList.remove('on'); col.classList.remove('hot'); });
        return col;
      }), tip);
      return el('div.chartcard.glass', el('div.row', { style: { justifyContent: 'space-between' } }, el('b', { text: 'Reading time' }), el('small.muted', { text: 'top line ' + fmt(max) })), plot);
    }
    function topList(per, meta) {
      const top = Object.entries(per).filter(([, x]) => x.ms > 0 || x.ch).sort((a, b) => b[1].ms - a[1].ms).slice(0, 10);
      if (!top.length) return el('div.chartcard.glass', el('b', { text: 'Top series' }), el('p.muted', { text: 'Nothing read in this period.' }));
      const best = top[0][1].ms || 1;
      return el('div.chartcard.glass', el('b', { text: period === 'month' ? 'Top series this month' : period === 'week' ? 'Top series this week' : period === 'year' ? 'Top series this year' : 'Top series' }),
        el('div.toplist', ...top.map(([k, x], i) => {
          const m = meta[k] || {}, [provider, ...rest] = k.split(':'), slug = m.slug || rest.join(':');
          return el('a.toprow', { href: `#/series/${provider}/${encodeURIComponent(slug)}` },
            el('span.rank', { text: String(i + 1) }),
            el('div.th', img(m.cover || K.data.library[k]?.cover || K.data.history[k]?.cover, '')),
            el('div.tinfo', el('b', { text: m.title || slug }), el('small.muted', { text: (P(provider)?.name || provider) + (x.ch ? ` · ${x.ch} chapter${x.ch > 1 ? 's' : ''}` : '') }),
              el('div.tbar', el('i', { style: { width: Math.max(2, x.ms / best * 100) + '%' } }))),
            el('b.ttime', { text: fmt(x.ms) }));
        })));
    }
    drawBar(); draw();
  };
})();
