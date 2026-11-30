// Koru Studio settings: the Reader's whole Appearance section (the same file), plus Studio's own options.
'use strict';
(function () {
  const { el, icon } = K, { toggle, select, panel, organize } = K.setUI;
  const SECTIONS = [
    { id: 'look', name: 'Appearance', ic: 'palette', sub: 'Style, colours, glass, wallpaper, motion and the sidebar. The same as in Koru Reader.', has: ['Style', 'Looks', 'Colours', 'Gradients', 'Wallpaper', 'Glass', 'Glow', 'Motion', 'Shape and text', 'Sidebar'] },
    { id: 'account', name: 'Account & sync', ic: 'users', sub: 'Your sign-in, your look on every device, and where you\'re signed in.', has: ['Your Koru account', 'Look sync', 'Signed-in devices'] },
    { id: 'studio', name: 'Studio', ic: 'pencil', sub: 'How Studio opens and warns you.', rest: true, has: ['Working in Studio', 'Uploads'] },
    { id: 'notify', name: 'Notifications', ic: 'chat', sub: 'What Koru tells you about.', has: ['Notifications'] },
    { id: 'speed', name: 'Performance', ic: 'chart', sub: 'Graphics and smoothness.', has: ['Graphics'] },
    { id: 'about', name: 'About', ic: 'sparkle', sub: 'This version of Studio.', has: ['About'] }
  ];
  const s = () => K.data.settings, keep = (k, v) => { s()[k] = v; K.save('settings'); };

  ST.pages.settings = async () => {
    const [{ sessions = [] }, prefs] = await Promise.all([ST.api('/me/sessions').catch(() => ({})), ST.api('/me/notification-prefs').catch(() => null)]);
    const body = el('div');
    const draw = () => { const v = body.closest('.view'), y = v?.scrollTop; body.replaceChildren(build()); if (y) v.scrollTop = y; };
    function build() {
      const p = K.lookPanels(draw).filter(x => x instanceof Node);
      // the fox and its celebrations live in the Reader
      for (const x of p) for (const c of x.querySelectorAll('.ctl')) if (c.querySelector('.lab')?.firstChild?.textContent === 'Lively fox and celebrations') c.remove();
      const sync = el('small.muted', { text: ST.look.state() });
      p.push(panel('users', 'Your Koru account', '', el('p', { text: `@${ST.me.user.login} through GitHub. The same account as Koru Reader. Studio can't see your library, history or chats.` }),
        el('div.row', ST.act('Sign out', async () => { await ST.api('/auth/signout', { method: 'POST' }); ST.setToken(null); ST.me = null; ST.render(); }))),
      panel('palette', 'Look sync', 'Your look and saved looks follow you between Studio and Reader. Layout, sizes and wallpaper stay on each device.',
        toggle('Sync my look', s().syncLook !== false, async v => { keep('syncLook', v); if (v) await ST.look.sync(true); draw(); }), el('div.row', ST.act('Sync now', async () => { await ST.look.sync(true); draw(); }), sync)),
      panel('lock', 'Signed-in devices', `${sessions.length || 1} ${sessions.length === 1 ? 'device' : 'devices'} signed in to your account.`,
        el('ul.list', sessions.map(x => el('li', el('span.grow', { text: (x.label || 'Device') + (x.current ? ' (this one)' : '') }), el('span.muted.fine', { text: 'used ' + ST.when(x.last) })))),
        el('div.row', ST.ui.sure('Sign out other devices', async () => { await ST.api('/me/sessions/others', { method: 'DELETE' }); K.toast('Other devices are signed out', 'ok'); ST.render(); }))),
      panel('pencil', 'Working in Studio', '',
        select('Open Studio on', [['overview', 'Overview'], ['works', 'My works'], ['submissions', 'Submissions']], s().studioStart || 'overview', v => keep('studioStart', v)),
        toggle('Warn before leaving unsaved changes', s().studioWarn !== false, v => keep('studioWarn', v)),
        toggle('Hide sections that aren\'t built yet', !!s().studioHideSoon, v => { keep('studioHideSoon', v); ST.paintNav(); })),
      panel('upload', 'Uploads', '', toggle('Sort pages by file name', s().studioSort !== false, v => keep('studioSort', v), 'Off: in the order you picked them')),
      panel('chat', 'Notifications', '', prefs ? [['studio', 'Submissions, publishing and contract drafts'], ['report', 'Reports']].map(([k, t]) => toggle(t, prefs.prefs?.[k] !== false, async v => { const q = { ...(prefs.prefs || {}), [k]: v }; try { const r = await ST.api('/me/notification-prefs', { method: 'PUT', body: q }); prefs.prefs = r.prefs || q; } catch (e) { K.toast('Not saved: ' + e.message, 'error'); draw(); } })) : el('p.muted', { text: 'Couldn\'t load these just now.' })),
      panel('chart', 'Graphics', 'Light mode keeps your colours and skips the heaviest effects.', select('Light mode', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], K.liteSetting(), v => K.setLite(v))),
      panel('sparkle', 'About', '', el('div.row', { style: { gap: '14px' } }, el('div.side-logo', { style: { margin: 0 } }, K.fox()), el('div', el('b', { text: 'Koru Studio' }), el('div.muted', { text: 'Test version, connected to the test server. Nothing here is live, signed or paid.' })))));
      return organize(p, SECTIONS, 'koru-studio-section');
    }
    draw();
    return [ST.ui.head('Settings', 'Make Studio yours. Every change shows up right away.'), body];
  };
})();
