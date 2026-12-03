// "What's new": after Koru updates, a small card shows the new version's notes for a little while, then goes away by itself.
// The notes are the release's own notes on GitHub (the bullet points), so every release brings its own without extra work.
// Nothing shows on a fresh install, in the hidden test windows, or twice for the same version.
'use strict';
(function () {
  const { el, icon } = K, REPOS = ['Koru-reader/koru', 'chiazorbryan-crypto/koru'], SHOW_MS = 20000;
  const clean = s => String(s).replace(/\*\*(.*?)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/^[-*]\s+/, '').trim();
  // the release's bullet points, at most six, or null
  async function notes(v) {
    for (const repo of REPOS) {
      try {
        const r = await fetch(`https://api.github.com/repos/${repo}/releases/tags/v${v}`, { headers: { Accept: 'application/vnd.github+json' } });
        if (!r.ok) continue;
        const body = String((await r.json()).body || ''), points = body.split(/\r?\n/).filter(l => /^\s*[-*]\s+\S/.test(l)).map(clean).filter(Boolean);
        return { points: points.slice(0, 6), more: points.length > 6, url: `https://github.com/${repo}/releases/tag/v${v}` };
      } catch {}
    }
    return null;
  }
  function card(v, n) {
    document.querySelector('.wn-card')?.remove();
    let left = SHOW_MS, last = Date.now(), held = false;
    const bar = el('i'), close = () => { clearInterval(t); c.classList.remove('on'); setTimeout(() => c.remove(), 400); };
    const open = url => K.native?.() ? K.api.post('/k/open-external', { url }).catch(() => window.open(url, '_blank')) : window.open(url, '_blank');
    const c = el('div.wn-card.glass', { role: 'status', 'aria-live': 'polite', onmouseenter: () => { held = true; }, onmouseleave: () => { held = false; last = Date.now(); }, onfocusin: () => { held = true; } },
      el('div.wn-head', icon('sparkle'), el('b', { text: `What's new in Koru ${v}` }), el('button.btn.icon.small', { type: 'button', title: 'Close', 'aria-label': 'Close', onclick: close }, icon('x'))),
      n?.points?.length ? el('ul', n.points.map(p => el('li', { text: p }))) : el('p.muted', { text: 'Koru was updated.' }),
      n?.url ? el('button.wn-more', { type: 'button', onclick: () => open(n.url) }, n.more ? 'See everything that\'s new' : 'Release notes') : null,
      el('div.wn-bar', bar));
    document.body.append(c);
    requestAnimationFrame(() => c.classList.add('on'));
    // goes away by itself; waits while you point at it or read it with the keyboard
    const t = setInterval(() => { const now = Date.now(); if (!held) left -= now - last; last = now; bar.style.width = Math.max(0, left / SHOW_MS * 100) + '%'; if (left <= 0) close(); }, 100);
    return c;
  }
  async function start() {
    for (let i = 0; i < 60 && !K.info?.version; i++) await new Promise(r => setTimeout(r, 500));
    const v = K.info?.version, s = K.data?.settings; if (!v || !s || K.info.test) return;
    const seen = s.seenVersion; if (seen === v) return;
    s.seenVersion = v; K.save('settings');
    if (!seen) return;   // a fresh install: nothing new to tell
    await new Promise(r => setTimeout(r, 2500));   // after the window has settled
    card(v, await notes(v));
  }
  K.whatsNew = { show: async v => card(v || K.info?.version, await notes(v || K.info?.version)), start };
  setTimeout(start, 1500);
})();
