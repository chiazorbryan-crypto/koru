// The song you're listening to, in the reader. Tap the page (the bars come up) and a small see-through chip shows the
// song and the artist for about 2.5 seconds, then fades; it comes back only on your next tap. Any app that plays:
// Spotify, YouTube Music, YouTube, Boomplay, Audiomack, a browser, Koru's own Music…
//  - Windows: through Windows' media controls (/k/media, the same as the sidebar's Now playing).
//  - Android: through the phone's media sessions (/k/media, KoruBackend), once you let Koru see what's playing
//    (Android calls it notification access). Koru only reads the song's name and artist; it never reads notifications.
// Settings → Reading → While you read → "Show the song when you tap the page".
'use strict';
(function () {
  const { el } = K;
  const html = document.documentElement;
  const on = () => K.native?.() && K.readerSettings?.().songChip !== false;
  const droid = () => K.info?.platform === 'android';
  let chip = null, hideT = 0, was = false, last = null, lastAt = 0, hinted = false;

  // what's playing now: Koru's own Music first, then the computer or phone (not Koru itself)
  async function song() {
    try { if (K.music?.available?.() && K.music.active() && K.music.playing()) { const c = K.music.cur(); if (c?.t) return { title: c.t, artist: c.a || '' }; } } catch {}
    if (last && Date.now() - lastAt < 1500) return last;
    let n = null;
    try { n = await K.api.get('/k/media'); } catch { return null; }
    lastAt = Date.now();
    if (droid() && n && n.access === false) { hint(); return last = null; }
    last = n?.on && n.title && n.playing !== false && !/koru|electron/i.test(String(n.app || '')) ? { title: String(n.title), artist: String(n.artist || '') } : null;
    return last;
  }
  // Android, once: how to switch it on
  function hint() {
    if (hinted) return; hinted = true;
    try { if (localStorage.getItem('koru-songchip-hint')) return; localStorage.setItem('koru-songchip-hint', '1'); } catch {}
    K.toast('To see your song here, allow it in Settings → Reading → Show the song when you tap the page.');
  }
  async function show() {
    if (!on()) return;
    const n = await song();
    if (!n || !document.body.classList.contains('rd-bars') || !html.classList.contains('reading')) return;
    if (!chip) chip = el('div.rd-song', { role: 'status', 'aria-live': 'polite' });
    chip.replaceChildren(el('i.rd-song-ic', { 'aria-hidden': 'true', text: '♪' }),
      el('div.rd-song-t', el('b', { text: n.title }), n.artist ? el('span', { text: n.artist }) : null));
    // just under the top bar where it comes to rest (it may still be sliding in: its transform is taken off)
    const bar = document.querySelector('.reader .rbar.top');
    let below = 0;
    if (bar) { const r = bar.getBoundingClientRect(); let dy = 0; try { dy = new DOMMatrix(getComputedStyle(bar).transform).m42 || 0; } catch {} below = r.bottom - dy; }
    chip.style.top = Math.round(Math.max(below, 0) + 10) + 'px';
    if (!chip.isConnected) document.body.append(chip);
    chip.classList.remove('in'); void chip.offsetWidth; chip.classList.add('in');
    clearTimeout(hideT); hideT = setTimeout(() => chip?.classList.remove('in'), 2600);
  }
  function hide() { clearTimeout(hideT); chip?.classList.remove('in'); }
  // the bars coming up (a tap) shows it; the bars going away (scrolling) or leaving the reader hides it
  new MutationObserver(() => {
    const now = document.body.classList.contains('rd-bars') && html.classList.contains('reading');
    if (now && !was) show(); else if (!now) hide();
    was = now;
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(() => { if (!html.classList.contains('reading')) { hide(); was = false; } }).observe(html, { attributes: true, attributeFilter: ['class'] });

  // Android: can Koru see what's playing, and the button that opens the phone's setting for it
  const access = async () => { try { return (await K.api.get('/k/media/access')).granted === true; } catch { return false; } };
  const allow = () => K.api.post('/k/media/access', {}).catch(() => {});
  K.songChip = { show, hide, access, allow };
})();
