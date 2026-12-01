// Koru Studio: the frame around the pages (the Reader's sidebar, addresses, sign-in, look sync).
'use strict';
(function () {
  const { el, icon, $, $$ } = K;
  const NAV = [['overview', 'Overview', 'library'], ['dashboard', 'Dashboard', 'chart'], ['works', 'My works', 'book'], ['create', 'Forge', 'pencil'], ['submissions', 'Submit', 'send'], ['rights', 'Rights', 'lock'], ['originals', 'Originals', 'sparkle', 1], ['market', 'Market', 'folder', 1], ['events', 'Events', 'calendar', 1], ['earnings', 'Earnings', 'coin'], ['staff', 'Team', 'users'], ['profile', 'Profile', 'smile'], ['settings', 'Settings', 'settings']];
  let turn = 0, last = '', view = null;

  // ---------- sidebar (the Reader's) ----------
  const isStaff = () => { const s = ST.me?.staff; return !!s && (s.reviewer || s.rights || s.legal || s.publisher || s.lead || s.recruiter || s.member); };
  ST.paintNav = () => {
    const nav = $('.nav'), here = section();
    $$('.nav-btn').forEach(b => b.remove());
    for (const [id, label, ic, soon] of NAV) {
      if (id === 'staff' && !isStaff()) continue;
      if (soon && K.data.settings.studioHideSoon) continue;
      nav.append(el('a.nav-btn' + (soon ? '.soon' : '') + (id === here ? '.on' : ''), { href: '#/' + id, dataset: { nav: id }, title: label + (soon ? ' (planned, not built yet)' : ''), ...(id === here ? { 'aria-current': 'page' } : {}) }, icon(ic), el('span', { text: label })));
    }
    movePill();
  };
  function movePill() {
    const pill = $('.nav-pill'), on = $('.nav-btn.on');
    if (!on || K.theme.current().sideMin) { pill.style.opacity = 0; return; }
    pill.style.opacity = 1; pill.style.width = on.offsetWidth + 'px'; pill.style.height = on.offsetHeight + 'px'; pill.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  }
  K.movePill = movePill;
  if (ST.inApp) {   // the Windows app's own title bar
    document.documentElement.classList.add('desktop');
    $('#tb-fox').append(K.fox());
    if (ST.server.includes('//127.0.0.1')) $('.titlebar').append(el('span', { text: '· TEST ON THIS COMPUTER' }));
  }
  $('.side-logo').append(K.fox());
  $('.side-min-btn').append(icon('collapse'));
  $('.side-min-btn').onclick = () => { const m = !K.theme.current().sideMin; K.theme.set({ sideMin: m }); $('.side-min-btn').title = m ? 'Expand sidebar' : 'Minimize sidebar'; setTimeout(movePill, 380); };
  window.addEventListener('resize', K.debounce(movePill, 80));

  const P = () => ST.pages;
  // ---------- pages ----------
  const parts = () => (location.hash.replace(/^#\/?/, '') || K.data.settings.studioStart || 'overview').split('/').filter(Boolean).map(decodeURIComponent);
  const section = () => { const a = parts()[0]; return a === 'contracts' ? 'rights' : a === 'insights' ? 'dashboard' : a; };
  function page(path) {
    const [a0, b, c] = path, a = a0 === 'insights' ? 'dashboard' : a0, P = ST.pages;
    if (a === 'works' && b === 'new') return P.newWork();
    if (a === 'works' && b) return P.work(b, c);
    if (a === 'contracts' && b) return P.contract(b);
    if (a === 'staff') return P.staff(b, c);
    if (a === 'create') return P.forge(b);
    if (['originals', 'market', 'events'].includes(a)) return P.planned(a);
    return (P[['dashboard', 'works', 'submissions', 'rights', 'earnings', 'profile', 'settings'].includes(a) ? a : 'overview'])();
  }
  // a new view slides in and the old one leaves, like the Reader
  function show(...kids) {
    const old = view; view = el('section.view.enter', { tabIndex: -1 }, el('div.inner', ...kids));
    const mine = view; mine.addEventListener('animationend', () => mine.classList.remove('enter'), { once: true });
    if (old) { old.classList.add('leave'); old.inert = true; setTimeout(() => old.remove(), 220); }
    $('#main').append(view);
    return view.firstChild;
  }
  ST.render = async function () {
    const mine = ++turn, same = last === location.hash;
    if (!ST.token()) { $('.sidebar').hidden = true; return signIn(); }
    if (!ST.me) {
      show(el('p.muted', { role: 'status', text: 'Opening Koru Studio…' }));
      try { ST.me = await ST.get('/me'); }
      catch (e) { if (mine !== turn || !ST.token()) return; if (!e.status && parts()[0] === 'create') { ST.paintNav(); $('.sidebar').hidden = false; const kids = await P().forge(parts()[1]); if (mine === turn) { const inner = show([kids].flat(4).filter(Boolean)); inner.dataset.hash = location.hash; last = location.hash; } return; } if (mine === turn && ST.token()) show(el('div.empty', K.fox(), el('h3', { text: 'Couldn\'t open Studio' }), el('p', { text: e.message }), el('button.btn', { type: 'button', onclick: ST.render }, icon('refresh'), 'Try again'))); return; }
      if (mine !== turn) return;
      ST.look.sync(); ST.chat.sync(true);
    }
    if (ST.me.user.named === false && !K.data.settings.studioNameLater) { $('.sidebar').hidden = true; return pickName(); }
    $('.sidebar').hidden = false;
    ST.paintNav();
    const scroll = same ? view?.scrollTop : 0;
    let kids;
    try { kids = await page(parts()); }
    catch (e) { if (mine !== turn || !ST.token()) return; kids = [el('div.empty', K.fox(), el('h3', { text: e.status === 404 ? 'Not found' : 'That didn\'t load' }), el('p', { text: e.status === 404 ? 'It doesn\'t exist, or it isn\'t yours to see.' : e.message }), el('button.btn', { type: 'button', onclick: ST.render }, icon('refresh'), 'Try again'))]; }
    if (mine !== turn) return;
    const inner = show([kids].flat(4).filter(Boolean));
    inner.dataset.hash = location.hash;
    if (scroll) view.scrollTop = scroll;
    document.title = (inner.querySelector('h1')?.textContent || 'Koru Studio') + ' · Koru Studio';
    if (last && !same) view.focus({ preventScroll: true });
    last = location.hash;
  };
  window.addEventListener('hashchange', () => {
    if (location.hash === last) return;
    if (ST.dirty && K.data.settings.studioWarn !== false) { if (!confirm('You have changes that aren\'t saved. Leave without saving?')) { history.replaceState(null, '', last || '#/'); return; } }
    ST.dirty = false;
    ST.render();
  });

  // a new account, made here or in the Reader: the name is shared by both
  function pickName() {
    const go = () => { ST.dirty = false; ST.render(); };
    show(el('div.login', el('div.panel.glass', el('div.acc-mid', ST.face(ST.me.user)), el('h1', { text: 'Welcome to Koru' }), el('p', { text: `You're signed in as @${ST.me.user.login}. This is your Koru account, the same one Koru Reader uses.` }),
      el('div.acc-left', ST.nameForm(ST.me.user, go, 'Continue')), el('button.btn', { type: 'button', onclick: () => { K.data.settings.studioNameLater = true; K.save('settings'); go(); } }, 'Not now'))));
    document.title = 'Koru Studio'; last = '';
  }

  function signIn() {
    const box = el('div'), start = el('button.btn.primary', { type: 'button' }, icon('users'), 'Sign in with GitHub'), google = el('button.btn', { type: 'button', hidden: true }, icon('users'), 'Sign in with Google');
    ST.api('/health').then(h => { google.hidden = !h.google; }, () => {});
    let turn = 0;
    const go = async by => {
      const site = by === 'google' ? 'Google' : 'GitHub', mine = ++turn;
      start.disabled = google.disabled = true;
      try {
        const s = await ST.api('/auth/start', { method: 'POST', ...(by === 'google' ? { body: { provider: 'google' } } : {}) });
        if (by === 'google' && s.provider !== 'google') throw new Error('This server doesn\'t have Google sign-in.');
        const copy = () => Promise.resolve(navigator.clipboard?.writeText(s.code)).then(() => K.toast('Code copied', 'ok'), () => {});
        const status = el('p.muted', { role: 'status', text: `Waiting for ${site}…` });
        box.replaceChildren(el('p', { text: by === 'google' ? 'On Google, enter this code and pick your account:' : 'On GitHub, enter this code and press Authorize:' }), el('div.code', { text: s.code }),
          el('div.row.mid', el('a.btn.primary', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, icon('external'), 'Open ' + site), el('button.btn', { type: 'button', onclick: copy }, icon('copy'), 'Copy code')), status);
        copy();
        let every = (s.interval || 5) * 1000, lost = 0; const until = Date.now() + (s.expires || 900) * 1000;
        while (Date.now() < until && box.isConnected) {
          await new Promise(r => setTimeout(r, every));
          let p;
          try { p = await ST.api('/auth/poll', { method: 'POST', body: { device: s.device, label: ST.inApp ? 'Koru Studio for Windows' : 'Koru Studio' } }); lost = 0; status.textContent = `Waiting for ${site}…`; }
          catch (e) { if ((e.status && e.status < 500) || ++lost > 20) throw e; status.textContent = 'The connection dropped. Still trying…'; continue; }   // a hiccup doesn't end the sign-in
          if (p.wait) { if (p.interval) every = p.interval * 1000; continue; }
          ST.setToken(p.token); return ST.render();
        }
        if (box.isConnected) throw new Error('The code ran out. Try again.');
      } catch (e) { if (mine !== turn) return; box.replaceChildren(el('p.err', { role: 'alert', text: e.message })); start.disabled = google.disabled = false; }
    };
    start.onclick = () => go('github'); google.onclick = () => go('google');
    show(el('div.login', el('div.panel.glass', el('div.side-logo', K.fox()), el('h1', { text: 'Koru Studio' }), el('p', { text: 'Make your comics, keep your rights on record and send work for review. Use the same account as Koru Reader.' }), el('p.muted.fine', { text: 'For creators aged 18 or over. Payments and signed contracts aren\'t open yet.' }), el('div.row.mid', start, google), box, teamIn())));
    document.title = 'Koru Studio'; last = '';
  }

  // the Koru team's own sign-in: no GitHub, just the Team ID
  function teamIn() {
    const i = el('input.txt.mono', { type: 'password', placeholder: 'TEAM-XXXX-XXXX-XXXX-XXXX', maxLength: 60, spellcheck: false, autocomplete: 'off', 'aria-label': 'Team ID' });
    return el('div.team-in', el('div.tg-or', { text: 'or, for the Koru team' }), ST.form([ST.field('Team ID', i)], async () => {
      if (!i.value.trim()) throw new Error('paste your Team ID.');
      const p = await ST.api('/auth/team', { method: 'POST', body: { id: i.value, label: ST.inApp ? 'Koru Studio for Windows' : 'Koru Studio' } });
      ST.dirty = false; ST.me = null; ST.setToken(p.token); ST.render(); return 'Signed in';
    }, 'Sign in with Team ID'));
  }

  // ---------- the light that follows the pointer on glass (the Reader's) ----------
  let lit = null, frame = 0;
  document.addEventListener('pointermove', e => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!document.documentElement.classList.contains('spot')) return;
      const g = e.target.closest?.('.glass');
      if (lit && lit !== g) lit.classList.remove('lit');
      if (g) { const r = g.getBoundingClientRect(); g.style.setProperty('--mx', e.clientX - r.left + 'px'); g.style.setProperty('--my', e.clientY - r.top + 'px'); g.classList.add('lit'); }
      lit = g;
    });
  }, { passive: true });

  // ---------- look sync with Koru Reader (only your look; nothing else of the Reader's comes here) ----------
  let at = 0, busy = null, err = '';
  ST.look = {
    state: () => K.data.settings.syncLook === false ? 'Off on this device.' : err ? 'Couldn\'t sync: ' + err : at ? 'Synced ' + K.ago(at) : 'Not synced yet.',
    sync(loud) {
      if (K.data.settings.syncLook === false || !ST.token()) return Promise.resolve();
      return busy ||= (async () => {
        try {
          const { looks = [] } = await ST.api('/studio/look');
          let changed = false;
          for (const l of looks) if (K.syncPrefs.merge({ look: l })) changed = true;
          await ST.api('/studio/look', { method: 'POST', body: { look: K.syncPrefs.collect().look } });
          if (changed) K.save('settings');
          err = ''; at = Date.now();
          if (loud) K.toast('Look synced', 'ok');
        } catch (e) { err = e.message; if (loud) K.toast(err, 'error'); }
      })().finally(() => { busy = null; });
    }
  };
  const save0 = K.save, stamp = () => { const l = K.syncPrefs.collect().look; return JSON.stringify(l || null); };
  let sent = '';
  const push = K.debounce(() => { const j = stamp(); if (j !== sent) { sent = j; ST.look.sync(); } }, 4000);
  K.save = function (k) { const r = save0.apply(this, arguments); if (k === 'settings') push(); return r; };
  window.addEventListener('focus', () => { if (Date.now() - at > 60e3) ST.look.sync(); });

  K.theme.apply?.();
  ST.render();
})();
