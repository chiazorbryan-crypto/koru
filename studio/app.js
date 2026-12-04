// Koru Studio: the frame around the pages (the Reader's sidebar, addresses, sign-in, look sync).
'use strict';
(function () {
  const { el, icon, $, $$ } = K;
  // the Creator Workspace's sections; the Team Workspace's come from the roles the server says they have (staff.js)
  const NAV = [['overview', 'Overview', 'library'], ['dashboard', 'Dashboard', 'chart'], ['works', 'My works', 'book'], ['create', 'Forge', 'pencil'], ['submissions', 'Submit', 'send'], ['rights', 'Rights', 'lock'], ['originals', 'Originals', 'sparkle', 1], ['market', 'Market', 'folder'], ['events', 'Events', 'calendar', 1], ['earnings', 'Earnings', 'coin', 1], ['profile', 'Profile', 'smile'], ['settings', 'Settings', 'settings']];
  let turn = 0, last = '', view = null, ws = null;

  // ---------- the two workspaces (koru-api/src/workspace.js decides what's there; every page is checked again on the server) ----------
  const WS = { team: ['Team Workspace', 'users', 'Team'], creator: ['Creator Workspace', 'pencil', 'Creator'] }, KEY = 'koru-studio-ws:' + ST.server;
  const has = () => ST.me?.workspaces || { team: false, creator: true, start: 'creator' };
  const home = w => w === 'team' ? 'staff/home' : has().team ? 'overview' : K.data.settings.studioStart || 'overview';
  // which one an address belongs to; Settings and the wallet (Koins) are in both
  const wsOf = a => a === 'staff' ? 'team' : ['settings', 'wallet', 'store'].includes(a) ? null : 'creator';
  ST.workspace = () => ws;
  function place(a) {
    const h = has(), want = wsOf(a) || ws || h.start, next = h[want] ? want : h.team ? 'team' : 'creator', was = ws; ws = next;
    document.documentElement.dataset.ws = ws;
    const t = $('#tb-ws'); if (t) t.textContent = h.team ? '· ' + WS[ws][0].toUpperCase() : '';
    store(h);
    if (h.team && h.creator && ws !== h.start) { h.start = ws; ST.post('/workspace', { last: ws }).catch(() => {}); }   // where they were last
    return was !== ws;
  }
  // offline, Studio can still open Forge, but not for someone who has their Creator Workspace switched off
  const store = h => ST.store.set(KEY, h.team && !h.creator ? 'team' : null);
  const switcher = () => {
    const h = has(), box = $('.ws'); box.replaceChildren(); box.hidden = !h.team; if (!h.team) return;
    if (!h.creator) { box.append(el('div.ws-one', icon('users'), el('span', { text: 'Team' }))); box.title = 'Team Workspace'; return; }
    box.title = ''; box.append(el('div.ws-two', { role: 'group', 'aria-label': 'Workspace' }, ['team', 'creator'].map(w => el('button' + (w === ws ? '.on' : ''), { type: 'button', title: WS[w][0], 'aria-label': WS[w][0], 'aria-pressed': String(w === ws), dataset: { ws: w }, onclick: () => { if (w !== ws) location.hash = '#/' + home(w); } }, icon(WS[w][1]), el('span', { text: WS[w][2] })))));
  };
  // roles or workspaces can change while Studio is open: looked up again when you come back to it, and when the server refuses something
  let looked = 0, looking = null;
  ST.checkAccess = () => looking ||= (async () => {
    if (!ST.token() || !ST.me) return; looked = Date.now(); const before = JSON.stringify([ST.me.staff, ST.me.workspaces]), token = ST.token();
    let m; try { m = await ST.get('/me'); } catch { return; }
    if (token !== ST.token() || !ST.me) return;
    const a = m.workspaces, b = JSON.parse(before)[1]; if (a && b && a.team === b.team && a.creator === b.creator) a.start = b.start;
    ST.me.staff = m.staff; ST.me.workspaces = a; if (JSON.stringify([m.staff, a]) === before) return;
    const p = parts()[0], gone = wsOf(p) && !has()[wsOf(p)];
    if (ST.dirty) { place(gone ? 'settings' : p); ST.paintNav(); return; }   // what's typed stays on screen; the server refuses what isn't allowed
    if (gone) history.replaceState(null, '', '#/' + home(has().start)); ws = null; ST.render();
  })().finally(() => { looking = null; });
  window.addEventListener('focus', () => { if (Date.now() - looked > 15000) ST.checkAccess(); });

  // ---------- sidebar (the Reader's) ----------
  ST.paintNav = () => {
    const nav = $('.nav'), here = section(), h = has(), list = ws === 'team' ? [...ST.teamTabs().map(([k, label, ic, short]) => ['staff/' + k, short || label, ic]), ['settings', 'Settings', 'settings']] : NAV;
    $$('.nav-btn').forEach(b => b.remove()); switcher(); $('.side-logo').href = '#/' + home(ws);
    for (const [id, label, ic, soon] of list) {
      if (soon && K.data.settings.studioHideSoon) continue;
      nav.append(el('a.nav-btn' + (soon ? '.soon' : '') + (id === here ? '.on' : ''), { href: '#/' + id, dataset: { nav: id }, title: label + (soon ? ' (locked)' : ''), ...(id === here ? { 'aria-current': 'page' } : {}) }, icon(ic), el('span', { text: label }), soon ? el('i.nav-lock', icon('lock')) : null));
    }
    K.koins?.paintChip();   // your Koins at the top right; a click opens the wallet (reader/js/koins.js)
    movePill();
  };
  function movePill() {
    const pill = $('.nav-pill'), on = $('.nav-btn.on');
    if (!on || !on.offsetWidth || K.theme.current().sideMin) { pill.style.opacity = 0; return; }
    pill.style.opacity = 1; pill.style.width = on.offsetWidth + 'px'; pill.style.height = on.offsetHeight + 'px'; pill.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  }
  K.movePill = movePill;
  if (ST.inApp) {   // the Windows app's own title bar
    document.documentElement.classList.add('desktop');
    $('#tb-fox').append(K.fox()); $('.titlebar').append(el('span', { id: 'tb-ws' }));
    if (ST.server.includes('//127.0.0.1')) $('.titlebar').append(el('span', { text: '· TEST ON THIS COMPUTER' }));
  }
  $('.side-logo').append(K.fox());
  $('.side-min-btn').append(icon('collapse'));
  $('.side-min-btn').onclick = () => { const m = !K.theme.current().sideMin; K.theme.set({ sideMin: m }); $('.side-min-btn').title = m ? 'Expand sidebar' : 'Minimize sidebar'; setTimeout(movePill, 380); };
  window.addEventListener('resize', K.debounce(movePill, 80));

  const P = () => ST.pages;
  // ---------- pages ----------
  const parts = () => (location.hash.replace(/^#\/?/, '') || home(ws || has().start)).split('/').filter(Boolean).map(decodeURIComponent);
  const section = () => { const [a, b] = parts(); return a === 'staff' ? 'staff/' + (b || 'home') : a === 'contracts' ? 'rights' : a === 'insights' ? 'dashboard' : a === 'store' ? 'wallet' : a; };
  function page(path) {
    const [a0, b, c, d] = path, a = a0 === 'insights' ? 'dashboard' : a0, P = ST.pages;
    if (a === 'staff') return b === 'works' && c && has().team ? P.work(c, d, true) : b === 'contracts' && c && has().team ? P.contract(c, true) : P.staff(b, c);
    if (wsOf(a) === 'creator' && !has().creator) return P.creatorOff();
    if (a === 'works' && b === 'new') return P.newWork();
    if (a === 'works' && b) return P.work(b, c);
    if (a === 'contracts' && b) return P.contract(b);
    if (a === 'create') return P.forge(b);
    if (a === 'wallet' || a === 'store') return P.koins(a);
    if (a === 'market') return P.market(b);
    if (ST.LOCKED.includes(a)) return P.locked(a);
    return (P[['dashboard', 'works', 'submissions', 'rights', 'profile', 'settings'].includes(a) ? a : 'overview'])();
  }
  // a new view slides in and the old one leaves, like the Reader
  function show(...kids) {
    const old = view; view = el('section.view.enter', { tabIndex: -1 }, el('div.inner', ws && has().team && ST.me ? el('div.ws-tag', icon(WS[ws][1]), WS[ws][0]) : null, ...kids));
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
      catch (e) { if (mine !== turn || !ST.token()) return; if (!e.status && parts()[0] === 'create' && ST.store.get(KEY) !== 'team') { ST.paintNav(); $('.sidebar').hidden = false; const kids = await P().forge(parts()[1]); if (mine === turn) { const inner = show([kids].flat(4).filter(Boolean)); inner.dataset.hash = location.hash; last = location.hash; } return; } if (mine === turn && ST.token()) show(el('div.empty', K.fox(), el('h3', { text: 'Couldn\'t open Studio' }), el('p', { text: e.message }), el('button.btn', { type: 'button', onclick: ST.render }, icon('refresh'), 'Try again'))); return; }
      if (mine !== turn) return;
      FORGE.cloud?.signedIn(); looked = Date.now(); ws = null; place(parts()[0]); ST.look.sync(); if (has().creator) ST.chat.sync(true);
    }
    if (ST.me.user.named === false && !K.data.settings.studioNameLater) { $('.sidebar').hidden = true; return pickName(); }
    $('.sidebar').hidden = false;
    place(parts()[0]); ST.paintNav();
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

  // a sign-in starts where that account starts, not on the page the last one was on
  ST.enter = token => { ws = null; last = ''; history.replaceState(null, '', location.pathname + location.search); ST.setToken(token); };
  function signIn() {
    ws = null; delete document.documentElement.dataset.ws; const t = $('#tb-ws'); if (t) t.textContent = '';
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
          ST.enter(p.token); return ST.render();
        }
        if (box.isConnected) throw new Error('The code ran out. Try again.');
      } catch (e) { if (mine !== turn) return; box.replaceChildren(el('p.err', { role: 'alert', text: e.message })); start.disabled = google.disabled = false; }
    };
    start.onclick = () => go('github'); google.onclick = () => go('google');
    show(el('div.login', el('div.panel.glass', el('div.side-logo', K.fox()), el('h1', { text: 'Koru Studio' }), el('p', { text: 'Make your comics, keep your rights on record and send work for review. Use the same account as Koru Reader.' }), el('p.muted.fine', { text: 'For creators aged 18 or over. Payments and signed contracts aren\'t open yet.' }), el('div.row.mid', start, google), box, koruIn(), teamIn())));
    document.title = 'Koru Studio'; last = '';
  }


  // a Koru ID and a password: the same account in Koru Reader, no Google or GitHub needed
  const eye = i => { const b = el('button.pw-eye', { type: 'button', 'aria-label': 'Show password', title: 'Show password', onclick: e => { e.preventDefault(); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.replaceChildren(icon(show ? 'eyeoff' : 'eye')); b.title = b.ariaLabel = show ? 'Hide password' : 'Show password'; i.focus(); } }, icon('eye')); return el('span.pw-wrap', i, b); };   // the little eye: show or hide what's typed
  function koruIn() {
    const box = el('div.team-in.koru-in'), label = ST.inApp ? 'Koru Studio for Windows' : 'Koru Studio';
    const enter = p => { ST.dirty = false; ST.me = null; ST.enter(p.token); ST.render(); };
    const pw = auto => el('input.txt', { type: 'password', maxLength: 200, autocomplete: auto, spellcheck: false });
    const show = f => box.replaceChildren(el('div.tg-or', { text: 'or with a Koru ID' }), ...f());
    const start = () => [el('div.row', el('button.btn', { type: 'button', onclick: () => show(signInForm) }, icon('lock'), 'Sign in with Koru ID'), el('button.btn', { type: 'button', onclick: () => show(registerForm) }, icon('plus'), 'Register a Koru ID'))];
    const back = () => el('button.btn', { type: 'button', onclick: () => show(start) }, 'Back');
    function signInForm() {
      const id = el('input.txt.mono', { type: 'text', placeholder: 'KR-XXXX-XXXX', maxLength: 20, autocomplete: 'username', spellcheck: false }), p = pw('current-password');
      setTimeout(() => id.focus(), 50);
      return [ST.form([ST.field('Koru ID', id), ST.field('Password', eye(p), 'Forgot it? There\'s no email to reset it with. If you\'re still signed in somewhere, change it there.')], async () => {
        if (!id.value.trim()) throw new Error('Type your Koru ID.'); if (!p.value) throw new Error('Type your password.');
        enter(await ST.api('/auth/koru', { method: 'POST', body: { koruId: id.value, password: p.value, label } })); return 'Signed in';
      }, 'Sign in with Koru ID'), el('div.row', back())];
    }
    function registerForm() {
      const p = pw('new-password'), p2 = pw('new-password'), age = el('input', { type: 'checkbox' }), line = el('p.err', { role: 'alert' }), go = el('button.btn.primary', { type: 'submit' }, icon('plus'), 'Register');
      setTimeout(() => p.focus(), 50);
      const f = el('form', { noValidate: true, onsubmit: async e => {
        e.preventDefault(); if (go.disabled) return; line.textContent = '';
        try {
          if (p.value.length < 8) throw new Error('Use at least 8 characters.');
          if (p.value !== p2.value) throw new Error('The two passwords aren\'t the same.');
          if (!age.checked) throw new Error('You need to be 13 or over for a Koru account.');
          go.disabled = true;
          const r = await ST.api('/auth/register', { method: 'POST', body: { password: p.value, adult: true, label } });
          box.replaceChildren(el('div.tg-or', { text: 'Your Koru ID' }), el('div.code', { text: r.koruId }),
            el('p.muted', { text: 'Write it down with your password. You need both to sign in, in Koru Studio and Koru Reader, and there\'s no email to get them back. Your Koru ID isn\'t secret: friends can use it. Your password is.' }),
            el('div.row.mid', el('button.btn', { type: 'button', onclick: () => navigator.clipboard?.writeText(r.koruId).then(() => K.toast('Koru ID copied', 'ok'), () => {}) }, icon('copy'), 'Copy'), el('button.btn.primary', { type: 'button', onclick: () => enter(r) }, icon('check'), 'Continue')));
        } catch (x) { line.textContent = x.message; go.disabled = false; }
      } }, el('p.muted.fine', { text: 'Koru gives you a Koru ID. You sign in with it and the password you pick here, on any device.' }), ST.field('Pick a password', eye(p)), ST.field('The same password again', eye(p2)),
        el('label.tick', age, el('span', { text: 'I\'m 13 or over and agree to the terms (koru-reader.github.io/terms.html). Making comics in Studio is for people aged 18 or over.' })), el('div.row', go, back()), line);
      return [f];
    }
    show(start);
    return box;
  }

  // the Koru team's own sign-in: no GitHub, just the Team ID
  function teamIn() {
    const i = el('input.txt.mono', { type: 'password', placeholder: 'TEAM-XXXX-XXXX-XXXX-XXXX', maxLength: 60, spellcheck: false, autocomplete: 'off', 'aria-label': 'Team ID' });
    return el('div.team-in', el('div.tg-or', { text: 'or, for the Koru team' }), ST.form([ST.field('Team ID', i)], async () => {
      if (!i.value.trim()) throw new Error('paste your Team ID.');
      const p = await ST.api('/auth/team', { method: 'POST', body: { id: i.value, label: ST.inApp ? 'Koru Studio for Windows' : 'Koru Studio' } });
      ST.dirty = false; ST.me = null; ST.enter(p.token); ST.render(); return 'Signed in';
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
