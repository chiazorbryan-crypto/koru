// Koru Studio: your linked Koru account. Reader and Studio share one account, so this shows who you are in both,
// what's saved to it and from where. The server only says which kinds of things a device saves, never what's in them.
'use strict';
(function () {
  const { el, icon } = K;
  const face = u => { const b = el('span.acc-face', (u.name || u.login || '?')[0].toUpperCase()); if (u.avatar) { const i = el('img', { src: u.avatar, alt: '', referrerPolicy: 'no-referrer' }); i.onload = () => b.replaceChildren(i); } return b; };
  ST.face = face;
  const KINDS = [['look', 'palette', 'Themes and looks', 'Between Studio and Reader, both ways.'], ['library', 'book', 'Library and history', 'Saved by Koru Reader. Studio can\'t open it.'], ['streaks', 'chart', 'Streaks and stats', 'Saved by Koru Reader.'], ['sources', 'folder', 'Your sources', 'Saved by Koru Reader.']];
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

  ST.accountPanels = async function (redraw) {
    let a; try { a = await ST.get('/account'); } catch (e) { return [K.setUI.panel('users', 'Your Koru account', '', el('p.err', { text: 'Couldn\'t load your account: ' + e.message }), el('div.row', ST.act('Try again', redraw)))]; }
    const { sessions = [] } = await ST.api('/me/sessions').catch(() => ({}));
    const reader = a.devices.filter(d => !d.studio);
    const row = ([k, ic, name, sub]) => {
      const from = a.devices.filter(d => d.has[k]), last = Math.max(0, ...from.map(d => d.at));
      return el('li', icon(ic), el('span.grow', el('b', { text: name }), el('small.muted', { text: sub })), el('span.fine.muted', { text: from.length ? 'saved ' + ago(last) : 'nothing saved yet' }), ST.tag(from.length ? ['Linked', 'ok'] : ['Waiting', '']));
    };
    return [
      K.setUI.panel('users', 'Your Koru account', '',
        el('div.acc-me', face(a.user), el('div.grow', el('b', { text: a.user.name }), el('div.muted', { text: `@${a.user.login} · signed in with GitHub` })), ST.tag(reader.length ? ['Linked with Koru Reader', 'ok'] : ['Koru Reader not linked yet', 'warn'])),
        ST.nameForm(a.user, redraw),
        el('div.row', ST.act('Sign out', async () => { await ST.api('/auth/signout', { method: 'POST' }); ST.setToken(null); ST.me = null; ST.render(); }))),
      K.setUI.panel('refresh', 'What\'s linked', reader.length ? 'Reader and Studio use this one account.' : 'An account made in Studio is already a Koru account. In Koru Reader, sign in with the same GitHub account (Settings → Library & sync) and these link by themselves.',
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
