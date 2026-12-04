// Koru Studio: your linked Koru account. Reader and Studio share one account, so this shows who you are in both,
// what's saved to it and from where. The server only says which kinds of things a device saves, never what's in them.
'use strict';
(function () {
  const { el, icon } = K;
  const face = u => { const b = el('span.acc-face', (u.name || u.login || '?')[0].toUpperCase()); if (u.avatar) { const i = el('img', { src: u.avatar, alt: '', referrerPolicy: 'no-referrer' }); i.onload = () => b.replaceChildren(i); } return b; };
  ST.face = face;
  const KINDS = [['look', 'palette', 'Themes and looks', 'Between Studio and Reader, both ways.'], ['library', 'book', 'Library and history', 'Saved by Koru Reader. Studio can\'t open it.'], ['streaks', 'chart', 'Streaks and stats', 'Saved by Koru Reader.'], ['sources', 'folder', 'Your sources', 'Saved by Koru Reader.']];
  const signOut = async () => { await ST.api('/auth/signout', { method: 'POST' }).catch(() => {}); ST.forgetPics?.(); ST.me = null; ST.enter(null); ST.render(); };
  const kind = a => /^google\./.test(a.user.login) ? 'Google account' : a.user.id >= 905e9 ? 'Koru ID account' : a.github === false ? 'Team ID account' : 'GitHub account';
  const eye = i => { const b = el('button.pw-eye', { type: 'button', 'aria-label': 'Show password', title: 'Show password', onclick: e => { e.preventDefault(); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.replaceChildren(icon(show ? 'eyeoff' : 'eye')); b.title = b.ariaLabel = show ? 'Hide password' : 'Show password'; i.focus(); } }, icon('eye')); return el('span.pw-wrap', i, b); };   // the little eye: show or hide what's typed
  const passForm = (a, redraw) => {
    const has = a.password, pw = auto => el('input.txt', { type: 'password', maxLength: 200, autocomplete: auto, spellcheck: false }), cur = pw('current-password'), p = pw('new-password'), p2 = pw('new-password');
    const needCode = !has && !!(K.twofaState?.() || ST.twofa || {}).on, code = el('input.txt', { type: 'text', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 12 });
    return el('details.acc-pass', el('summary.muted', { text: has ? 'Change your password' : 'Sign in with your Koru ID too' }), ST.form([...(has ? [ST.field('Current password', eye(cur))] : []),
      ST.field(has ? 'New password' : 'Pick a password', eye(p), has ? 'Changing it signs out your other devices.' : 'Then you can sign in anywhere with your Koru ID and this password, without Google or GitHub.'), ST.field('The same password again', eye(p2)), ...(needCode ? [ST.field('Code from your authenticator app', code, 'Two-step sign-in is on, so adding a password needs its code too.')] : [])], async () => {
      if (p.value.length < 8) throw new Error('use at least 8 characters.');
      if (p.value !== p2.value) throw new Error('the two passwords are different.');
      if (needCode && !code.value.trim()) throw new Error('type the code from your authenticator app.');
      const r = await ST.api('/me/password', { method: 'POST', body: { password: p.value, current: has ? cur.value : undefined, code: needCode ? code.value.trim() : undefined } });
      setTimeout(redraw, 1500); return r.changed ? 'Changed. Your other devices were signed out.' : 'Set. You can now sign in with your Koru ID.';
    }, has ? 'Change password' : 'Set password'));
  };

  const ago = t => t ? K.ago(t) : 'not yet';

  // the name people see, the same in Reader, Chat and Studio
  ST.nameForm = function (user, done, label = 'Save name') {
    const i = el('input.txt', { type: 'text', value: user.name || user.login, maxLength: 32 });
    return ST.form([ST.field('Your name', i, 'The same in Koru Reader, Chat and Studio. Your pen name is separate, in Profile.')], async () => {
      if (!i.value.trim()) throw new Error('type a name.');
      const j = await ST.api('/me/name', { method: 'POST', body: { name: i.value.trim() } });
      ST.me.user = { ...ST.me.user, ...j.user, named: true }; ST.paintNav(); done?.(); return 'Saved';
    }, label);
  };

  // the Team ID: typed once, then this account is on the team in Studio and in Reader
  function teamPanel(a, redraw) {
    if (!a.team) return null;
    if (a.team.length || a.teamId) {
      const out = el('div');
      const change = a.teamId ? ST.ui.sure('Change my Team ID', async () => {
        const r = await ST.post('/team/change');
        out.replaceChildren(el('div.idnew', el('div.cap', { text: 'Your new Team ID. It\'s shown only once: save it somewhere safe.' }), el('div.code', { text: r.id }), el('div.row.mid', el('button.btn.primary', { type: 'button', onclick: () => navigator.clipboard?.writeText(r.id).then(() => K.toast('Copied', 'ok'), () => {}) }, icon('copy'), 'Copy'), el('button.btn', { type: 'button', onclick: redraw }, 'Done'))));
      }) : null;
      return K.setUI.panel('lock', 'Koru team', 'You\'re on the Koru team. It goes with your account, so it\'s the same in Reader and Studio.', el('div.row.roles', a.team.map(r => el('span.tag.acc', { title: ST.ROLE[r]?.[1] || '', text: ST.ROLE[r]?.[0] || r }))),
        a.teamId ? el('p.muted.fine', { text: `Your Team ID ends in ${a.teamId}. It signs you in to Studio and Reader, so keep it like a password. The lead who made it has seen it: change it once so only you know it. Changing it signs out your other devices that used the old one.` }) : null,
        el('div.row', ST.ui.link('#/staff', 'Open Team'), change), out);
    }
    const i = el('input.txt.mono', { type: 'password', placeholder: 'TEAM-XXXX-XXXX-XXXX-XXXX', maxLength: 40, spellcheck: false, autocomplete: 'off' });
    return K.setUI.panel('lock', 'Koru team', 'Only for people on the Koru team. A team lead gives you a Team ID. Pasting it here joins it to this account, and from then on it signs you in too.', ST.form([ST.field('Team ID', i, 'Keep it like a password.')], async () => {
      if (!i.value.trim()) throw new Error('type your Team ID.');
      await ST.post('/team/join', { id: i.value }); ST.me = null; ST.dirty = false; K.toast('Welcome to the Koru team', 'ok'); ST.render(); return 'Joined';
    }, 'Join the team'));
  }

  ST.accountPanels = async function (redraw) {
    const sess = ST.api('/me/sessions').catch(() => ({}));   // asked for at the same time as the account
    let a; try { a = await ST.get('/account'); } catch (e) { return [K.setUI.panel('users', 'Your Koru account', '', el('p.err', { text: 'The rest of your account didn\'t load: ' + e.message }), el('p', { text: `You're signed in as @${ST.me.user.login}.` }), el('div.row', ST.act('Try again', redraw), ST.act('Sign out', signOut)))]; }
    const { sessions = [] } = await sess;
    const reader = a.devices.filter(d => !d.studio);
    const row = ([k, ic, name, sub]) => {
      const from = a.devices.filter(d => d.has[k]), last = Math.max(0, ...from.map(d => d.at));
      return el('li', icon(ic), el('span.grow', el('b', { text: name }), el('small.muted', { text: sub })), el('span.fine.muted', { text: from.length ? 'saved ' + ago(last) : 'nothing saved yet' }), ST.tag(from.length ? ['Linked', 'ok'] : ['Waiting', '']));
    };
    return [
      K.setUI.panel('users', 'Your Koru account', '',
        el('div.acc-me', face(a.user), el('div.grow', el('b', { text: a.user.name }), el('div.muted', { text: `@${a.user.login} · ${kind(a)}` })), ST.tag(reader.length ? ['Linked with Koru Reader', 'ok'] : ['Koru Reader not linked yet', 'warn'])),
        a.koruId ? el('div.idline', el('div.grow', el('div.cap', { text: 'Koru ID' }), el('b.mono', { text: a.koruId }), el('small.muted', { text: 'The same in Reader and Studio. Safe to share: it isn\'t a password.' })), el('button.btn.small', { type: 'button', onclick: () => navigator.clipboard?.writeText(a.koruId).then(() => K.toast('Koru ID copied', 'ok'), () => {}) }, icon('copy'), 'Copy')) : null,
        a.koruId ? passForm(a, redraw) : null,
        (ST.twofa = a.twofa || { on: false }, K.twofa ? K.twofa.box(redraw) : null),
        ST.nameForm(a.user, redraw),
        el('div.row', ST.act('Sign out', signOut))),
      teamPanel(a, redraw),
      K.setUI.panel('refresh', 'What\'s linked', reader.length ? 'Reader and Studio use this one account.' : 'An account made in Studio is already a Koru account. In Koru Reader, sign in with the same ' + (kind(a) === 'Team ID account' ? 'Team ID' : kind(a) === 'Koru ID account' ? 'Koru ID and password' : kind(a)) + ' (Settings → Library & sync) and these link by themselves.',
        el('ul.list.acc-kinds', KINDS.map(row)),
        el('div.row', ST.act('Sync now', async () => { await ST.look.sync(true); redraw(); }), el('small.muted', { text: ST.look.state() }))),
      K.setUI.panel('folder', 'Devices that save here', '',
        a.devices.length ? el('ul.list', a.devices.map(d => el('li', el('span.grow', el('b', { text: d.name }), el('small.muted', { text: KINDS.filter(([k]) => d.has[k]).map(x => x[2]).join(', ') || 'Nothing yet' })), el('span.muted.fine', { text: ago(d.at) })))) : el('p.muted', { text: 'None yet.' })),
      K.setUI.panel('lock', 'Signed-in devices', `${sessions.length || 1} ${sessions.length === 1 ? 'device' : 'devices'} signed in to your account.`,
        el('ul.list', sessions.map(x => el('li', el('span.grow', { text: (x.label || 'Device') + (x.current ? ' (this one)' : '') }), el('span.muted.fine', { text: 'used ' + ST.when(x.last) }),
          x.current ? null : ST.ui.sure('Sign out', async () => { await ST.api('/me/sessions/' + x.id, { method: 'DELETE' }); K.toast('Signed out', 'ok'); redraw(); }, '.small')))),
        sessions.length > 1 ? el('div.row', ST.ui.sure('Sign out other devices', async () => { await ST.api('/me/sessions/others', { method: 'DELETE' }); K.toast('Other devices are signed out', 'ok'); redraw(); })) : null)
    ];
  };
})();
