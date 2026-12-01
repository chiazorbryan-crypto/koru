// Settings → About, and updates: the version, checking, downloading by itself and asking to restart (as in Koru Reader).
'use strict';
(function () {
  const { el, icon } = K, s = () => K.data.settings, call = async (p, post) => { const r = await fetch('/k/app-update' + p, post ? { method: 'POST' } : {}), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Update error'); return j; };
  const on = () => s().studioAutoUpdate !== false, live = () => ST.server === ST.LIVE; let asked = '', busy = false;
  const HELP = 'clippilot.support@gmail.com';   // the address on the website
  // everything that's on its way to disk first, then the installer
  async function install() {
    if (ST.dirty) { try { await FORGE?.flush?.(); } catch {} }
    try { await FORGE.cloud.finish(); } catch {}
    if (ST.dirty) { K.toast('Save your changes first, then restart.', 'error'); return; }
    try { await call('/install', true); K.toast('Installing. Studio opens again by itself.', 'ok'); } catch (e) { K.toast(e.message, 'error'); }
  }
  function card(v) {
    if (asked === v || document.querySelector('.upd-ready')) return; asked = v;
    const c = el('div.upd-ready.glass.on', { role: 'status' }, el('div.upd-ready-t', el('b', { text: 'Koru Studio ' + v + ' is ready' }), el('small.muted', { text: 'Restart to use it. Later installs it when you close Studio.' })), el('div.row', el('button.btn.small.primary', { type: 'button', onclick: () => { c.remove(); install(); } }, 'Restart now'), el('button.btn.small', { type: 'button', onclick: async () => { c.remove(); await call('/on-quit', true).catch(() => {}); } }, 'Later'))); document.body.append(c);
  }
  async function get(progress = () => {}) {
    await call('/download', true);
    for (;;) { const j = await call('/status'); if (j.state === 'ready') return j; if (j.state === 'failed') throw new Error(j.error); if (j.state !== 'downloading') return null; progress(j.total ? Math.round(j.done / j.total * 100) : 0); await new Promise(r => setTimeout(r, 700)); }
  }
  async function auto() { if (!ST.inApp || !on() || busy) return; busy = true; try { const u = await call('/check'); if (u.newer && u.canInstall) { const j = await get(); if (j) card(j.version); } } catch {} finally { busy = false; } }
  if (ST.inApp) { setTimeout(auto, 15000); setInterval(auto, 6 * 3600e3); }

  ST.aboutPanel = () => {
    const box = el('div.updbox'), name = el('b', { text: 'Koru Studio' });
    async function paint(force) {
      if (!ST.inApp) { box.remove(); return; } box.replaceChildren(el('span.muted', { text: 'Checking for updates…' }));
      try {
        const u = await call('/check' + (force ? '?force=1' : '')); name.textContent = 'Koru Studio ' + u.current;
        if (!u.newer) { box.replaceChildren(el('span.muted', { text: 'You have the newest Koru Studio (' + u.current + ').' }), el('button.btn.small', { type: 'button', onclick: () => paint(true) }, icon('refresh'), 'Check again')); return; }
        const b = el('button.btn.small.primary', { type: 'button', onclick: async () => { b.disabled = true; try { const j = await get(p => { b.textContent = 'Downloading ' + p + '%'; }); if (j) await install(); } catch (e) { K.toast(e.message, 'error'); } b.disabled = false; b.textContent = 'Update now'; } }, 'Update now');
        box.replaceChildren(el('div', el('b', { text: u.name + ' is out' }), el('div.muted', { style: { fontSize: '.82em' }, text: 'About ' + Math.round(u.size / 1048576) + ' MB. Studio restarts by itself; your projects and settings stay.' })), u.canInstall ? b : el('span.muted', { text: 'Install it from the Releases page.' }));
      } catch (e) { box.replaceChildren(el('span.muted', { text: e.message }), el('button.btn.small', { type: 'button', onclick: () => paint(true) }, icon('refresh'), 'Try again')); }
    }
    paint();
    const r = ST.me?.room, mb = n => n >= 1e9 ? (n / 1e9).toFixed(1).replace(/\.0$/, '') + ' GB' : Math.round(n / 1e6) + ' MB';
    return K.setUI.panel('sparkle', 'About', '', el('div.row', { style: { gap: '14px' } }, el('div.side-logo', { style: { margin: 0 } }, K.fox()), el('div', name, el('div.muted', { text: 'Make comics, keep your rights on record and publish them in Koru Reader.' }))), box,
      ST.inApp ? K.setUI.toggle('Download updates by itself', on(), v => { s().studioAutoUpdate = v; K.save('settings'); if (v) auto(); }, 'New versions download quietly, then Studio asks you to restart. Later installs it when you close Studio.') : null,
      r ? el('p.muted', { style: { fontSize: '.85em', marginTop: '12px' }, text: `You use ${mb(r.used)} of ${mb(r.max)} on Koru's server. ${FORGE.cloud.on() ? 'Forge projects in the cloud count too.' : 'Forge projects stay on this PC and don\'t count.'}` }) : null,
      el('p.muted', { style: { fontSize: '.85em', marginTop: '12px' }, text: 'Payments, payouts and signed contracts aren\'t open yet.' + (live() ? '' : ' This Studio uses the test server.') }),
      el('div.row', { style: { marginTop: '12px', flexWrap: 'wrap' } }, el('a.btn.small', { href: ST.SITE + 'terms.html', target: '_blank', rel: 'noopener', text: 'Terms' }), el('a.btn.small', { href: ST.SITE + 'privacy.html', target: '_blank', rel: 'noopener', text: 'Privacy' }),
        el('button.btn.small', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(HELP); K.toast('Copied ' + HELP, 'ok'); } catch { K.toast(HELP, 'ok'); } } }, 'Report a problem')),
      el('p.muted.fine', { text: 'Problems, stolen work or a work to take down: write to ' + HELP + '.' }),
      el('p', { style: { fontSize: '.85em', marginTop: '10px', fontWeight: 600, opacity: .8 }, text: 'Made by B0nX' }));
  };
})();
