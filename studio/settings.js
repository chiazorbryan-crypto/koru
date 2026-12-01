// Koru Studio settings: the Reader's whole Appearance section (the same file), plus Studio's own options.
'use strict';
(function () {
  const { el, icon } = K, { toggle, select, panel, organize } = K.setUI;
  const SECTIONS = [
    { id: 'look', name: 'Appearance', ic: 'palette', sub: 'Style, colours, glass, wallpaper, motion and the sidebar. The same as in Koru Reader.', has: ['Style', 'Looks', 'Colours', 'Gradients', 'Wallpaper', 'Glass', 'Glow', 'Motion', 'Shape and text', 'Sidebar'] },
    { id: 'account', name: 'Account & sync', ic: 'users', sub: 'One account for Koru Reader and Studio: your name, what\'s linked and where you\'re signed in.', has: ['Your Koru account', 'Koru team', 'What\'s linked', 'Devices that save here', 'Look sync', 'Signed-in devices'] },
    { id: 'studio', name: 'Studio', ic: 'pencil', sub: 'How Studio opens and warns you.', rest: true, has: ['Working in Studio', 'Uploads', 'Discord'] },
    { id: 'notify', name: 'Notifications', ic: 'chat', sub: 'What Koru tells you about.', has: ['Notifications'] },
    { id: 'speed', name: 'Performance', ic: 'chart', sub: 'Graphics and smoothness.', has: ['Graphics'] },
    { id: 'about', name: 'About', ic: 'sparkle', sub: 'This version of Studio.', has: ['About'] }
  ];
  const s = () => K.data.settings, keep = (k, v) => { s()[k] = v; K.save('settings'); };

  ST.pages.settings = async () => {
    const prefs = await ST.api('/me/notification-prefs').catch(() => null);
    let account = [];
    const reload = async () => { account = await ST.accountPanels(() => reload()); draw(); };
    const body = el('div');
    const draw = () => { const v = body.closest('.view'), y = v?.scrollTop; body.replaceChildren(build()); if (y) v.scrollTop = y; };
    function build() {
      const p = K.lookPanels(draw).filter(x => x instanceof Node);
      // the fox and its celebrations live in the Reader
      for (const x of p) for (const c of x.querySelectorAll('.ctl')) if (c.querySelector('.lab')?.firstChild?.textContent === 'Lively fox and celebrations') c.remove();
      p.push(...account, panel('palette', 'Look sync', 'Your look and saved looks follow you between Studio and Reader. Layout, sizes and wallpaper stay on each device.',
        toggle('Sync my look', s().syncLook !== false, async v => { keep('syncLook', v); if (v) await ST.look.sync(true); await reload(); })),
      panel('pencil', 'Working in Studio', '',
        select('Open Studio on', [['overview', 'Overview'], ['dashboard', 'Dashboard'], ['works', 'My works'], ['submissions', 'Submissions']], s().studioStart || 'overview', v => keep('studioStart', v)),
        toggle('Warn before leaving unsaved changes', s().studioWarn !== false, v => keep('studioWarn', v)),
        toggle('Hide sections that aren\'t built yet', !!s().studioHideSoon, v => { keep('studioHideSoon', v); ST.paintNav(); })),
      panel('upload', 'Uploads', '', toggle('Sort pages by file name', s().studioSort !== false, v => keep('studioSort', v), 'Off: in the order you picked them')),
      panel('chat', 'Notifications', '', prefs ? [['studio', 'Submissions, publishing and contract drafts'], ['report', 'Reports']].map(([k, t]) => toggle(t, prefs.prefs?.[k] !== false, async v => { const q = { ...(prefs.prefs || {}), [k]: v }; try { const r = await ST.api('/me/notification-prefs', { method: 'PUT', body: q }); prefs.prefs = r.prefs || q; } catch (e) { K.toast('Not saved: ' + e.message, 'error'); draw(); } })) : el('p.muted', { text: 'Couldn\'t load these just now.' })),
      ST.discordPanel(),
      panel('chart', 'Graphics', 'Light mode keeps your colours and skips the heaviest effects.', select('Light mode', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], K.liteSetting(), v => K.setLite(v))),
      panel('sparkle', 'About', '', el('div.row', { style: { gap: '14px' } }, el('div.side-logo', { style: { margin: 0 } }, K.fox()), el('div', el('b', { text: 'Koru Studio' }), el('div.muted', { text: 'Test version, connected to the test server. Nothing here is live, signed or paid.' })))));
      return organize(p.filter(Boolean), SECTIONS, 'koru-studio-section');
    }
    await reload();
    return [ST.ui.head('Settings', 'Make Studio yours. Every change shows up right away.'), body];
  };
})();
