// Two-step sign-in (Settings → Your Koru account): after signing in, a 6-digit code from an authenticator app on your phone
// (Google Authenticator, Microsoft Authenticator, 2FAS, Aegis…), so your password or Google/GitHub alone can't open your account.
// together.js sends a sign-in that answers { twofa: true } here (ask), and the account card shows box().
// The server side is koru-api/src/twofa.js. Koru Studio uses this same file: it sets K.twofaApi (its server calls) and
// K.twofaState/K.twofaSet (where it keeps on/off), and calls ask() and box() the same way.
'use strict';
(function () {
  const { el, icon } = K, T = () => K.together;
  const api = (p, o) => (K.twofaApi ? K.twofaApi(p, o) : T().api(p, o));
  const state = () => (K.twofaState ? K.twofaState() : T().twofa) || { on: false };
  const setState = v => { if (K.twofaSet) K.twofaSet(v); else T().twofa = v; };
  const openLink = url => (K.native?.() ? K.api.post('/k/open-external', { url }).catch(() => window.open(url, '_blank')) : window.open(url, '_blank'));
  const say = () => el('small.muted', { role: 'status' });
  const codeInput = () => el('input.txt.tf-code', { type: 'text', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 11, placeholder: '123456', spellcheck: false, 'aria-label': 'Code' });
  function modal(title, ...body) {
    const wrap = el('div.tf-veil', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onclick: e => { if (e.target === wrap) close(); } }, el('div.tf-box.glass', el('div.tf-head', el('h3', { text: title }), el('button.btn.icon.small', { type: 'button', title: 'Close', 'aria-label': 'Close', onclick: () => close() }, icon('x'))), ...body));
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    function close() { if (!wrap.isConnected) return; wrap.remove(); document.removeEventListener('keydown', esc, true); wrap.onend?.(); }
    document.addEventListener('keydown', esc, true); document.body.append(wrap); wrap.close = close; return wrap;
  }

  // a sign-in that needs its code: asks for it, then answers what the sign-in would have answered
  function ask(first) {
    return new Promise((resolve, reject) => {
      const c = codeInput(), msg = say(), b = el('button.btn.primary', { type: 'button' }, icon('lock'), 'Sign in');
      let done = false;
      const box = modal('Two-step sign-in',
        el('p', { text: (first.name ? first.name + ', type' : 'Type') + ' the 6-digit code from your authenticator app.' }),
        c, el('div.row', b), msg,
        el('small.muted', { text: 'Lost your phone? Type one of your backup codes instead (like ABCDE-FGHJK).' }));
      box.onend = () => { if (!done) reject(Object.assign(new Error('Sign-in cancelled.'), { cancelled: true })); };
      b.onclick = async () => {
        if (b.disabled) return; const v = c.value.trim(); if (!v) { c.focus(); return; }
        b.disabled = true; msg.textContent = '';
        try { const r = await api('/auth/2fa', { method: 'POST', body: { challenge: first.challenge, code: v } }); done = true; box.close(); resolve(r); }
        catch (e) { msg.textContent = e.message; c.select(); if (e.status === 410 || /start the sign-in again/i.test(e.message)) { done = true; box.close(); reject(e); } }
        b.disabled = false;
      };
      c.addEventListener('keydown', e => { if (e.key === 'Enter') b.click(); });
      c.addEventListener('input', () => { if (/^\d{6}$/.test(c.value.trim())) b.click(); });   // six digits: goes by itself
      setTimeout(() => c.focus(), 50);
    });
  }

  // the backup codes, shown once
  function showBackup(codes, then) {
    const text = 'Koru backup codes (each works once)\n\n' + codes.join('\n') + '\n';
    const copy = () => navigator.clipboard?.writeText(text).then(() => K.toast('Backup codes copied', 'ok'), () => {});
    const save = () => { const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: 'koru-backup-codes.txt' }); document.body.append(a); a.click(); a.remove(); };
    const box = modal('Your backup codes',
      el('p', { text: 'If you lose your phone, each of these signs you in once instead of a code. Keep them somewhere safe, not on this device only. They won\'t be shown again.' }),
      el('div.tf-backup', codes.map(x => el('code', { text: x }))),
      el('div.row', el('button.btn', { type: 'button', onclick: copy }, icon('copy'), 'Copy'), el('button.btn', { type: 'button', onclick: save }, icon('download'), 'Save as a file'), el('button.btn.primary', { type: 'button', onclick: () => box.close() }, icon('check'), 'I saved them')));
    box.onend = then;
  }

  // turning it on: the key for the app, then a code from it
  async function setup(after) {
    let s; try { s = await api('/me/2fa/setup', { method: 'POST', body: {} }); } catch (e) { K.toast(e.message, 'error'); return; }
    const c = codeInput(), msg = say(), b = el('button.btn.primary', { type: 'button' }, icon('check'), 'Turn on');
    const phone = K.info?.platform === 'android';
    const box = modal('Turn on two-step sign-in',
      el('ol.tf-steps',
        el('li', { text: 'Install an authenticator app on your phone, if you don\'t have one: Google Authenticator, Microsoft Authenticator, 2FAS or Aegis.' }),
        el('li', el('span', { text: phone ? 'Tap below to add Koru to it, or add a key by hand and type this one:' : 'In the app, choose to add an account by entering a setup key (time-based), and type this key:' }),
          el('div.tf-key', el('code', { text: s.secret }), el('button.btn.small', { type: 'button', onclick: () => navigator.clipboard?.writeText(s.secret.replace(/ /g, '')).then(() => K.toast('Key copied', 'ok'), () => {}) }, icon('copy'), 'Copy')),
          phone ? el('button.btn.small', { type: 'button', onclick: () => openLink(s.uri) }, icon('external'), 'Add to my authenticator app') : null),
        el('li', el('span', { text: 'Type the 6-digit code the app shows for Koru:' }), c)),
      el('div.row', b), msg,
      el('small.muted', { text: 'The key is like a password: don\'t share it or show it on stream.' }));
    b.onclick = async () => {
      if (b.disabled) return; if (!/^\d{6}$/.test(c.value.replace(/\s/g, ''))) { c.focus(); msg.textContent = 'Type the 6 digits from the app.'; return; }
      b.disabled = true; msg.textContent = '';
      try { const r = await api('/me/2fa/on', { method: 'POST', body: { code: c.value.replace(/\s/g, '') } }); setState({ on: true, backupLeft: r.backup.length }); box.close(); K.toast('Two-step sign-in is on', 'ok'); showBackup(r.backup, after); }
      catch (e) { msg.textContent = e.message; c.select(); }
      b.disabled = false;
    };
    c.addEventListener('keydown', e => { if (e.key === 'Enter') b.click(); });
  }
  // turning it off, or new backup codes: a code first
  function withCode(title, text, go, label) {
    const c = codeInput(), msg = say(), b = el('button.btn.primary', { type: 'button' }, icon('check'), label);
    const box = modal(title, el('p', { text }), c, el('div.row', b), msg);
    b.onclick = async () => { if (b.disabled) return; if (!c.value.trim()) { c.focus(); return; } b.disabled = true; msg.textContent = ''; try { await go(c.value.trim(), box); } catch (e) { msg.textContent = e.message; c.select(); } b.disabled = false; };
    c.addEventListener('keydown', e => { if (e.key === 'Enter') b.click(); });
    setTimeout(() => c.focus(), 50);
  }

  // the account card's part
  function box(repaint = () => {}) {
    const st = state();
    if (!st.on) return el('details.acct-team.tf-card', el('summary.muted', { text: 'Two-step sign-in: off' }),
      el('small.muted', { text: 'Ask for a code from an app on your phone each time you sign in on a new device, so a stolen password or Google/GitHub account can\'t open your Koru account (or your Koins).' }),
      el('div.row', el('button.btn', { type: 'button', onclick: () => setup(repaint) }, icon('lock'), 'Turn on two-step sign-in')));
    return el('details.acct-team.tf-card', el('summary', el('span.tf-on', icon('check')), el('span', { text: 'Two-step sign-in: on' })),
      el('small.muted', { text: `Signing in on a new device asks for a code from your authenticator app. Backup codes left: ${st.backupLeft ?? '?'}.` }),
      el('div.row',
        el('button.btn.small', { type: 'button', onclick: () => withCode('New backup codes', 'Type a code from your app (or a backup code). Your old backup codes stop working.', async (code, bx) => { const r = await api('/me/2fa/backup', { method: 'POST', body: { code } }); setState({ on: true, backupLeft: r.backup.length }); bx.close(); showBackup(r.backup, repaint); }, 'Make new codes') }, icon('refresh'), 'New backup codes'),
        el('button.btn.small', { type: 'button', onclick: () => withCode('Turn off two-step sign-in', 'Type a code from your app (or a backup code). After this, your password or Google/GitHub alone signs you in again.', async (code, bx) => { await api('/me/2fa/off', { method: 'POST', body: { code } }); setState({ on: false }); bx.close(); K.toast('Two-step sign-in is off'); repaint(); }, 'Turn off') }, icon('x'), 'Turn off')));
  }
  K.twofa = { ask, box };
})();
