// Koru app shell: sidebar, routing, page transitions and the little interactive touches.
'use strict';
(function () {
  const { el, icon, $, $$ } = K;
  const NAV = [
    ['library', 'Library', 'library'],
    ['explore', 'Explore', 'explore'],
    ['search', 'Search', 'search'],
    ['downloads', 'Downloads', 'download'],
    ['stats', 'Stats', 'chart'],
    ['chat', 'Chat', 'chat'],
    ['music', 'Music', 'music'],
    ['wallet', 'Wallet', 'coin'],
    ['settings', 'Settings', 'settings']
  ];

  // ---------- sidebar ----------
  function buildSidebar() {
    $('.side-logo').append(K.fox());
    $('#tb-fox').append(K.fox());
    const nav = $('.nav');
    for (const [id, label, ic] of NAV) {
      nav.append(el('a.nav-btn', { href: '#/' + id, dataset: { nav: id }, title: label, hidden: id === 'music' && !K.music?.navShown() }, icon(ic), el('span', { text: label })));
    }
    const inc = el('button.side-inc', { title: 'Incognito: nothing you read is saved', 'aria-label': 'Incognito' }, icon('incognito'));
    const paintInc = () => { inc.classList.toggle('on', K.incognito()); document.documentElement.classList.toggle('incognito', K.incognito()); };
    inc.onclick = () => { K.data.settings.incognito = !K.incognito(); K.save('settings'); paintInc(); K.toast(K.incognito() ? 'Incognito on: history and progress won\'t be saved' : 'Incognito off', K.incognito() ? 'info' : 'ok'); document.dispatchEvent(new CustomEvent('koru-incognito')); };
    K.paintInc = paintInc;
    $('.side-min-btn').before(inc);
    paintInc();
    const minBtn = $('.side-min-btn');
    minBtn.append(icon('collapse'));
    minBtn.onclick = () => {
      const min = !K.theme.current().sideMin;
      K.theme.set({ sideMin: min });
      minBtn.title = min ? 'Expand sidebar' : 'Minimize sidebar';
      setTimeout(movePill, 380);
    };
    window.addEventListener('resize', K.debounce(movePill, 80));
  }
  function movePill() {
    const pill = $('.nav-pill'), on = $('.nav-btn.on');
    if (!pill) return;
    if (!on || !on.offsetWidth || K.theme.current().sideMin) { pill.style.opacity = 0; return; }
    pill.style.opacity = 1;
    pill.style.width = on.offsetWidth + 'px';
    pill.style.height = on.offsetHeight + 'px';
    pill.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  }
  K.movePill = movePill;
  K.setNavBadge = (id, show) => {
    const b = $(`.nav-btn[data-nav=${id}]`);
    if (!b) return;
    let d = b.querySelector('.dotb');
    if (show && !d) b.append(el('i.dotb'));
    if (!show && d) d.remove();
  };

  // ---------- routing ----------
  // #/library  #/explore  #/search?q=  #/series/<provider>/<slug>  #/read/<provider>/<slug>/<chapter>  #/downloads  #/settings
  let current = null, token = 0;
  const KEEP = ['explore', 'search'], kept = {};
  function parse() {
    const h = location.hash.replace(/^#\/?/, '') || 'library';
    const [path, qs] = h.split('?');
    const parts = path.split('/').map(decodeURIComponent);
    return { name: parts[0], parts: parts.slice(1), query: new URLSearchParams(qs || '') };
  }
  K.go = (hash, replace) => { if (replace) location.replace('#' + hash); else location.hash = hash; };
  K.back = () => { if (history.length > 1) history.back(); else K.go('/library'); };
  // Mouse back button and Alt+Left go back too (not while reading; the reader has its own keys)
  document.addEventListener('mouseup', e => { if (e.button === 3 && !document.querySelector('.reader')) { e.preventDefault(); K.back(); } });
  document.addEventListener('keydown', e => { if (e.altKey && e.key === 'ArrowLeft' && !document.querySelector('.reader')) { e.preventDefault(); K.back(); } });

  async function route() {
    const r = parse();
    if (r.name === 'read') { K.openReader(r.parts[0], r.parts[1], r.parts[2]); return; }
    K.closeReader?.(true);
    const render = K.views[r.name] || K.views.library;
    const navId = r.name === 'series' || r.name === 'creator' ? (sessionStorage.getItem('koru-from') || 'library') : r.name === 'local' ? 'downloads' : r.name === 'wrapped' ? 'stats' : r.name === 'store' ? 'wallet' : r.name;
    if (r.name !== 'series' && r.name !== 'creator') sessionStorage.setItem('koru-from', r.name === 'local' ? 'downloads' : K.views[r.name] ? r.name : 'library');
    $$('.nav-btn').forEach(b => b.classList.toggle('on', b.dataset.nav === navId));
    movePill();

    const my = ++token;
    const main = $('#main');
    const old = current;
    if (old) {
      if (old._keep) {
        old._scroll = old.scrollTop;
        kept[old._keep] = old;
        old.classList.add('leave');
        setTimeout(() => { if (current !== old) { old.remove(); old.classList.remove('leave'); } }, 220);
      } else { old.classList.add('leave'); setTimeout(() => old.remove(), 220); }
    }
    const q = r.query.get('q') || '';
    const back = kept[r.name];
    if (back && (r.name !== 'search' || back._q === q)) {
      delete kept[r.name];
      back.classList.remove('leave');
      back.classList.add('enter');
      back.addEventListener('animationend', () => back.classList.remove('enter'), { once: true });
      main.append(back);
      back.style.scrollBehavior = 'auto';
      back.scrollTop = back._scroll || 0;
      back.style.scrollBehavior = '';
      current = back;
      return;
    }
    const view = el('section.view.enter', { tabIndex: -1 });
    const inner = el('div.inner');
    view.append(inner);
    view.addEventListener('animationend', () => view.classList.remove('enter'), { once: true });
    if (KEEP.includes(r.name)) { view._keep = r.name; view._q = q; }
    main.append(view);
    current = view;
    try { await render(inner, r, () => view.isConnected && current === view); }
    catch (e) { if (my === token) { inner.replaceChildren(errorBox(e)); } }
  }
  function errorBox(e) {
    return el('div.empty', K.fox(), el('h3', { text: 'That didn\'t load' }), el('p', { text: e?.message || 'Check your connection and try again.' }),
      el('button.btn', { onclick: () => route() }, icon('refresh'), 'Try again'));
  }
  K.errorBox = errorBox;

  // ---------- touches: ripples, pointer light, cover tilt ----------
  document.addEventListener('pointerdown', e => {
    const b = e.target.closest('.btn, .chip');
    if (!b || document.documentElement.classList.contains('no-anim')) return;
    const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height);
    const s = el('span.ripple', { style: { width: d + 'px', height: d + 'px', left: e.clientX - r.left - d / 2 + 'px', top: e.clientY - r.top - d / 2 + 'px' } });
    b.append(s);
    setTimeout(() => s.remove(), 700);
  });
  let lit = null, pmFrame = 0, pmEvent = null;
  document.addEventListener('pointermove', e => {
    pmEvent = e;
    if (pmFrame) return;
    pmFrame = requestAnimationFrame(() => { pmFrame = 0; onPointer(pmEvent); });
  }, { passive: true });
  function onPointer(e) {
    const root = document.documentElement;
    if (root.classList.contains('reading')) return;
    if (root.classList.contains('spot')) {
      const g = e.target.closest?.('.glass');
      if (lit && lit !== g) lit.classList.remove('lit');
      if (g) { const r = g.getBoundingClientRect(); g.style.setProperty('--mx', e.clientX - r.left + 'px'); g.style.setProperty('--my', e.clientY - r.top + 'px'); g.classList.add('lit'); }
      lit = g;
    }
    if (root.classList.contains('tilt')) {
      const c = e.target.closest?.('.card .cv');
      if (c) {
        const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        c.style.setProperty('--ry', ((x - 0.5) * 14).toFixed(1) + 'deg');
        c.style.setProperty('--rx', ((0.5 - y) * 14).toFixed(1) + 'deg');
        c.style.setProperty('--gx', (x * 100).toFixed(0) + '%');
        c.style.setProperty('--gy', (y * 100).toFixed(0) + '%');
      }
    }
  }
  document.addEventListener('pointerout', e => {
    const c = e.target.closest?.('.card .cv');
    if (c && !c.contains(e.relatedTarget)) { c.style.setProperty('--rx', '0deg'); c.style.setProperty('--ry', '0deg'); }
  });

  // ---------- start ----------
  // The glass re-blurs whatever moves behind it, so the orbs pause while you scroll, while a page changes,
  // and while Koru isn't the active window. They carry on from the same spot afterwards.
  const bgfx = document.querySelector('.bgfx');
  let stillT = 0, away = !document.hasFocus();
  const still = ms => { bgfx?.classList.add('still'); clearTimeout(stillT); stillT = setTimeout(() => { if (!away) bgfx?.classList.remove('still'); }, ms); };
  document.addEventListener('scroll', () => { if (!document.documentElement.classList.contains('reading')) still(260); }, { capture: true, passive: true });
  window.addEventListener('hashchange', () => still(700));
  window.addEventListener('blur', () => { away = true; bgfx?.classList.add('still'); });
  window.addEventListener('focus', () => { away = false; still(150); });
  if (away) bgfx?.classList.add('still');

  // ---------- app updates ----------
  // Settings → About → Download updates by itself (on unless you turn it off): on a PC the new version downloads
  // quietly, then Koru asks to restart; "Later" installs it when you close Koru. On a phone it asks to install.
  const autoUpd = () => K.data.settings.autoUpdate !== false;
  function readyCard(u, droid) {
    document.querySelector('.upd-ready')?.remove();
    const card = el('div.upd-ready.glass', { role: 'status' },
      el('div.upd-ready-t', el('b', { text: (u.name || 'Koru ' + u.version) + (droid ? ' is out' : ' is ready') }),
        el('small.muted', { text: droid ? 'Download and install it now?' : 'Restart Koru to finish updating.' })),
      el('div.row',
        el('button.btn.small', { type: 'button', onclick: async () => { card.remove(); if (!droid) { try { await K.api.post('/k/app-update/on-quit'); K.toast('It installs when you close Koru.', 'ok'); } catch {} } } }, 'Later'),
        el('button.btn.small.primary', { type: 'button', onclick: () => { card.remove(); K.installUpdate(); } }, icon(droid ? 'download' : 'refresh'), droid ? 'Update' : 'Restart now')));
    document.body.append(card);
    requestAnimationFrame(() => card.classList.add('on'));
  }
  K.updReadyCard = readyCard;
  K.autoUpdate = async function () {
    if (!K.native() || !autoUpd()) return;
    try {
      const u = await K.api.get('/k/app-update/check');
      if (!u.newer) return;
      const droid = K.info?.platform === 'android';
      if (droid || !u.canInstall) { if (sessionStorage.getItem('koru-upd-asked') !== u.latest) { sessionStorage.setItem('koru-upd-asked', u.latest); readyCard({ name: u.name, version: u.latest }, true); } return; }
      await K.api.post('/k/app-update/download');
      const tick = async () => {
        const s = await K.api.get('/k/app-update/status').catch(() => ({}));
        if (s.state === 'ready') readyCard({ name: s.name, version: s.version }, false);
        else if (s.state === 'downloading') setTimeout(tick, 3000);
      };
      tick();
    } catch {}
  };
  K.checkAppUpdate = async function () {
    if (!K.native()) return;
    if (autoUpd()) return K.autoUpdate();
    try {
      const u = await K.api.get('/k/app-update/check');
      if (u.newer && u.canInstall && sessionStorage.getItem('koru-upd-told') !== u.latest) {
        sessionStorage.setItem('koru-upd-told', u.latest);
        K.toast(u.name + ' is out. Update in Settings → About.', 'ok');
        K.setNavBadge('settings', true);
      }
    } catch {}
  };
  K.installUpdate = async function (btn) {
    if (btn) btn.disabled = true;
    try { await K.api.post('/k/app-update/install'); }
    catch (e) { K.toast(e.message, 'error'); if (btn) btn.disabled = false; return; }
    // on a PC: the update screen (the fox drawing itself, with how much has downloaded) until Koru closes to install
    const pc = K.info?.platform === 'desktop' && K.updateScreen;
    if (pc) K.updateScreen.show('Updating Koru');
    const mb = n => (n / 1048576).toFixed(1) + ' MB';
    const tick = async () => {
      const s = await K.api.get('/k/app-update/status').catch(() => ({}));
      if (s.state === 'downloading') {
        const pct = Math.round(s.done / Math.max(1, s.total) * 100);
        if (btn) btn.textContent = 'Downloading ' + pct + '%';
        if (pc) K.updateScreen.progress(pct, `Downloading · ${mb(s.done)} of ${mb(s.total)}`);
        setTimeout(tick, 400);
      }
      else if (s.state === 'installing') {
        if (btn) btn.textContent = 'Installing…';
        if (pc) { K.updateScreen.progress(100); K.updateScreen.busy('Installing. Koru closes and opens again by itself.'); }
        else K.toast(K.info?.platform === 'android' ? 'Downloaded. Tap Install when Android asks.' : 'Installing. Koru closes and opens again by itself.', 'ok');
      }
      else if (s.state === 'failed') { if (pc) K.updateScreen.hide(); K.toast(s.error || 'Update failed', 'error'); if (btn) { btn.disabled = false; btn.textContent = 'Try again'; } }
      else setTimeout(tick, 400);
    };
    tick();
  };

  async function start() {
    try { const info = await K.api.get('/k/info'); K.info = info; if (info.platform === 'desktop') document.documentElement.classList.add('desktop'); }
    catch { K.info = { platform: 'web' }; }
    await K.loadData();
    // just updated (PC): the update screen finishes on the new version for a moment; a normal start shows nothing
    if (K.info?.platform === 'desktop' && K.updateScreen) K.api.get('/k/app-update/finished').then(f => {
      if (!f?.to) return;
      K.updateScreen.show('Updated to Koru ' + f.to); K.updateScreen.progress(100, 'All done. Your library and settings are just as you left them.');
      setTimeout(() => K.updateScreen.hide(), 2600);
    }).catch(() => {});
    K.koruSource?.start(); K.fans?.start();   // Koru's own catalogue, the first source
    await K.customSources?.start();   // sources you added yourself, before anything asks them for series
    // 0.5.1: ambient light is far lighter now, so turn it back on where the old smooth guard switched it off
    const rs = K.data.settings.reader;
    if (rs && !rs.v4) {
      const was = rs.ambient === false;
      K.data.settings.reader = { ...rs, ambient: true, v4: true };
      if (K.data.settings.lite === 'on') K.data.settings.lite = 'auto';
      K.save('settings');
      if (was) setTimeout(() => K.toast("Ambient light is back on, and it's now much lighter on your PC.", 'ok'), 6000);
    }
    K.theme.apply(); K.applyLite();
    buildSidebar();
    window.addEventListener('hashchange', route);
    await route();
    K.refreshDownloads?.();
    K.sync?.start();
    document.dispatchEvent(new CustomEvent('koru-ready'));
    setTimeout(() => K.checkAppUpdate?.(), 20000);
    setInterval(() => K.checkAppUpdate?.(), 6 * 3600e3);   // and every few hours while Koru stays open
    setTimeout(() => K.cleanAutoDownloads?.(), 30000);
    setTimeout(() => K.checkUpdates?.(), 8000);
    if (K.info.platform === 'desktop') setTimeout(() => K.api.get('/k/gpu').then(g => {
      const mode = K.gpuMode(g); K.applyLite(mode);
      if (mode === 'soft' && K.liteSetting() !== 'off' && !sessionStorage.getItem('koru-lite-told')) { sessionStorage.setItem('koru-lite-told', '1'); K.toast('Koru is drawing without your graphics card, so light mode is on to keep it smooth. See Settings → Graphics.'); }
    }).catch(() => {}), 2500);
  }
  start();
})();
