// Koru Studio settings: the Reader's whole Appearance section (the same file), plus Studio's own options.
'use strict';
(function () {
  const { el, icon } = K, { toggle, select, panel, organize } = K.setUI;
  const SECTIONS = [
    { id: 'look', name: 'Appearance', ic: 'palette', sub: 'Style, colours, glass, wallpaper, motion and the sidebar. The same as in Koru Reader.', has: ['Style', 'Looks', 'Colours', 'Gradients', 'Wallpaper', 'Glass', 'Glow', 'Motion', 'Shape and text', 'Sidebar'] },
    { id: 'account', name: 'Account & sync', ic: 'users', sub: 'One account for Koru Reader and Studio: your name, what\'s linked and where you\'re signed in.', has: ['Your Koru account', 'Koru team', 'What\'s linked', 'Devices that save here', 'Look sync', 'Signed-in devices'] },
    { id: 'workspace', name: 'Workspace preferences', ic: 'users', sub: 'Your Team and Creator Workspaces.', has: ['Workspace preferences'], team: true },
    { id: 'studio', name: 'Studio', ic: 'pencil', sub: 'How Studio opens and warns you.', rest: true, has: ['Working in Studio', 'Forge', 'Uploads', 'Discord'] },
    { id: 'notify', name: 'Notifications', ic: 'chat', sub: 'What Koru tells you about.', has: ['Notifications'] },
    { id: 'speed', name: 'Performance', ic: 'chart', sub: 'Graphics and smoothness.', has: ['Graphics'] },
    { id: 'about', name: 'About', ic: 'sparkle', sub: 'Your version and updates.', has: ['About'] }
  ];
  const s = () => K.data.settings, keep = (k, v) => { s()[k] = v; K.save('settings'); };

  ST.pages.settings = async () => {
    // Opens at once with what's on this computer; the account and notification parts come from the server together and fill in
    let prefs = null, account = [panel('users', 'Your Koru account', '', el('p.muted', { text: 'Loading your account…' }))];
    const reload = async () => { account = await ST.accountPanels(() => reload()); draw(); };
    const body = el('div');
    const draw = () => { const v = body.closest('.view'), y = v?.scrollTop; body.replaceChildren(build()); if (y) v.scrollTop = y; };
    function build() {
      const creator = ST.me.workspaces?.creator !== false;
      const p = K.lookPanels(draw).filter(x => x instanceof Node);
      // the fox and its celebrations live in the Reader
      for (const x of p) for (const c of x.querySelectorAll('.ctl')) if (c.querySelector('.lab')?.firstChild?.textContent === 'Lively fox and celebrations') c.remove();
      p.push(...account, panel('palette', 'Look sync', 'Your look and saved looks follow you between Studio and Reader. Layout, sizes and wallpaper stay on each device.',
        toggle('Sync my look', s().syncLook !== false, async v => { keep('syncLook', v); if (v) await ST.look.sync(true); await reload(); })),
      ST.workspacePanel(),
      panel('pencil', 'Working in Studio', '',
        !creator || ST.me.workspaces?.team ? null : select('Open Studio on', [['overview', 'Overview'], ['dashboard', 'Dashboard'], ['works', 'My works'], ['submissions', 'Submissions']], s().studioStart || 'overview', v => keep('studioStart', v)),
        toggle('Warn before leaving unsaved changes', s().studioWarn !== false, v => keep('studioWarn', v)),
        !creator ? null : toggle('Hide locked sections', !!s().studioHideSoon, v => { keep('studioHideSoon', v); ST.paintNav(); })),
      !creator ? null : panel('pencil', 'Forge', '', toggle('Save my projects to the cloud', s().forgeCloud !== false, v => { keep('forgeCloud', v); if (v) FORGE.cloud.refresh().catch(() => {}); }, 'Private, only you can open them. They count towards your room on Koru\'s server.')),
      !creator ? null : panel('upload', 'Uploads', '', toggle('Sort pages by file name', s().studioSort !== false, v => keep('studioSort', v), 'Off: in the order you picked them')),
      panel('chat', 'Notifications', '', prefs ? [['studio', 'Submissions, publishing and contract drafts'], ['report', 'Reports']].map(([k, t]) => toggle(t, prefs.prefs?.[k] !== false, async v => { const q = { ...(prefs.prefs || {}), [k]: v }; try { const r = await ST.api('/me/notification-prefs', { method: 'PUT', body: q }); prefs.prefs = r.prefs || q; } catch (e) { K.toast('Not saved: ' + e.message, 'error'); draw(); } })) : el('p.muted', { text: prefs === false ? 'Couldn\'t load these just now.' : 'Loading…' })),
      creator ? ST.discordPanel() : null,
      panel('chart', 'Graphics', 'Light mode keeps your colours and skips the heaviest effects.', select('Light mode', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], K.liteSetting(), v => K.setLite(v))),
      ST.aboutPanel());
      return organize(p.filter(Boolean), SECTIONS.filter(x => !x.team || ST.me.workspaces?.team), 'koru-studio-section');
    }
    draw();
    ST.api('/me/notification-prefs').then(r => { prefs = r; draw(); }, () => { prefs = false; draw(); });
    reload();
    return [ST.ui.head('Settings', 'Make Studio yours. Every change shows up right away.'), body];
  };
})();
