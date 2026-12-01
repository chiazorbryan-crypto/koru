// Koru Studio: Discord status. Off until you turn it on, and titles of your works stay hidden unless you choose to show them.
'use strict';
(function () {
  const { el } = K, S = () => K.data.settings.discord || {}, since = Date.now();
  let sent = 'null';
  const send = show => { const j = JSON.stringify(show); if (j === sent) return; sent = j; fetch('/k/discord', { method: 'POST', body: JSON.stringify({ show }) }).catch(() => { sent = ''; }); };
  const DOING = { details: 'Writing the details', chapters: 'Working on chapters', rights: 'Sorting out rights', submit: 'Getting ready to submit' };
  // what would be shown (tested): a work's title only if you turned titles on
  ST.discordShow = function (hash, title, set = S()) {
    const p = hash.replace(/^#\/?/, '').split('/'), work = p[0] === 'works' && p[1] && p[1] !== 'new';
    if (p[0] === 'staff') return { details: 'Using Koru Studio', state: 'In Koru Studio', start: since, button: set.button !== false };   // nothing about the team's work
    return { details: work && set.titles === true && title ? title : 'Making a comic', state: work ? DOING[p[2] || 'details'] || 'In Koru Studio' : p[0] === 'works' && p[1] === 'new' ? 'Starting a new work' : 'In Koru Studio', start: since, button: set.button !== false };
  };
  const mine = () => !document.querySelector('.view:not(.leave) .staff-view');   // never someone else's work
  const tick = () => { if (!ST.inApp) return; if (S().on !== true || !ST.token() || !ST.me) { if (sent !== 'null') send(null); return; } send(ST.discordShow(location.hash, mine() ? document.querySelector('.view:not(.leave) h1')?.textContent || '' : '')); };
  setInterval(tick, 6000);
  ST.discordPanel = function () {
    if (!ST.inApp) return null;
    const set = (k, v) => { K.data.settings.discord = { ...S(), [k]: v }; K.save('settings'); sent = ''; tick(); setTimeout(state, 1500); };
    const line = el('small.muted'), state = () => fetch('/k/discord').then(r => r.json()).then(s => { line.textContent = !s.setUp ? s.why : s.showing ? 'Showing on Discord now.' : S().on ? s.why || '' : ''; }, () => {});
    state();
    const t = K.setUI.toggle;
    return K.setUI.panel('chat', 'Discord', 'Show on your Discord profile that you\'re making a comic.', t('Show what I\'m doing', S().on === true, v => set('on', v), 'Discord must be open on this PC'), t('Show the title of my work', S().titles === true, v => set('titles', v), 'Off: it only says "Making a comic"'), t('Show the "Get Koru" button', S().button !== false, v => set('button', v)), line);
  };
})();
