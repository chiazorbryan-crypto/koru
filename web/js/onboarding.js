// The first-run guide: three quick steps the very first time Koru opens (pick a look, add favourites, sign in to sync).
// Only on a new install (nothing in the library or history yet), never in the hidden test windows, and only once.
// Skip or the last step closes it for good. Settings → About → "Show the welcome guide" brings it back.
'use strict';
(function () {
  const { el, icon } = K;
  let open = null;
  function steps() {
    const T = K.theme, looks = (T?.PRESETS || []).filter(p => ['Liquid glass', 'Aurora', 'Sakura', 'Ocean depth', 'Ember', 'Daylight glass'].includes(p.name));
    const look = el('div.ob-looks', looks.map(p => {
      const c = p.theme.colors;
      return el('button.ob-look', { type: 'button', onclick: e => { T.usePreset(p); look.querySelectorAll('.ob-look').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } },
        el('span.ob-pv', { style: { background: `linear-gradient(135deg, ${c.bg[0]}, ${c.bg2[0]})` } }, el('i', { style: { background: c.glow1[0] } }), el('i', { style: { background: c.glow2[0] } })), el('span', { text: p.name }));
    }));
    return [
      { ic: 'palette', h: 'Pick a look', p: 'Tap one to try it. You can change colours, glass, fonts and more any time in Settings → Look.', body: look },
      { ic: 'heart', h: 'Add favourites', p: 'Find a series in Explore or Search and press the heart. Favourites show in your Library, with new chapters marked, and Koru remembers where you stopped.', act: ['search', 'Explore series', () => { finish(); location.hash = '#/explore'; }] },
      { ic: 'users', h: 'Sign in to keep everything', p: 'With a free Koru account your library, history, stats and streak are saved and come back on your other PC or phone. Chat and Read Together need it too. Google, GitHub or a Koru ID and password.', act: ['users', 'Sign in', () => { finish(); location.hash = '#/settings'; setTimeout(() => [...document.querySelectorAll('h2, h3')].find(h => /koru account/i.test(h.textContent))?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 600); }] }
    ];
  }
  function finish() { if (open) { open.remove(); open = null; } K.data.settings.onboarded = Date.now(); K.save('settings'); document.removeEventListener('keydown', esc, true); }
  const esc = e => { if (e.key === 'Escape' && open) { e.stopPropagation(); finish(); } };
  function show() {
    if (open) return;
    const list = steps(); let i = 0;
    const card = el('div.ob-card.glass', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Welcome to Koru' });
    open = el('div.ob-veil', card);
    const draw = () => {
      const s = list[i], last = i === list.length - 1;
      card.replaceChildren(
        el('div.ob-top', el('small.muted', { text: `Welcome to Koru · ${i + 1} of ${list.length}` }), el('button.btn.icon.small', { type: 'button', title: 'Skip', 'aria-label': 'Skip the guide', onclick: finish }, icon('x'))),
        el('div.ob-ic', icon(s.ic)), el('h2', { text: s.h }), el('p', { text: s.p }), s.body || null,
        el('div.ob-dots', list.map((_, k) => el('i' + (k === i ? '.on' : '')))),
        el('div.ob-nav',
          i ? el('button.btn', { type: 'button', onclick: () => { i--; draw(); } }, icon('back'), 'Back') : el('button.btn', { type: 'button', onclick: finish }, 'Skip'),
          s.act ? el('button.btn', { type: 'button', onclick: s.act[2] }, icon(s.act[0]), s.act[1]) : null,
          el('button.btn.primary', { type: 'button', onclick: () => { if (last) finish(); else { i++; draw(); } } }, last ? 'Start reading' : 'Next', last ? icon('check') : icon('next'))));
      card.querySelector('.btn.primary')?.focus();
    };
    draw(); document.body.append(open); document.addEventListener('keydown', esc, true);
  }
  async function start() {
    for (let i = 0; i < 60 && !K.loaded; i++) await new Promise(r => setTimeout(r, 500));
    const s = K.data?.settings; if (!s || !K.loaded || K.info?.test || s.onboarded) return;
    // someone who already uses Koru (an update): never shown
    if (!K.firstRun) { s.onboarded = Date.now(); K.save('settings'); return; }
    setTimeout(show, 1200);
  }
  K.onboarding = { show, start };
  setTimeout(start, 800);
})();
