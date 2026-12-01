// Discord status (Settings → Windows → Discord): what you're reading and which chapter, on your Discord profile.
// Off until you turn it on, and never while incognito is on. Koru passes it to the Discord app on this PC (electron/discord.js).
'use strict';
(function () {
  const { el, icon } = K, S = () => K.data.settings.discord || {};
  const on = () => K.info?.platform === 'desktop' && S().on === true && !K.incognito?.();
  let sent = 'null', key = '', since = 0, last = null;
  const send = show => { const j = JSON.stringify(show); if (j === sent) return; sent = j; fetch('/k/discord', { method: 'POST', body: JSON.stringify({ show }) }).then(r => r.json()).then(s => { last = s; }, () => { sent = ''; }); };
  // the chapter on screen right now (continuous reading changes the address as you go)
  function reading() {
    const m = location.hash.match(/^#\/read\/([^/]+)\/([^/]+)\/([^/?]+)/); if (!m) return null;
    const [p, slug, ch] = m.slice(1).map(decodeURIComponent), h = K.data.history[K.key(p, slug)]; if (!h) return null;
    return { p, slug, ch, h: h.chapterSlug === ch ? h : { ...h, chapterName: '' } };
  }
  K.discordShow = function (r, set = S()) {   // what would be shown (tested)
    if (!r) return null;
    const { h } = r, pages = set.pages !== false && h.chapterName && h.total > 1 && h.page >= 0 ? ` · page ${Math.min(h.page + 1, h.total)} of ${h.total}` : '';
    return { details: h.title, state: (h.chapterName || 'Reading') + pages, start: since, image: set.cover === false ? '' : h.cover || '', button: set.button !== false };
  };
  function tick() {
    const r = on() ? reading() : null;
    if (!r) { key = ''; if (sent !== 'null') send(null); return; }
    const k = r.p + '/' + r.slug; if (k !== key) { key = k; since = Date.now(); }
    send(K.discordShow(r));
  }
  setInterval(tick, 6000);
  window.addEventListener('hashchange', () => setTimeout(tick, 800));
  (K.settingsExtras ||= []).push(() => {
    if (K.info?.platform !== 'desktop') return null;
    const set = (k, v) => { K.data.settings.discord = { ...S(), [k]: v }; K.save('settings'); sent = ''; tick(); };
    const tg = (label, k, sub, v) => { const t = el('button.toggle' + (v ? '.on' : ''), { role: 'switch', 'aria-checked': String(v), 'aria-label': label }); t.onclick = () => { const n = !t.classList.contains('on'); t.classList.toggle('on', n); t.setAttribute('aria-checked', String(n)); set(k, n); setTimeout(state, 1500); }; return el('div.ctl', el('div.lab', label, sub ? el('small', { text: sub }) : null), t); };
    const line = el('small.muted'), state = () => fetch('/k/discord').then(r => r.json()).then(s => { last = s; line.textContent = !s.setUp ? s.why : s.showing ? 'Showing on Discord now.' : S().on ? s.why || 'Shows when you open a chapter.' : ''; }, () => {});
    state();
    return el('section.panel.glass', el('h3', icon('chat'), 'Discord'),
      el('p', { text: 'Show what you\'re reading on your Discord profile. Friends see the title and chapter. Never while incognito is on.' }),
      tg('Show what I\'m reading', 'on', 'Discord must be open on this PC', S().on === true), tg('Show the cover', 'cover', '', S().cover !== false), tg('Show the page number', 'pages', '', S().pages !== false), tg('Show the "Get Koru" button', 'button', '', S().button !== false), line);
  });
})();
