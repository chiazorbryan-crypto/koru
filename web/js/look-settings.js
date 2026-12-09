// Settings controls and the whole Appearance part of Settings (looks, colours, gradients, wallpaper, glass, glow, motion,
// shape, text, sidebar). Shared: Koru Reader uses it in settings.js, and Koru Studio loads this same file.
'use strict';
(function () {
  const { el, icon } = K;
  const T = () => K.theme;
  let setQuery = '';

  function slider(label, value, min, max, step, unit, onInput, sub) {
    const v = el('span.val');
    const r = el('input', { type: 'range', min, max, step, value });
    const fmt = x => (unit === '×' ? Number(x).toFixed(2) : Number(x)) + unit;
    const paint = () => { r.style.setProperty('--p', ((r.value - min) / (max - min)) * 100 + '%'); v.textContent = fmt(r.value); };
    paint();
    r.oninput = () => { paint(); onInput(Number(r.value)); };
    return el('div.ctl', el('div.lab', label, sub ? el('small', { text: sub }) : null), r, v);
  }
  function toggle(label, on, onChange, sub) {
    const t = el('button.toggle' + (on ? '.on' : ''), { role: 'switch', 'aria-checked': String(!!on) });
    t.onclick = () => { const v = !t.classList.contains('on'); t.classList.toggle('on', v); t.setAttribute('aria-checked', String(v)); onChange(v); };
    return el('div.ctl', el('div.lab', label, sub ? el('small', { text: sub }) : null), t);
  }
  function select(label, options, value, onChange) {
    const s = el('select.sel-in', options.map(([v, l]) => el('option', { value: v, text: l, selected: v === value })));
    s.onchange = () => onChange(s.value);
    return el('div.ctl', el('div.lab', { text: label }), s);
  }
  function colorRow(key, label, sub) {
    const [hex, a] = T().current().colors[key];
    const fill = el('i', { style: { background: T().rgba([hex, a]) } });
    const pick = el('input', { type: 'color', value: hex });
    const val = el('span.val', { text: a + '%' });
    const alpha = el('input.alpha', { type: 'range', min: 0, max: 100, step: 1, value: a, title: 'Transparency' });
    const paint = () => { alpha.style.setProperty('--p', alpha.value + '%'); val.textContent = alpha.value + '%'; fill.style.background = T().rgba([pick.value, Number(alpha.value)]); };
    paint();
    const commit = () => { paint(); T().set({ colors: { [key]: [pick.value, Number(alpha.value)] } }); };
    pick.oninput = commit; alpha.oninput = commit;
    return el('div.ctl', el('div.lab', label, sub ? el('small', { text: sub }) : null), el('label.swatch', { title: 'Pick a colour' }, fill, pick), alpha, val);
  }
  const panel = (ic, title, sub, ...kids) => el('section.panel.glass', el('h3', icon(ic), title), sub ? el('p', { text: sub }) : null, ...kids);

  function organize(panels, SECTIONS, KEY) {
    let curSection = (() => { try { return localStorage.getItem(KEY) || SECTIONS[0].id; } catch { return SECTIONS[0].id; } })();
    const titleOf = p => (p.querySelector('h3')?.textContent || '').trim();
    const groups = new Map(SECTIONS.map(s => [s.id, []]));
    for (const p of panels) {
      const t = titleOf(p), sec = SECTIONS.find(s => s.has.includes(t)) || SECTIONS.find(s => s.rest) || SECTIONS[0];
      groups.get(sec.id).push(p);
    }
    for (const s of SECTIONS) groups.get(s.id).sort((a, b) => { const i = x => { const n = s.has.indexOf(titleOf(x)); return n < 0 ? 99 : n; }; return i(a) - i(b); });
    const live = SECTIONS.filter(s => groups.get(s.id).length);
    if (!live.some(s => s.id === curSection)) curSection = live[0]?.id || 'look';
    const main = el('div.set-main');
    const nav = el('nav.set-nav');
    const search = el('input.txt.set-search', { type: 'search', placeholder: 'Search settings', value: setQuery, spellcheck: false });
    const show = () => {
      const q = search.value.trim().toLowerCase(); setQuery = search.value;
      nav.querySelectorAll('.set-nav-btn').forEach(b => b.classList.toggle('on', !q && b.dataset.id === curSection));
      if (q) {
        const found = [];
        for (const s of live) {
          const hits = groups.get(s.id).filter(p => p.textContent.toLowerCase().includes(q));
          if (hits.length) found.push(el('div.set-sec', el('h2.set-h', icon(s.ic), s.name), el('div.set-cols', ...hits)));
        }
        main.replaceChildren(...(found.length ? found : [el('div.set-empty', { text: 'No setting matches "' + search.value.trim() + '"' })]));
        return;
      }
      const s = live.find(x => x.id === curSection);
      main.replaceChildren(el('div.set-sec', el('h2.set-h', icon(s.ic), s.name), el('p.set-sub', { text: s.sub }), el('div.set-cols' + (groups.get(s.id).length === 1 ? '.one' : ''), ...groups.get(s.id))));
    };
    nav.append(search, ...live.map(s => el('button.set-nav-btn', { dataset: { id: s.id }, onclick: () => {
      curSection = s.id; search.value = ''; try { localStorage.setItem(KEY, s.id); } catch {}
      show(); main.closest('.view')?.scrollTo({ top: 0, behavior: 'smooth' });
    } }, icon(s.ic), el('span', { text: s.name }), el('small', { text: String(groups.get(s.id).length) }))));
    search.addEventListener('input', show);
    show();
    return el('div.set-layout', nav, main);
  }

  K.setUI = { slider, toggle, select, colorRow, panel, organize };
  // the Appearance panels; draw() is called when they need to be built again
  K.lookPanels = function (draw) {
      const t = T().current();
      const set = patch => T().set(patch);
      const grid = [];
      grid.append = grid.push;

      // presets (hovering one shows it in the preview first)
      const lp = K.lookPreview?.box();
      const hov = (node, look) => lp ? lp.hoverable(node, look) : node;
      const presetBox = el('div.presets', T().PRESETS.map(p => {
        const c = p.theme.colors;
        const same = JSON.stringify(c) === JSON.stringify(t.colors);
        return hov(el('button.preset' + (same ? '.on' : ''), { onclick: () => { T().usePreset(p); draw(); setTimeout(K.movePill, 400); } },
          el('div.pv', { style: { background: `linear-gradient(135deg, ${c.bg[0]}, ${c.bg2[0]})` } },
            el('i', { style: { background: c.glow1[0], left: '-10px', top: '-14px' } }), el('i', { style: { background: c.glow2[0], right: '-12px', bottom: '-20px' } }),
            el('i', { style: { background: c.glow3[0], left: '40%', top: '20%', width: '36px', height: '36px' } }), el('b')),
          el('span', { text: p.name })), { name: p.name, theme: { colors: p.theme.colors, accentGlow: p.theme.accentGlow, coverGlow: p.theme.coverGlow, textGlow: p.theme.textGlow } });
      }));
      grid.append(panel('palette', 'Style', 'Liquid glass, or a plain, fast, normal app look. Your colours carry over.',
        el('div.ctl', el('div.lab', { text: 'App style' }),
          K.segmented([['glass', 'Liquid glass', 'sparkle'], ['plain', 'Normal', 'list']], t.glassUi === false ? 'plain' : 'glass', v => { set({ glassUi: v === 'glass' }); setTimeout(K.movePill, 300); }))));
      const lookName = el('input.txt', { type: 'text', placeholder: 'Name this look', maxLength: 40 });
      const saveMine = () => {
        const n = lookName.value.trim() || 'My look ' + (T().myLooks().length + 1);
        T().saveLook(n); K.toast('Saved "' + n + '"', 'ok'); draw();
      };
      lookName.addEventListener('keydown', e => { if (e.key === 'Enter') saveMine(); });
      const mine = T().myLooks();
      const mineBox = el('div.presets', mine.map(l => {
        const c = l.theme.colors || {};
        const g = k => (c[k] || T().BASE.colors[k])[0];
        return hov(el('div.preset.mine', { role: 'button', tabIndex: 0, onclick: () => { T().useLook(l); draw(); setTimeout(K.movePill, 400); } },
          el('div.pv', { style: { background: `linear-gradient(135deg, ${g('bg')}, ${g('bg2')})` } },
            el('i', { style: { background: g('glow1'), left: '-10px', top: '-14px' } }), el('i', { style: { background: g('glow2'), right: '-12px', bottom: '-20px' } }),
            el('i', { style: { background: g('accent'), left: '40%', top: '20%', width: '36px', height: '36px' } }), el('b')),
          el('span', { text: l.name }),
          el('button.del', { title: 'Delete this look', onclick: e => { e.stopPropagation(); T().deleteLook(l.name); draw(); } }, icon('x'))), l);
      }));
      grid.append(panel('sparkle', 'Looks', 'Picking a look only changes colours and glows. Your layout and other settings stay. Hover a look to preview it; the preview also follows your colour changes as you make them.', lp?.el || null, presetBox,
        el('div.lookbar', lookName, el('button.btn.small.primary', { onclick: saveMine }, icon('plus'), 'Save my look')),
        mine.length ? el('div.sub-h', { text: 'My looks' }) : null, mine.length ? mineBox : null,
        el('div.row', { style: { marginTop: '14px' } },
          el('button.btn.small', { onclick: () => { T().reset(); draw(); } }, icon('refresh'), 'Reset to Liquid glass'),
          el('button.btn.small', { onclick: async () => { try { await navigator.clipboard.writeText(JSON.stringify(T().current())); K.toast('Theme copied', 'ok'); } catch { K.toast('Couldn\'t copy', 'error'); } } }, icon('copy'), 'Copy theme'),
          el('button.btn.small', { onclick: async () => {
            try {
              const txt = await navigator.clipboard.readText();
              const j = JSON.parse(txt);
              if (!j || typeof j !== 'object' || !j.colors) throw new Error();
              T().set(j); draw(); K.toast('Theme pasted', 'ok');
            } catch { K.toast('Copy a Koru theme first, then paste.', 'error'); }
          } }, icon('upload'), 'Paste theme'))));

      // colours
      if (K.androidUI?.navPanel) grid.append(K.androidUI.navPanel(panel));
      grid.append(panel('palette', 'Colours', 'Each colour has its own transparency slider.',
        ...T().COLORS.map(([k, label, sub]) => colorRow(k, label, sub))));

      const S = g => T().SLIDERS.filter(s => s[6] === g).map(([k, label, min, max, step, unit]) => slider(label, t[k], min, max, step, unit, v => set({ [k]: v })));
      const G = g => T().TOGGLES.filter(x => x[3] === g).map(([k, label, sub]) => toggle(label, t[k], v => set({ [k]: v }), sub));

      grid.append(panel('palette', 'Gradients', 'How the background, buttons, glass and sidebar fade between colours.',
        select('Background style', T().BG_TYPES, t.bgType, v => set({ bgType: v })),
        select('Accent style', T().ACCENT_TYPES, t.accentType, v => set({ accentType: v })),
        ...S('grad'), ...G('grad')));
      const wallIn = el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
      wallIn.onchange = async () => {
        const file = wallIn.files[0]; wallIn.value = '';
        if (!file) return;
        try { if (await T().setWallpaper(file)) { K.toast('Wallpaper set', 'ok'); draw(); } else K.toast('That picture is too big to keep. Try a smaller one.', 'error'); }
        catch { K.toast('Couldn\'t open that picture.', 'error'); }
      };
      grid.append(panel('palette', 'Wallpaper', t.glassUi === false ? 'Wallpapers show in the Liquid glass style.' : 'Your own picture behind the glass. It stays on this ' + (K.info?.platform === 'android' ? 'phone.' : 'PC.'),
        el('div.row', { style: { marginBottom: '6px' } },
          el('button.btn.small.primary', { onclick: () => wallIn.click() }, icon('upload'), T().hasWallpaper() ? 'Change picture' : 'Choose a picture'),
          T().hasWallpaper() ? el('button.btn.small', { onclick: async () => { await T().setWallpaper(null); K.toast('Wallpaper removed'); draw(); } }, icon('trash'), 'Remove') : null, wallIn),
        ...S('wall')));
      grid.append(panel('sparkle', 'Glass', 'How frosted, bright and outlined the glass is.', ...S('glass'), ...G('glass')));
      grid.append(panel('sparkle', 'Glow', 'The light orbs behind the glass, and glows on buttons, covers and titles.', ...S('glow'), ...G('glow')));
      grid.append(panel('refresh', 'Motion', 'Animations across the app.', ...G('motion').slice(0, 1),
        select('Feel', T().FEELS, t.feel, v => set({ feel: v })),
        select('Page change', T().TRANSITIONS, t.transition, v => set({ transition: v })), ...S('motion'), ...G('motion').slice(1),
        toggle('Lively fox and celebrations', K.data.settings.lively !== false, v => { K.data.settings.lively = v; K.save('settings'); K.lively?.applyOn?.(); }, 'The fox naps when Koru sits idle, perks up at new chapters and cheers when you finish one. Badges pop with confetti')));
      grid.append(panel('book', 'Shape and text', '',
        ...S('shape'),
        select('Font', T().FONTS, t.font, v => set({ font: v })),
        select('Title font', T().FONTS, t.titleFont, v => set({ titleFont: v }))));

      // sidebar
      const pos = el('div.sidepos', [['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom']].map(([v, l]) => {
        const bar = { left: { left: '3px', top: '3px', bottom: '3px', width: '9px' }, right: { right: '3px', top: '3px', bottom: '3px', width: '9px' },
          top: { left: '3px', right: '3px', top: '3px', height: '8px' }, bottom: { left: '3px', right: '3px', bottom: '3px', height: '8px' } }[v];
        return el('button' + (t.side === v ? '.on' : ''), { onclick: () => { set({ side: v }); draw(); setTimeout(K.movePill, 450); } }, el('span.mini', el('i', { style: bar })), l);
      }));
      grid.append(panel('list', 'Sidebar', 'Where it sits and how it looks. Use the arrow at its end to minimize it.',
        pos,
        el('div.ctl', { style: { marginTop: '8px' } }, el('div.lab', { text: 'Style' }),
          K.segmented([['island', 'Floating island'], ['attached', 'Attached to edge']], t.sideStyle, v => { set({ sideStyle: v }); setTimeout(K.movePill, 400); })),
        toggle('Start minimized', t.sideMin, v => { set({ sideMin: v }); setTimeout(K.movePill, 400); }),
        ...S('side').map(n => { n.querySelector('input').addEventListener('input', K.debounce(K.movePill, 60)); return n; }),
        ...G('side').map(n => { n.querySelector('button').addEventListener('click', () => setTimeout(K.movePill, 60)); return n; })));

      return grid.filter(Boolean);
  };
})();
