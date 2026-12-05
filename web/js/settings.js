// Koru settings: Appearance (every colour, transparency, glass, glow, motion, shape, text, sidebar),
// Reader, Library and data, About.
'use strict';
(function () {
  const { el, icon } = K;
  const { slider, toggle, select, panel } = K.setUI;   // look-settings.js, shared with Koru Studio

  // ---------- sections: the panels, grouped, with a side menu and a search ----------
  const SECTIONS = [
    { id: 'look', name: 'Appearance', ic: 'palette', sub: 'Style, colours, glass, wallpaper, motion and the sidebar.', has: ['Style', 'App icon', 'Looks', 'Colours', 'Gradients', 'Wallpaper', 'Glass', 'Glow', 'Series colours', 'Motion', 'Shape and text', 'Sidebar', 'Bottom bar'] },
    { id: 'read', name: 'Reading', ic: 'book', sub: 'How chapters open, scroll and look, plus sounds, sharpening and translation.', has: ['Pages and layout', 'Moving through chapters', 'Ambient light', 'Night filter', 'While you read', 'Reader'] },
    { id: 'library', rest: true, name: 'Library & sync', ic: 'folder', sub: 'Your data, backups, importing from other apps and keeping your PCs the same.', has: ['Your Koru account', 'Library and data', 'When a source goes down', 'Import from another app', 'Sync between PCs', 'Sync with your PC', 'Privacy'] },
    { id: 'pc', name: 'Windows', ic: 'pages', sub: 'Koru on your desktop: the taskbar, the desktop widget and the Now playing player.', has: ['Taskbar', 'Desktop', 'Now playing', 'Discord'] },
    { id: 'speed', name: 'Performance', ic: 'chart', sub: 'Graphics, smoothness, adding a source and checking the sources.', has: ['Graphics', 'Add or remove sources', 'Sources'] },
    { id: 'music', name: 'Music', ic: 'music', sub: 'Songs from YouTube Music inside Koru: how the player shows, volume and your Glasswave library.', has: ['Music'] },
    { id: 'about', name: 'About', ic: 'sparkle', sub: 'Your version and updates.', has: ['About'] }
  ];
  // "Show the song when you tap the page" (songchip.js). On Android the phone has to let Koru see what's playing.
  function songRow(ro, setR) {
    const t = toggle('Show the song when you tap the page', ro.songChip, v => { setR({ songChip: v }); paint(); }, 'Tap while reading: the song and artist you\'re listening to (Spotify, YouTube Music, YouTube, Boomplay, Audiomack…) show for a moment, then fade');
    if (K.info?.platform !== 'android') return t;
    const note = el('div.row.songacc', { style: { marginTop: '6px', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } });
    const paint = async () => {
      if (K.readerSettings().songChip === false || !K.songChip) { note.replaceChildren(); return; }
      const ok = await K.songChip.access();
      note.replaceChildren(ok ? el('small.muted', { text: 'Koru can see what\'s playing.' })
        : el('small.muted', { text: 'Your phone asks first: allow Koru to see what\'s playing. Koru only reads the song and artist, never your notifications.' }),
        ok ? null : el('button.btn.small.primary', { onclick: async () => { await K.songChip.allow(); setTimeout(paint, 1500); } }, icon('check'), 'Allow'),
        ok ? null : el('small.muted', { text: 'If the switch is greyed out ("Restricted setting"): open App info, tap ⋮ → Allow restricted settings, then tap Allow again.' }),
        ok ? null : el('button.btn.small', { onclick: () => K.api.post('/k/media/access', { appInfo: true }).catch(() => {}) }, icon('settings'), 'App info'));
    };
    paint(); document.addEventListener('visibilitychange', () => { if (!document.hidden && note.isConnected) paint(); });
    t.append(note); return t;
  }
  // the Reader panel's many rows, sorted into smaller cards (each row keeps working: it's moved, not rebuilt)
  const READER_CARDS = [
    ['Pages and layout', 'pages', 'How pages sit on the screen.', ['Layout', 'Page width', 'Gap between pages', 'Right to left', 'Two pages side by side', 'First page alone', 'Tap sides to turn', 'Zen mode']],
    ['Moving through chapters', 'scroll', 'Auto-scroll, what comes next, and saving ahead.', ['Auto-scroll speed', 'Auto page turn', 'Start auto-scroll on every chapter', 'Next-chapter countdown', 'Keep reading into the next chapter', 'Pages to load ahead', 'Download next chapters while reading', 'Remove those after reading']],
    ['Ambient light', 'sparkle', 'The colours of the page glowing around it.', ['Ambient light', 'Ambient follows', 'Ambient strength', 'Ambient softness', 'Ambient colour', 'Ambient smoothness', 'Calm bright pages']],
    ['Night filter', 'eyeoff', 'Warmer, dimmer pages at night.', ['Night filter', 'Night warmth', 'Night brightness', 'Turn the night filter on by itself', 'Night starts at', 'Night ends at']],
    ['While you read', 'book', 'Sounds, sharpening, translation, messages, your song and little extras.', []]
  ];
  function splitReader(p) {
    const rows = [...p.querySelectorAll(':scope > .ctl, :scope > *:not(h3):not(p)')];
    const cards = READER_CARDS.map(([t, ic, sub]) => el('section.panel.glass', el('h3', icon(ic), t), el('p', { text: sub })));
    for (const r of rows) {
      const lab = (r.querySelector('.lab')?.firstChild?.textContent || '').trim();
      let i = READER_CARDS.findIndex(c => c[3].includes(lab));
      if (i < 0) i = READER_CARDS.length - 1;
      cards[i].append(r);
    }
    return cards.filter(c => c.children.length > 2);
  }
  K.views.settings = async function (root) {
    root.append(el('div.head', el('div', el('h1', { text: 'Settings' }), el('div.sub', { text: 'Make Koru yours. Every change shows up right away.' }))));
    const body = el('div');
    root.append(body);
    const draw = () => {
      const scroll = root.closest('.view')?.scrollTop;
      body.replaceChildren(build());
      if (scroll) root.closest('.view').scrollTop = scroll;
    };
    const redraw = draw;   // build() has its own draw further down (the source check)
    draw();

    function build() {
      const t = K.theme.current();
      const set = patch => K.theme.set(patch);
      const grid = el('div.set-grid');
      grid.append(...K.lookPanels(redraw));

      // reader
      const ro = K.readerSettings();
      const setR = patch => { K.data.settings.reader = { ...K.readerSettings(), ...patch }; K.save('settings'); };
      grid.append(panel('book', 'Reader', 'Defaults for every chapter. You can also change these while reading.',
        el('div.ctl', el('div.lab', { text: 'Layout' }), K.segmented([['strip', 'Long strip', 'scroll'], ['paged', 'Pages', 'pages']], ro.mode, v => setR({ mode: v }))),
        slider('Page width', ro.width, 400, 1600, 20, 'px', v => setR({ width: v })),
        slider('Gap between pages', ro.gap, 0, 40, 1, 'px', v => setR({ gap: v })),
        slider('Pages to load ahead', ro.preload, 1, 10, 1, '', v => setR({ preload: v })),
        slider('Auto-scroll speed', ro.autoSpeed, 15, 700, 5, ' px/s', v => setR({ autoSpeed: v }), 'Long strip. Press S while reading, or the arrows button in the top bar'),
        slider('Auto page turn', ro.autoSecs, 3, 60, 1, ' s', v => setR({ autoSecs: v }), 'Page mode: seconds on each page'),
        toggle('Start auto-scroll on every chapter', ro.autoStart, v => setR({ autoStart: v })),
        toggle('Ambient light', ro.ambient, v => setR({ ambient: v }), 'The colours of what you\'re reading glow in the space around the pages'),
        select('Ambient follows', [['scroll', 'What\'s on screen, as you scroll'], ['page', 'The whole page']], ro.ambMode, v => setR({ ambMode: v })),
        slider('Ambient strength', ro.ambStrength, 0, 100, 1, '%', v => setR({ ambStrength: v })),
        slider('Ambient softness', ro.ambBlur, 20, 220, 5, 'px', v => setR({ ambBlur: v })),
        slider('Ambient colour', ro.ambSat, 60, 250, 5, '%', v => setR({ ambSat: v }), 'How rich the glow colours are'),
        slider('Ambient smoothness', ro.ambEase, 0, 100, 1, '%', v => setR({ ambEase: v }), 'Higher: the light changes more slowly and gently'),
        toggle('Calm bright pages', ro.ambCalm, v => setR({ ambCalm: v }), 'White or very bright pages glow less, so they don\'t glare at night'),
        toggle('Right to left', ro.rtl, v => setR({ rtl: v }), 'For manga in page mode'),
        toggle('Next-chapter countdown', ro.countdown, v => setR({ countdown: v }), 'In page mode, or in the long strip with “Keep reading into the next chapter” off: the end of a chapter shows the next one and opens it after 3, 2, 1. Click, scroll up or press a key to stay; Enter opens it now'),
        toggle('Keep reading into the next chapter', ro.autoNext, v => setR({ autoNext: v }), 'Long strip: the next chapter joins underneath as you reach the end, like Kotatsu'),
        toggle('Tap sides to turn', ro.tapZones, v => setR({ tapZones: v })),
        ...(K.rx?.settingsPanel?.({ toggle, select, slider, ro, setR }) || []),   // sharpen, ambient sound (reader-extras.js)
        toggle('Zen mode', ro.zen, v => setR({ zen: v }), 'Chapters open full screen with just the pages. Press Z while reading to switch'),
        select('Two pages side by side', [['off', 'Off'], ['auto', 'Auto: when the window is wider than tall'], ['on', 'Always']], ro.spread, v => setR({ spread: v })),
        toggle('First page alone', ro.spreadCover, v => setR({ spreadCover: v }), 'Two-page view: the cover shows by itself, then pages pair up. Wide pages always show alone'),
        toggle('Night filter', ro.night, v => setR({ night: v }), 'Warmer, dimmer pages for reading in the dark. Press Shift+N while reading to switch'),
        slider('Night warmth', ro.nightWarm, 0, 100, 1, '%', v => setR({ nightWarm: v }), 'How orange the night filter is'),
        slider('Night brightness', ro.nightDim, 30, 100, 1, '%', v => setR({ nightDim: v }), 'Lower: darker pages'),
        toggle('Turn the night filter on by itself', ro.nightAuto, v => setR({ nightAuto: v }), 'Between the hours below, every day'),
        select('Night starts at', Array.from({ length: 24 }, (_, h) => [String(h), new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })]), String(ro.nightFrom), v => setR({ nightFrom: Number(v) })),
        select('Night ends at', Array.from({ length: 24 }, (_, h) => [String(h), new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })]), String(ro.nightTo), v => setR({ nightTo: Number(v) })),
        toggle('Show the time', ro.clock, v => setR({ clock: v }),'A small clock while you read: in the top bar, and in the corner when the bars hide as you scroll or in zen mode'),
        toggle('Show frame rate', ro.fps, v => setR({ fps: v }), 'A small meter while reading, to check for lag'),
        toggle('Message notifications while reading', ro.msgNotify, v => setR({ msgNotify: v }), (K.info?.platform === 'android' ? 'A phone notification' : 'A Windows notification') + ' with who messaged you and what they said, while you read. Off: read without interruptions'),
        K.native?.() ? songRow(ro, setR) : null,
        select('Download next chapters while reading', [['0', 'Off'], ['1', 'Next chapter'], ['2', 'Next 2 chapters'], ['3', 'Next 3 chapters']], String(ro.autoDl), v => setR({ autoDl: Number(v) })),
        toggle('Remove those after reading', ro.autoDlClean, v => setR({ autoDlClean: v }), 'Chapters Koru saved by itself are deleted once read. Ones you download yourself always stay')));

      if (K.info?.platform === 'android') {
        // a phone: no graphics card choices, just light mode, what the start-up check found, and the performance check
        const c = (() => { try { return JSON.parse(localStorage.getItem('koru-android-check') || 'null'); } catch { return null; } })();
        const perfOut = el('div.perfout');
        const showPerf = r => {
          if (!r) return;
          perfOut.replaceChildren(
            el('div.perfrows', ...r.runs.map(x => el('div.perfrow', el('span', { text: x.label }), el('b', { text: x.fps + ' fps' }), el('small.muted', { text: x.slow + '% slow frames · slowest ' + x.worst + ' ms' })))),
            el('p', { style: { margin: '10px 0 0' }, text: r.tip.text.replace(/this PC/g, 'this phone').replace(/a busy PC/g, 'a busy phone') }),
            r.tip.action ? el('button.btn.small.primary', { style: { marginTop: '8px' }, onclick: e => { K.perfApply(r.tip.action); e.currentTarget.disabled = true; e.currentTarget.textContent = 'Done'; K.toast('Changed', 'ok'); } }, r.tip.label) : null);
        };
        try { showPerf(JSON.parse(localStorage.getItem('koru-perf') || 'null')); } catch {}
        const perfBtn = el('button.btn.small.primary', { onclick: async () => {
          perfBtn.disabled = true;
          const tag = el('div.perfrun', { text: 'Checking… don\'t touch the screen for 15 seconds' });
          document.body.append(tag);
          try {
            const r = await K.perfCheck((i, n, label) => { tag.textContent = 'Checking ' + i + ' of ' + n + ': ' + label.toLowerCase() + '…'; });
            if (r) { r.at = Date.now(); try { localStorage.setItem('koru-perf', JSON.stringify(r)); } catch {} showPerf(r); }
          } catch (e) { K.toast(e.message, 'error'); }
          finally { tag.remove(); perfBtn.disabled = false; }
        } }, icon('chart'), 'Check performance');
        grid.append(panel('palette', 'App icon', '',
          toggle('App icon follows your theme', K.data.settings.iconFollows !== false, v => { K.data.settings.iconFollows = v; K.save('settings'); K.androidIcon?.refresh(); K.toast(v ? 'The icon changes when you leave Koru' : 'Koru\'s own icon comes back when you leave Koru', 'ok'); }, 'The icon on your home screen takes the colours of the closest Koru look, and changes when you leave Koru. Some phones take it off the home screen when it changes: add it back from the app list, or turn this off.')));
        grid.append(panel('sparkle', 'Graphics', 'Koru checks this phone when it starts and turns on light mode on slower phones, so reading stays smooth.',
          c ? el('div.gpustat' + (c.weak ? '.bad' : ''), el('b', { text: c.weak ? 'Light mode suits this phone' : 'This phone runs every effect smoothly' }),
            el('span', { text: `${c.cores || '?'} cores · ${c.memMb ? (c.memMb / 1024).toFixed(1) + ' GB memory' : 'memory unknown'} · ${c.noGpu ? 'drawing without the graphics chip' : 'graphics chip in use'}` })) : null,
          select('Light mode', [['auto', 'Auto: on for slower phones'], ['on', 'On'], ['off', 'Off']], K.liteSetting(), v => { K.setLite(v); K.toast(v === 'off' ? 'Light mode off: every effect is back' : v === 'on' ? 'Light mode on' : 'Light mode set to auto'); }),
          el('p.muted', { style: { fontSize: '.8em', margin: '-2px 0 6px' }, text: 'Light mode keeps your colours and features, and skips the glass blur and moving background that a slower phone would have to redraw on every frame. Ambient light stays on.' }),
          el('div', { style: { marginTop: '14px' } }, el('div.row', { style: { alignItems: 'center', gap: '10px' } }, perfBtn, el('small.muted', { text: 'Scrolls your last chapter three ways, about 15 seconds, and tells you what to change' })), perfOut)));
      }

      if (K.info?.platform === 'desktop') {
        const stat = el('div.gpustat', el('span', { text: 'Checking your graphics card…' }));
        const body = el('div');
        // Check performance: scrolls your last chapter three ways and says what (if anything) slows this PC down
        const perfOut = el('div.perfout');
        const showPerf = r => {
          if (!r) return;
          perfOut.replaceChildren(
            el('div.perfrows', ...r.runs.map(x => el('div.perfrow', el('span', { text: x.label }), el('b', { text: x.fps + ' fps' }), el('small.muted', { text: x.slow + '% slow frames · slowest ' + x.worst + ' ms' })))),
            el('p', { style: { margin: '10px 0 0' }, text: r.tip.text }),
            r.tip.action ? el('button.btn.small.primary', { style: { marginTop: '8px' }, onclick: e => { K.perfApply(r.tip.action); e.currentTarget.disabled = true; e.currentTarget.textContent = 'Done'; K.toast('Changed', 'ok'); } }, r.tip.label) : null,
            el('small.muted', { style: { display: 'block', marginTop: '6px' }, text: 'Checked ' + K.ago(r.at || Date.now()) }));
        };
        try { showPerf(JSON.parse(localStorage.getItem('koru-perf') || 'null')); } catch {}
        const perfBtn = el('button.btn.small.primary', { onclick: async () => {
          perfBtn.disabled = true;
          const tag = el('div.perfrun', { text: 'Checking… keep your hands off the mouse for 15 seconds' });
          document.body.append(tag);
          try {
            const r = await K.perfCheck((i, n, label) => { tag.textContent = 'Checking ' + i + ' of ' + n + ': ' + label.toLowerCase() + '…'; });
            if (r) { r.at = Date.now(); try { localStorage.setItem('koru-perf', JSON.stringify(r)); } catch {} K.toast(r.tip.text.split('.')[0], r.runs[0].fps >= 57 ? 'ok' : 'info'); }
          } catch (e) { K.toast(e.message, 'error'); }
          finally { tag.remove(); }
        } }, icon('chart'), 'Check performance');
        grid.append(panel('sparkle', 'Graphics', 'If reading lags on a PC, try these. Changes apply when Koru restarts.', stat, body,
          el('div', { style: { marginTop: '14px' } }, el('div.row', { style: { alignItems: 'center', gap: '10px' } }, perfBtn, el('small.muted', { text: 'Scrolls your last chapter three ways, about 15 seconds, and tells you what to change' })), perfOut)));
        K.api.get('/k/gpu').then(g => {
          const soft = K.gpuSoftware(g);
          const real = g.devices.filter(d => !/Basic Render|software/i.test(d.name + d.vendor));
          const act = real.find(d => d.active) || real[0] || g.devices[0];
          const others = real.filter(d => d !== act);
          const hz = el('span');
          stat.classList.toggle('bad', soft);
          stat.replaceChildren(...[
            el('b', { text: !g.now.accel ? 'Hardware acceleration is off' : soft ? 'Drawing without the graphics card (slow)' : 'Drawing with ' + (act ? (act.name || act.vendor) : 'the graphics card') }),
            soft ? el('span', { text: 'Your graphics card is on Chromium\'s blocklist. Try "Use the card even if it\'s blocked" below and restart. If pages flicker or go black, turn it back off. Light mode keeps things smooth either way.' }) : null,
            act?.driver ? el('span', { text: 'Driver ' + act.driver }) : null,
            others.length ? el('span', { text: 'Also in this PC: ' + others.map(d => d.name || d.vendor).join(', ') }) : null,
            el('span', { text: `Screen ${Math.round(screen.width * devicePixelRatio)}×${Math.round(screen.height * devicePixelRatio)}` }, hz)].filter(Boolean));
          // measure the screen's refresh rate (middle frame gap, once the page has settled)
          const gaps = []; let last = 0;
          const tick = t => { if (last) gaps.push(t - last); last = t; if (gaps.length < 90) requestAnimationFrame(tick); else { gaps.sort((x, y) => x - y); hz.textContent = ` at about ${Math.round(1000 / gaps[45])} Hz`; } };
          setTimeout(() => requestAnimationFrame(tick), 800);
          let saved = g.saved;
          const restart = el('button.btn.small' + (JSON.stringify(g.saved) !== JSON.stringify(g.now) ? '.primary' : ''), { onclick: () => K.api.post('/k/relaunch') }, icon('refresh'), 'Restart Koru');
          const put = patch => fetch('/k/gpu', { method: 'PUT', body: JSON.stringify(patch) }).then(r => r.json()).then(j => {
            saved = j.saved; restart.classList.toggle('primary', JSON.stringify(saved) !== JSON.stringify(g.now));
            K.toast('Saved. Restart Koru to use it.');
          });
          body.replaceChildren(
            select('Light mode', [['auto', 'Auto: on when drawing without the graphics card'], ['on', 'On'], ['off', 'Off']], K.liteSetting(), v => { K.setLite(v); K.toast(v === 'off' ? 'Light mode off: every effect is back' : v === 'on' ? 'Light mode on' : 'Light mode set to auto'); }),
            el('p.muted', { style: { fontSize: '.8em', margin: '-2px 0 6px' }, text: 'Light mode keeps your colours and features, and skips the glass blur and moving background that a PC without a working graphics card has to redraw on every frame.' }),
            select('Graphics card', [['high', 'Fastest card (NVIDIA / AMD)'], ['auto', 'Let Windows choose'], ['low', 'Power saving (built-in)']], saved.gpu, v => put({ gpu: v })),
            toggle('Hardware acceleration', saved.accel, v => put({ accel: v }), 'Draw with the graphics card. Only turn off if pages flicker or go black.'),
            select('Drawing mode', [['default', 'Default'], ['d3d11', 'DirectX 11'], ['d3d9', 'DirectX 9 (try this if NVIDIA stutters)'], ['gl', 'OpenGL'], ['vulkan', 'Vulkan']], saved.angle, v => put({ angle: v })),
            toggle('Use the card even if it\'s blocked', saved.blocklist, v => put({ blocklist: v }), 'Some drivers are on Chromium\'s blocklist, which makes everything slow'),
            el('div.row', { style: { marginTop: '8px' } }, restart));
        }).catch(() => stat.replaceChildren(el('span', { text: 'Couldn\'t check the graphics card.' })));

        // Windows taskbar: hides until you move the mouse to the bottom, and/or goes see-through.
        // A tiny helper does it, so it keeps working when Koru is closed.
        const tbBox = el('div', el('small.muted', { text: 'Checking the taskbar…' }));
        grid.append(panel('eye', 'Taskbar', 'Hide the Windows taskbar until you move the mouse to the bottom of the screen, and make it fully clear so only the icons show.', tbBox));
        K.api.get('/k/taskbar').then(st => {
          const post = async body => { try { const r = await K.api.post('/k/taskbar', body); if (r?.error) throw new Error(r.error); return r; } catch (e) { K.toast(e.message || "Couldn't change the taskbar", 'error'); return null; } };
          if (st.alpha < 255) post({ hide: !!st.hide });   // the old fade setting: turned back to full strength
          const ttbNote = el('small.muted', { style: { display: 'block', marginTop: '6px' } });
          const paintTtb = s2 => { ttbNote.textContent = s2.installed ? 'Uses TranslucentTB (already on this PC). In its tray icon you can tick "Open at boot" so it stays clear after a restart.' : 'Needs TranslucentTB, a free app from the Microsoft Store. Turning this on opens its page: install it, then turn this on again.'; };
          paintTtb(st.ttb || {});
          tbBox.replaceChildren(
            toggle('Hide the taskbar', !!st.hide, async v => { await post({ hide: v }); }, "It slides down when the mouse leaves it and back up when you move to the bottom edge (Windows' own smooth animation). Keeps working when Koru is closed"),
            toggle('Clear taskbar', !!st.ttb?.clear, async v => {
              const r = await post({ clear: v });
              if (r?.store) { K.toast('Install TranslucentTB from the Store page, then turn this on again'); draw(); }
              if (r?.ttb) paintTtb(r.ttb);
            }, 'No black bar: only your app icons and the Windows icons show'),
            ttbNote);
        }).catch(() => tbBox.replaceChildren(el('small.muted', { text: 'The taskbar options need Windows 10 or 11.' })));
      }

      // data
      const fileIn = el('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
      fileIn.onchange = async () => {
        try {
          const j = JSON.parse(await fileIn.files[0].text());
          if (!j || j.app !== 'koru') throw new Error();
          for (const k of ['library', 'liked', 'bookmarks', 'flags', 'history', 'read', 'stats']) if (j[k] && typeof j[k] === 'object') { K.data[k] = { ...K.data[k], ...j[k] }; K.save(k); }
          K.toast('Library imported', 'ok');
        } catch { K.toast('That isn\'t a Koru backup.', 'error'); }
        fileIn.value = '';
      };
      // Source check: does each source still list, open a series, list chapters and show a page?
      const rows = el('div.health');
      const last = (() => { try { return JSON.parse(localStorage.getItem('koru-health') || 'null'); } catch { return null; } })();
      const row = (p, st, msg) => el('div.hrow.' + st, el('i.dot', { style: { background: p.hue, boxShadow: '0 0 8px ' + p.hue } }), el('b', { text: p.name }),
        el('span.hst', { text: { ok: 'Working', part: 'Partly working', bad: 'Not working', wait: 'Checking…', idle: '—' }[st] }), el('small', { text: msg || '' }));
      const draw = res => rows.replaceChildren(...K.providerList.map(p => { const r = res?.[p.id]; return row(p, r?.st || 'idle', r?.msg); }));
      draw(last?.res);
      const when = el('small.muted', { text: last ? 'Last checked ' + K.ago(last.at) : 'Not checked yet' });
      const withTimeout = (pr, ms) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error('Took too long to answer')), ms))]);
      async function checkOne(p) {
        const t = performance.now();
        let list;
        try { list = await withTimeout(p.list({ sort: 'latest', page: 1 }), 45000); if (!list.items.length) throw new Error('The list came back empty'); }
        catch (e) { return { st: 'bad', msg: e.message }; }
        try {
          const s = list.items[0];
          const ch = (await withTimeout(K.getChapters(p.id, s.slug, true), 45000)).filter(c => !c.locked);
          if (!ch.length) return { st: 'part', msg: 'Lists work, but the series had no free chapters to test' };
          const pages = await withTimeout(p.pages(s.slug, ch[ch.length - 1].slug), 45000);
          if (!pages.length) throw new Error('A chapter came back with no pages');
          const u = pages[0].url, r = await withTimeout(fetch(/^https:/.test(u) ? K.viaKoru(u) : u), 45000);
          if (!r.ok || !(r.headers.get('content-type') || '').startsWith('image/')) throw new Error('Page pictures don\'t load (' + r.status + ')');
          return { st: 'ok', msg: (Math.round((performance.now() - t) / 100) / 10) + 's' };
        } catch (e) { return { st: 'part', msg: 'Lists work, but reading failed: ' + e.message }; }
      }
      const checkBtn = el('button.btn.small.primary', { onclick: async () => {
        checkBtn.disabled = true; const res = {};
        K.providerList.forEach(p => res[p.id] = { st: 'wait' }); draw(res);
        const queue = [...K.providerList];
        await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) { const p = queue.shift(); res[p.id] = await checkOne(p); draw(res); } }));
        localStorage.setItem('koru-health', JSON.stringify({ at: Date.now(), res }));
        const bad = Object.values(res).filter(r => r.st !== 'ok').length;
        when.textContent = 'Checked just now · ' + (bad ? bad + ' need attention' : 'all working');
        checkBtn.disabled = false;
      } }, icon('refresh'), 'Check all sources');
      if (K.customSources) grid.append(K.customSources.panel(panel));
      grid.append(panel('sparkle', 'Sources', 'Tests every source: its list, a series, its chapters and a page picture. Takes under a minute.',
        el('div.row', { style: { marginBottom: '10px', alignItems: 'center' } }, checkBtn, when), rows));

      if (K.account && K.together) grid.append(K.account.panel(panel));
      grid.append(panel('incognito', 'Privacy', '',
        K.native() ? toggle('Count me', K.data.settings.countMe !== false, v => { K.data.settings.countMe = v; K.save('settings'); }, 'Tells Koru that one more person used it today, this week and this month (Windows or Android), and once a day how many minutes were read, chapters finished, which pages were opened and how many errors happened. Only numbers, added to everyone\'s totals. Nothing about you, your account or what you read.') : null,
        toggle('Incognito', K.incognito(), v => { K.data.settings.incognito = v; K.save('settings'); K.paintInc?.(); }, 'Reading history, progress and read marks aren\'t saved. Also in the sidebar.')));
      if (K.native() && K.sync) {
        const sbox = el('div');
        const droid = K.info?.platform === 'android';
        grid.append(panel('refresh', droid ? 'Sync with your PC' : 'Sync between PCs', droid ? 'Keep favourites, likes, bookmarks, history, read marks, ratings, notes, shelves, stats, streaks and badges the same here and in Koru on your PC, through your own private GitHub repo.' : 'Keep favourites, likes, bookmarks, history, read marks, ratings, notes and shelves the same on your PCs. Use a folder both PCs can see (OneDrive, Google Drive, Dropbox, a USB stick), or your own private GitHub repo, which also syncs your stats, streaks and badges.', sbox));
        const ghForm = (i) => {
          const repo = el('input', { type: 'text', placeholder: 'yourname/koru-sync', value: i?.repo || '', spellcheck: false, autocomplete: 'off' });
          const key = el('input', { type: 'password', placeholder: i?.hasKey ? 'Saved (leave empty to keep it)' : 'github_pat_…', spellcheck: false, autocomplete: 'off' });
          const go = el('button.btn.small.primary', { onclick: async () => {
            go.disabled = true; go.textContent = 'Connecting…';
            try { await K.sync.github(repo.value, key.value); K.toast('GitHub sync is on', 'ok'); paintSync(); }
            catch (e) { K.toast(e.message, 'error'); go.disabled = false; go.textContent = 'Connect'; }
          } }, 'Connect');
          return el('div.keybox',
            el('b', { text: 'Sync with GitHub' }),
            el('ol.muted', { style: { margin: '6px 0 8px 18px', padding: 0, fontSize: '.9em', lineHeight: 1.6 } },
              el('li', 'Make a ', el('b', { text: 'private' }), ' repo, for example koru-sync (it can be empty).'),
              el('li', 'Make a fine-grained key with access to only that repo, and Repository permissions → Contents: Read and write.'),
              el('li', { text: droid ? 'Paste both here, and use the same repo in Koru on your PC (a key each, or the same key).' : 'Paste both here, then do the same on your other PC with the same repo (a key each, or the same key).' })),
            el('div.row', { style: { gap: '8px', marginBottom: '8px' } },
              el('button.btn.small', { onclick: () => K.api.post('/k/open-external', { url: 'https://github.com/new' }).catch(() => {}) }, icon('plus'), 'Make a repo on GitHub'),
              el('button.btn.small', { onclick: () => K.api.post('/k/open-external', { url: 'https://github.com/settings/personal-access-tokens/new' }).catch(() => {}) }, icon('external'), 'Make a key on GitHub')),
            el('div.ctl', el('div.lab', { text: 'Repo' }), repo),
            el('div.ctl', el('div.lab', { text: 'Key' }), key),
            el('div.row', { style: { marginTop: '8px' } }, go),
            el('p.muted', { style: { fontSize: '.85em', margin: '8px 0 0' }, text: droid ? 'The key is kept encrypted on this phone and only sent to GitHub. Koru writes one small file per device into koru-sync/ in that repo.' : 'The key is kept encrypted by Windows on this PC and only sent to GitHub. Koru writes one small file per PC into koru-sync/ in that repo.' }));
        };
        const paintSync = async () => {
          const i = await K.sync.info(true);
          if (!i?.mode) {
            sbox.replaceChildren(
              droid ? null : el('div.row', el('button.btn.small.primary', { onclick: async () => { try { const r = await K.sync.pick(); if (r.dir) K.toast('Sync is on', 'ok'); } catch (e) { K.toast(e.message, 'error'); } paintSync(); } }, icon('folder'), 'Pick sync folder')),
              el('div', { style: { marginTop: droid ? 0 : '12px' } }, ghForm(i)));
            return;
          }
          const last = K.sync.last(), gh = i.mode === 'github';
          sbox.replaceChildren(
            el('div.vsync', el('b', { text: gh ? 'Syncing with GitHub: ' + i.repo : i.reachable ? 'Syncing with ' + i.dir : 'Sync folder not reachable: ' + i.dir }),
              el('span.muted', { text: (last ? 'Last synced ' + K.ago(last) : 'Not synced yet') + ' · ' + (i.others.length ? (droid ? 'Other devices: ' : 'Other PCs: ') + i.others.map(o => o.name).join(', ') : gh ? (droid ? 'No other device has synced to this repo yet' : 'No other PC has synced to this repo yet') : 'No other PC has synced to this folder yet') + (gh ? ' · stats, streaks and badges included' : '') })),
            el('div.row', { style: { marginTop: '8px' } },
              el('button.btn.small.primary', { onclick: async () => { try { const r = await K.sync.now(true); K.toast(r.changed?.length ? 'Synced: ' + r.changed.join(', ') + ' updated' : 'Synced, nothing new', 'ok'); } catch (e) { K.toast(e.message, 'error'); } paintSync(); } }, icon('refresh'), 'Sync now'),
              gh ? null : el('button.btn.small', { onclick: async () => { await K.sync.pick(); paintSync(); } }, icon('folder'), 'Change folder'),
              el('button.btn.small', { onclick: async () => { await K.sync.off(); K.toast('Sync is off'); paintSync(); } }, icon('x'), 'Turn off')),
            ...(K.syncPrefs?.toggles() || []),
            gh ? null : el('details', { style: { marginTop: '10px' } }, el('summary.muted', { text: 'Use GitHub instead (also syncs stats, streaks and badges)' }), ghForm(null)));
        };
        paintSync();
      }

      grid.append(panel('folder', 'Library and data', 'Back up your library, likes, bookmarks, reading history and read marks.',
        K.info?.platform === 'android' ? null : toggle('New chapter notifications', K.data.settings.notifyNew !== false, v => { K.data.settings.notifyNew = v; K.save('settings'); }, 'A Windows notification when favourites get new chapters while Koru is in the background'),
        el('div.row',
          el('button.btn.small', { onclick: () => {
            const blob = new Blob([JSON.stringify({ app: 'koru', at: new Date().toISOString(), library: K.data.library, liked: K.data.liked, bookmarks: K.data.bookmarks, flags: K.data.flags, history: K.data.history, read: K.data.read, stats: K.data.stats }, null, 1)], { type: 'application/json' });
            const a = el('a', { href: URL.createObjectURL(blob), download: `koru-backup-${new Date().toISOString().slice(0, 10)}.json` });
            document.body.append(a); a.click(); a.remove();
          } }, icon('download'), 'Export backup'),
          el('button.btn.small', { onclick: () => fileIn.click() }, icon('upload'), 'Import backup'), fileIn,
          el('button.btn.small', { onclick: () => { if (!confirm('Clear your reading history? Your library and downloads stay.')) return; K.data.history = {}; K.data.read = {}; K.syncBulk?.('history', 'read'); K.save('history'); K.save('read'); K.toast('History cleared'); } }, icon('trash'), 'Clear history'))));
      // Import from another app (import.js), Desktop (desktop.js)
      for (const f of K.settingsExtras || []) { try { const p = f(); if (p) grid.append(p); } catch {} }

      const upd = el('div.updbox');
      const paintUpd = async (force) => {
        if (!K.native()) { upd.replaceChildren(); return; }
        upd.replaceChildren(el('span.muted', { text: 'Checking for updates…' }));
        try {
          const u = await K.api.get('/k/app-update/check' + (force ? '?force=1' : ''));
          if (u.needKey) {
            // private repo: a read-only key lets Koru see new versions
            const keyIn = el('input.txt', { type: 'password', placeholder: 'Paste the key (starts with github_pat_)', autocomplete: 'off' });
            const saveKey = async () => {
              try { await K.api.post('/k/app-update/key', { key: keyIn.value.trim() }); keyIn.value = ''; K.toast('Key saved', 'ok'); paintUpd(true); }
              catch (e) { K.toast(e.message, 'error'); }
            };
            upd.replaceChildren(el('div.keybox',
              el('b', { text: u.error }),
              el('ol.muted', el('li', { text: 'On GitHub, make a fine-grained token: Repository access → Only select repositories → koru; Permissions → Contents → Read-only.' }),
                el('li', { text: 'Copy it and paste it here. Koru keeps it encrypted on this PC and only sends it to GitHub.' })),
              el('div.row', el('button.btn.small', { onclick: () => K.api.post('/k/open-external', { url: 'https://github.com/settings/personal-access-tokens/new' }) }, icon('upload'), 'Make a key on GitHub')),
              el('div.lookbar', keyIn, el('button.btn.small.primary', { onclick: saveKey }, 'Save key')),
              u.hasKey ? el('button.btn.small', { onclick: async () => { await K.api.post('/k/app-update/key', { key: '' }); paintUpd(true); } }, icon('trash'), 'Remove key') : null));
            return;
          }
          if (!u.newer) { upd.replaceChildren(el('span.muted', { text: 'You have the newest Koru (' + u.current + ').' }), el('button.btn.small', { onclick: () => paintUpd(true) }, icon('refresh'), 'Check again')); return; }
          const go = el('button.btn.small.primary', { onclick: () => K.installUpdate(go) }, icon('download'), 'Update now');
          upd.replaceChildren(el('div', el('b', { text: u.name + ' is out' }), el('div.muted', { style: { fontSize: '.82em' }, text: 'About ' + Math.round(u.size / 1048576) + ' MB. ' + (K.info?.platform === 'android' ? 'Android asks you to confirm the install; your library and settings stay.' : 'Koru restarts by itself; your library and settings stay.') })),
            u.canInstall ? go : el('span.muted', { text: 'Install it from the Releases page.' }));
        } catch (e) { upd.replaceChildren(el('span.muted', { text: e.message }), el('button.btn.small', { onclick: () => paintUpd(true) }, icon('refresh'), 'Try again')); }
      };
      paintUpd();
      grid.append(panel('sparkle', 'About', '',
        el('div.row', { style: { gap: '14px' } }, el('div.side-logo', { style: { margin: 0 } }, K.fox()),
          el('div', el('b', { text: 'Koru ' + (K.info?.version || '') }), el('div.muted', { text: 'A personal manga and manhwa reader: ' + K.providerList.length + ' sources, downloads, sync between your PCs.' }))),
        upd,
        K.native() ? toggle('Download updates by itself', K.data.settings.autoUpdate !== false, v => { K.data.settings.autoUpdate = v; K.save('settings'); if (v) K.autoUpdate?.(); },
          K.info?.platform === 'android' ? 'Koru checks for new versions and asks to install them.' : 'New versions download quietly in the background, then Koru asks you to restart. Later installs it when you close Koru.') : null,
        K.onboarding ? el('div.row', el('button.btn.small', { type: 'button', onclick: () => K.onboarding.show() }, icon('sparkle'), 'Show the welcome guide')) : null,
        el('p.muted', { style: { fontSize: '.85em', marginTop: '12px' }, text: 'Koru reads each site\'s public pages. Paid or locked chapters stay locked. Please support the scan groups on their sites.' }),
        el('p', { style: { fontSize: '.85em', marginTop: '10px', fontWeight: 600, opacity: .8 }, text: 'Made by B0nX' })));
      return K.setUI.organize([...grid.children].flatMap(p => (p.querySelector('h3')?.textContent || '').trim() === 'Reader' ? splitReader(p) : [p]), SECTIONS, 'koru-set-section');
    }
  };
})();
