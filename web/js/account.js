// Your Koru account (Settings → Library & sync): sign in with GitHub or Google once, pick your name, and your library,
// history, read marks, ratings, notes, shelves and stats are saved to your account and come back on any PC or
// phone you sign in on. It's the same sign-in as Koru Together, so Chat works straight away too.
// Saving and merging is sync.js (each device keeps one file in your account); the server is together-server/.
'use strict';
(function () {
  const { el, icon } = K;
  const T = () => K.together;
  const signedIn = () => !!T()?.signedIn?.();
  const ago = t => { if (!t) return 'not yet'; const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : new Date(t).toLocaleDateString(); };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const openLink = url => (K.native?.() ? K.api.post('/k/open-external', { url }).catch(() => window.open(url, '_blank')) : window.open(url, '_blank'));

  // ---------- the sign-in choices (here and in Chat) ----------
  // Device sign-in: Koru shows a code, you type it on google.com/device or github.com/login/device.
  // Google is offered only where the server has it.
  const WHO = { google: ['Google', 'pick your account'], github: ['GitHub', 'press Authorize'] };
  const LOGO = {
    google: '<svg viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/></svg>',
    github: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>'
  };
  const logo = by => { const x = el('span.si-logo'); x.innerHTML = LOGO[by]; return x; };
  async function offersGoogle() { try { return !!(await T().api('/health')).google; } catch { return false; } }

  // shows the code in `box` and waits. Answers what the server said, or null if it was cancelled or the page left.
  async function signIn(box, by) {
    const [site, then] = WHO[by];
    const wrap = el('div.si-code', el('small.muted', { text: `Getting a code from ${site}…` }));
    box.replaceChildren(wrap);
    const s = await T().api('/auth/start', { method: 'POST', body: by === 'google' ? { provider: 'google' } : undefined });
    if (!wrap.isConnected) return null;
    if (by === 'google' && s.provider !== 'google') throw new Error('This server doesn\'t have Google sign-in yet.');
    navigator.clipboard?.writeText(s.code).catch(() => {});
    wrap.replaceChildren(
      el('div.si-h', logo(by), el('b', { text: 'Continue with ' + site })),
      el('p', { text: `On ${site}, enter this code and ${then}:` }),
      el('div.tg-bigcode', { text: s.code }),
      el('div.row', el('button.btn.primary', { type: 'button', onclick: () => openLink(s.url) }, icon('external'), 'Open ' + site),
        el('button.btn', { type: 'button', onclick: () => navigator.clipboard?.writeText(s.code).then(() => K.toast('Code copied', 'ok')) }, icon('copy'), 'Copy code'),
        el('button.btn', { type: 'button', onclick: () => wrap.remove() }, icon('back'), 'Back')),
      el('small.muted', { text: `The code is copied already. Only enter a code you asked for here yourself. Waiting for ${site}…` }));
    openLink(s.url);
    let every = (s.interval || 5) * 1000, lost = 0;
    const until = Date.now() + (s.expires || 900) * 1000;
    while (Date.now() < until) {
      await wait(every);
      if (!wrap.isConnected) return null;
      let p;
      try { p = await T().api('/auth/poll', { method: 'POST', body: { device: s.device } }); lost = 0; }
      catch (e) { if (!e.status && ++lost < 5) continue; throw e; }   // a moment without internet (you may be in the browser) doesn't end it
      if (p.wait) { if (p.interval) every = p.interval * 1000; continue; }
      return wrap.isConnected ? p : null;
    }
    throw new Error('The code ran out. Try again.');
  }

  const TEAM = { reviewer: 'Koru team: reviewer', rights: 'Koru team: rights', legal: 'Koru team: contracts', publisher: 'Koru team: publisher', lead: 'Koru team lead', admin: 'Koru admin' };
  let repaint = () => {};
  const idBox = (label, go) => {
    const i = el('input.txt', { type: 'password', placeholder: 'TEAM-XXXX-XXXX-XXXX-XXXX', maxLength: 60, spellcheck: false, autocomplete: 'off', 'aria-label': 'Team ID' }), msg = el('small.muted', { role: 'status' });
    const b = el('button.btn', { type: 'button', onclick: async () => { if (!i.value.trim()) { i.focus(); return; } b.disabled = true; msg.textContent = ''; try { await go(i.value); } catch (e) { msg.textContent = e.message; } b.disabled = false; } }, icon('lock'), label);
    i.addEventListener('keydown', e => { if (e.key === 'Enter') b.click(); });
    return [el('div.lookbar', i, b), msg];
  };
  // the Koru team's own sign-in: no GitHub, just the Team ID. The same account opens in Koru Studio
  async function teamIn(id, after) {
    T().setCfg({ team: true });
    let p; try { p = await T().api('/auth/team', { method: 'POST', body: { id, label: K.native?.() ? 'Koru Reader' : 'Koru' } }); } catch (e) { T().setCfg({ team: undefined }); throw e; }
    T().setCfg({ token: p.token, user: p.user, crew: null, named: p.named === true, team: true, by: 'team' });
    K.data.settings.acctSync = true; K.save('settings');
    await T().refresh().catch(() => {});
    K.toast('Signed in to the Koru team', 'ok');
    if (p.named) { K.sync?.start(); K.sync?.now(true).catch(() => {}); }
    after();
  }
  // already signed in: add the Team ID to this account
  const teamBox = () => el('details.acct-team', el('summary.muted', { text: 'On the Koru team?' }), ...idBox('Join', async id => { await T().api('/v1/studio/team/join', { method: 'POST', body: { id } }); await T().refresh(); K.toast('Welcome to the Koru team', 'ok'); repaint(); }));

  // the buttons, and the Koru team's Team ID. done(p, by) runs once someone is signed in with a button; after() once a Team ID did it all
  function options(done, after) {
    const box = el('div.si');
    let turn = 0;
    const paint = async () => {
      const code = el('div.si-box'), list = el('div.si-list');
      const note = el('small.muted', { text: 'Koru never sees your password.' });
      const team = el('div.acct-team', el('p.muted', { text: 'On the Koru team? Sign in with your Team ID instead. No Google or GitHub needed.' }), ...idBox('Sign in with Team ID', id => teamIn(id, after || (() => {}))));
      const pick = by => el('button.si-btn.si-' + by, { type: 'button', onclick: async () => {
        const my = ++turn;
        list.style.display = note.style.display = team.style.display = 'none';
        try { const p = await signIn(code, by); if (p && my === turn) return await done(p, by); }
        catch (e) { if (my === turn) K.toast(e.message, 'error'); }
        if (my === turn) { code.replaceChildren(); list.style.display = note.style.display = team.style.display = ''; }   // (not if another was started since)
      } }, logo(by), el('span', { text: 'Continue with ' + WHO[by][0] }));
      new MutationObserver(() => { if (!code.firstChild) list.style.display = note.style.display = team.style.display = ''; }).observe(code, { childList: true });   // Back
      list.append(pick('github'));
      box.replaceChildren(list, code, note, team);
      if (await offersGoogle() && box.isConnected) {
        list.prepend(pick('google'));
        note.textContent = 'Both are free, and Koru never sees your password or email. Use the same one every time: Google and GitHub make separate Koru accounts.';
      }
      list.append(el('button.si-new', { type: 'button', onclick: () => openLink('https://github.com/signup') }, 'No account? Make a free GitHub one'));
    };
    paint();
    return box;
  }

  function panel(mk) {
    const body = el('div.acct');
    const paint = () => {
      if (!signedIn()) return paintOut();
      if (T().cfg().named === false) return paintName();
      paintIn();
    };
    repaint = () => { if (body.isConnected) paint(); };
    function paintOut() {
      body.replaceChildren(...[T().againNote?.()].filter(Boolean),
        el('p.muted', { text: 'Sign in once and your favourites, history, read marks, ratings, notes, shelves and stats are saved to your account. Sign in on another PC or your phone and it all comes back. Chat signs in with it too.' }),
        options(async (p, by) => {
          T().setCfg({ token: p.token, user: p.user, crew: null, named: false, by, suggest: p.suggest || null });
          K.data.settings.acctSync = true; K.save('settings');   // this card says that signing in here saves to your account
          await T().refresh().catch(() => {});
          K.toast('Signed in', 'ok'); paint(); if (K.data.settings.acctOwn === true) { K.sync?.start(); K.sync?.now(true).catch(() => {}); }
        }, paint));
    }
    // the name people see in Chat, picked once (changeable any time in your profile)
    function paintName() {
      const me = T().me();
      const input = el('input.txt', { type: 'text', value: T().cfg().suggest || me?.name || me?.login || '', maxLength: 32, placeholder: 'Your name' });
      const save = el('button.btn.primary', { type: 'button', onclick: async () => {
        const n = input.value.trim(); if (!n) { input.focus(); return; }
        save.disabled = true;
        try {
          const j = await T().api('/me/name', { method: 'POST', body: { name: n } });
          T().setCfg({ user: j.user, named: true, suggest: null });
          K.toast('Hi, ' + n + '! Saving your library to your account…', 'ok');
          K.sync?.start(); await K.sync?.now(true).catch(() => {});
          paint();
        } catch (e) { K.toast(e.message, 'error'); save.disabled = false; }
      } }, icon('check'), 'Save');
      input.addEventListener('keydown', e => { if (e.key === 'Enter') save.click(); });
      body.replaceChildren(el('p', { text: `Signed in${T().cfg().by === 'google' ? ' with Google' : T().cfg().team ? ' with your Team ID' : ' as @' + me?.login}. Pick your name: it's what friends see in Chat.` }), el('div.lookbar', input, save));
      setTimeout(() => input.focus(), 50);
    }
    function paintIn() {
      const me = T().me() || {};
      const on = K.data.settings.acctSync === true;
      const state = el('small.muted');
      const paintState = () => { const err = K.sync?.account?.error?.(); state.textContent = !on ? 'Not saving to your account on this device.' : err ? 'Couldn\'t save just now: ' + err : 'Saved to your account · ' + ago(K.sync?.account?.at?.()); };
      paintState();
      const saveNow = el('button.btn.small', { type: 'button', onclick: async () => {
        saveNow.disabled = true; state.textContent = 'Saving…';
        try { const r = await K.sync.now(true); paintState(); K.toast(r?.changed?.length ? 'Saved, and brought in changes from your other devices' : 'Saved to your account', 'ok'); }
        catch (e) { state.textContent = 'Couldn\'t save: ' + e.message; }
        saveNow.disabled = false;
      } }, icon('refresh'), 'Save now');
      const out = el('button.btn.small', { type: 'button', onclick: async () => {
        if (!out.classList.contains('sure')) { out.classList.add('sure'); out.lastChild.textContent = 'Click again to sign out'; setTimeout(() => { if (out.isConnected) { out.classList.remove('sure'); out.lastChild.textContent = 'Sign out'; } }, 4000); return; }
        const owned = K.data.settings.acctOwn === true; if (owned) { out.disabled = true; out.lastChild.textContent = 'Saving…'; try { await K.sync.leave(); } catch { out.disabled = false; out.lastChild.textContent = 'Sign out'; return; } }
        T().signOut(); K.toast(owned ? 'Signed out. Your library is saved in your account and cleared from this device.' : 'Signed out. Your library stays on this device.', 'ok'); paint();
      } }, icon('logout'), el('span', { text: 'Sign out' }));
      body.replaceChildren(
        el('div.acct-me', me.avatar ? el('img.acct-ava', { src: me.avatar, alt: '' }) : el('span.acct-ava'), el('div', el('b', { text: me.name || me.login || '' }), el('small.muted', { text: /^google\./.test(me.login || '') ? 'Signed in with Google' : '@' + (me.login || '') + (me.id >= 9e11 ? ' · Team ID' : ' · GitHub') }))),
        ...(T().koruId ? [el('div.acct-id', el('span', 'Koru ID ', el('b', { text: T().koruId })), el('button.btn.small', { type: 'button', onclick: () => navigator.clipboard?.writeText(T().koruId).then(() => K.toast('Koru ID copied', 'ok'), () => {}) }, icon('copy'), 'Copy'), ...(T().team || []).map(r => el('span.tag', { text: TEAM[r] || r })))] : []),
        ...(T().team && !T().team.length ? [teamBox()] : []),
        state,
        el('label.acct-tgl', el('input', { type: 'checkbox', checked: on, onchange: e => { K.data.settings.acctSync = e.target.checked; K.save('settings'); if (e.target.checked) { K.sync?.start(); K.sync?.now(true).catch(() => {}); } paint(); } }),
          el('span', { text: 'Save my library and history to my account' })),
        el('label.acct-tgl', el('input', { type: 'checkbox', checked: K.data.settings.acctOwn === true, onchange: e => { K.sync?.own(e.target.checked); if (e.target.checked) { K.sync?.start(); K.sync?.now(true).catch(() => {}); } paint(); } }),
          el('span', el('span', { text: 'My library belongs to my account' }), el('small.muted', { style: { display: 'block' }, text: 'Signing out saves it, then clears it from this device. Signing in brings back only that account\'s library, history, stats and streak, so nothing carries over to another account. What you read while signed out isn\'t kept.' }))),
        ...(K.syncPrefs?.toggles() || []),
        el('div.row', saveNow, out));
      clearInterval(body._t); body._t = setInterval(() => { if (!body.isConnected) clearInterval(body._t); else paintState(); }, 30e3);
    }
    paint();
    return mk('users', 'Your Koru account', '', body);
  }

  K.account = { panel, signedIn, options, repaint: () => repaint() };
})();
