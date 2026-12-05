// Koru Studio: the theme studio (Market → Make something → Theme, 5 December 2026).
// A premium theme is a full Koru look: all 20 colours with their see-through amounts, glass, glows, gradients, motion,
// fonts, a page transition and a moving background. This helps a creator make one worth Koins: start from a mood, a
// colour harmony or a picture, change anything with a big live preview, lock what you like and shuffle the rest, undo
// and redo, try it on the whole of Studio, and see straight away whether it's readable and how premium it is.
// It only makes data: colours, numbers in fixed ranges, on/off switches and words from fixed lists (the server checks
// all of it again, koru-api market.js T2). The Reader applies it with its own theme code (theme.js, koins.js).
'use strict';
(function () {
  const { el, icon } = K;
  const TH = () => K.theme;

  // ---------- what a full theme holds (the same lists and ranges the server keeps) ----------
  const COLOR_KEYS = ['bg', 'bg2', 'bg3', 'glow1', 'glow2', 'glow3', 'accent', 'accent2', 'text', 'muted', 'glass', 'glass2', 'edge', 'shine', 'side', 'side2', 'card', 'shadow', 'badge', 'readerBg'];
  const GROUPS = [
    ['Background', 'The base of the whole app, and behind the pages while reading.', ['bg', 'bg2', 'bg3', 'readerBg']],
    ['Glows', 'Big soft lights behind the glass.', ['glow1', 'glow2', 'glow3']],
    ['Accent', 'Buttons, the page you\'re on, progress bars and the New badge.', ['accent', 'accent2', 'badge']],
    ['Text', 'Make sure it\'s easy to read on the background.', ['text', 'muted']],
    ['Glass', 'Panels and cards, their edges, shine and shadow.', ['glass', 'glass2', 'edge', 'shine', 'card', 'shadow']],
    ['Sidebar', '', ['side', 'side2']]
  ];
  const NUMS = { blur: [0, 60], sat: [100, 260], sideBlur: [0, 60], edgeW: [0, 3], shineAmt: [0, 100], orbSize: [20, 110], orbBlur: [0, 200], accentGlow: [0, 60], coverGlow: [0, 70], textGlow: [0, 24],
    bgAngle: [0, 360], accentAngle: [0, 360], glassAngle: [0, 360], bgSpeed: [20, 300], radius: [0, 36], orbMotion: [0, 100] };
  const BOOLS = ['bg3On', 'bgMove', 'glassGrad', 'sideGrad', 'titleGrad', 'noise'];
  const SL_GROUPS = [
    ['Glass', 'How frosted, bright and outlined the glass is.', ['blur', 'sat', 'edgeW', 'shineAmt', 'sideBlur', 'radius'], ['glassGrad', 'sideGrad', 'noise']],
    ['Glow', 'The light orbs and the glow on buttons, covers and titles.', ['orbSize', 'orbBlur', 'orbMotion', 'accentGlow', 'coverGlow', 'textGlow'], []],
    ['Gradients', 'Which way colours fade, and a background that slowly turns.', ['bgAngle', 'accentAngle', 'glassAngle', 'bgSpeed'], ['bg3On', 'bgMove', 'titleGrad']]
  ];
  const FX = [['', 'None', 'A still background'], ['petals', 'Petals', 'Blossoms drifting down'], ['rain', 'Rain', 'Fast neon rain'], ['rays', 'Sun rays', 'Slow turning light'],
    ['snow', 'Snow', 'Soft snowfall'], ['stars', 'Stars', 'A twinkling night sky'], ['bubbles', 'Bubbles', 'Bubbles rising'], ['embers', 'Embers', 'Sparks floating up'],
    ['fireflies', 'Fireflies', 'Glowing lights wandering'], ['aurora', 'Aurora', 'Northern lights moving']];
  const TRANS = [['fade', 'Fade'], ['slide', 'Slide'], ['zoom', 'Zoom'], ['blur', 'Blur'], ['rise', 'Rise']];
  const label = k => TH().COLORS.find(c => c[0] === k)?.[1] || k;
  const help = k => TH().COLORS.find(c => c[0] === k)?.[2] || '';
  const slider = k => TH().SLIDERS.find(s => s[0] === k);
  const toggle = k => TH().TOGGLES.find(s => s[0] === k);
  const fontNames = () => TH().FONTS.map(f => f[1]);
  const fontStack = n => TH().FONTS.find(f => f[1] === n)?.[0] || TH().FONTS[0][0];
  const fontName = s => TH().FONTS.find(f => f[0] === s)?.[1] || 'Segoe';

  // ---------- colour maths ----------
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const rgb2hex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
  const hsl = (h, s, l) => {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
    const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return rgb2hex(255 * f(0), 255 * f(8), 255 * f(4));
  };
  const toHsl = hex => {
    const [r, g, b] = hex2rgb(hex).map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let h = 0, s = 0;
    if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = (mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60; }
    return [h, s * 100, l * 100];
  };
  const lum = hex => { const c = hex2rgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  const dist = (a, b) => { const x = hex2rgb(a), y = hex2rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---------- making colours: harmonies, moods and pictures ----------
  const SCHEMES = [['analogous', 'Neighbours', [0, 32, -32]], ['complementary', 'Opposites', [0, 180, 24]], ['triadic', 'Triad', [0, 120, 240]], ['split', 'Split', [0, 150, 210]], ['mono', 'One colour', [0, 8, -8]]];
  // all 20 colours from three hues; dark or light
  function gen({ hues, mode = 'dark', sat = 1 }) {
    const [h1, h2, h3] = hues, S = v => clamp(v * sat, 0, 100);
    if (mode === 'light') return {
      bg: [hsl(h1, S(60), 95), 100], bg2: [hsl(h2, S(65), 91), 100], bg3: [hsl(h3, S(60), 92), 100],
      glow1: [hsl(h1, S(85), 65), 42], glow2: [hsl(h2, S(85), 62), 38], glow3: [hsl(h3, S(85), 66), 36],
      accent: [hsl(h1, S(75), 46), 100], accent2: [hsl(h2, S(75), 42), 100], badge: [hsl(h3, S(85), 50), 100],
      text: [hsl(h1, S(40), 12), 100], muted: [hsl(h1, S(25), 30), 75],
      glass: ['#ffffff', 45], glass2: [hsl(h2, S(70), 92), 40], edge: ['#ffffff', 70], shine: ['#ffffff', 70], card: ['#ffffff', 60], shadow: [hsl(h1, S(40), 30), 18],
      side: ['#ffffff', 50], side2: [hsl(h1, S(60), 94), 45], readerBg: [hsl(h1, S(20), 96), 100]
    };
    return {
      bg: [hsl(h1, S(45), 6), 100], bg2: [hsl(h2, S(50), 12), 100], bg3: [hsl(h3, S(55), 11), 100],
      glow1: [hsl(h1, S(90), 60), 62], glow2: [hsl(h2, S(90), 58), 50], glow3: [hsl(h3, S(85), 62), 45],
      accent: [hsl(h1, S(92), 68), 100], accent2: [hsl(h2, S(90), 74), 100], badge: [hsl(h3, S(95), 66), 100],
      text: [hsl(h1, S(30), 96), 100], muted: [hsl(h1, S(30), 82), 70],
      glass: ['#ffffff', 8], glass2: [hsl(h2, S(70), 70), 6], edge: ['#ffffff', 18], shine: ['#ffffff', 30], card: [hsl(h1, S(50), 6), 55], shadow: ['#000000', 45],
      side: ['#ffffff', 7], side2: [hsl(h1, S(70), 65), 6], readerBg: [hsl(h1, S(30), 3), 100]
    };
  }
  const hues = (h, scheme) => (SCHEMES.find(s => s[0] === scheme) || SCHEMES[0])[2].map(o => h + o);
  // ready-made starting points, each with its own feel; everything stays changeable
  const MOODS = [
    ['Midnight bloom', 320, 'analogous', 'dark', 1, 'petals', { bgType: 'radial', titleGrad: true, accentGlow: 28, transition: 'rise' }],
    ['Neon city', 190, 'complementary', 'dark', 1.1, 'rain', { accentGlow: 42, coverGlow: 55, textGlow: 10, transition: 'zoom', titleFont: 'Bahnschrift' }],
    ['Frozen lake', 200, 'analogous', 'dark', .7, 'snow', { blur: 34, glassGrad: true, transition: 'blur' }],
    ['Ember forge', 18, 'analogous', 'dark', 1, 'embers', { bgType: 'radial', accentGlow: 30, titleFont: 'Bahnschrift' }],
    ['Starfield', 245, 'split', 'dark', 1, 'stars', { bgType: 'conic', bg3On: true, bgMove: true, transition: 'zoom' }],
    ['Forest spirits', 140, 'analogous', 'dark', .8, 'fireflies', { titleFont: 'Georgia', orbMotion: 70 }],
    ['Polar lights', 160, 'triadic', 'dark', 1, 'aurora', { bg3On: true, bgMove: true, glassGrad: true, transition: 'blur' }],
    ['Sunset glass', 28, 'split', 'dark', 1, 'rays', { bgAngle: 170, glassGrad: true, sideGrad: true, transition: 'slide' }],
    ['Deep ocean', 210, 'analogous', 'dark', 1, 'bubbles', { bgType: 'radial', orbSize: 80, transition: 'rise' }],
    ['Royal velvet', 275, 'complementary', 'dark', .9, '', { titleGrad: true, titleFont: 'Gabriola', textGlow: 8, accentGlow: 26 }],
    ['Bubblegum', 330, 'triadic', 'light', 1, 'bubbles', { radius: 26, titleFont: 'Trebuchet', transition: 'rise' }],
    ['Paper day', 38, 'mono', 'light', .5, '', { titleFont: 'Georgia', blur: 12, transition: 'fade' }]
  ];
  // the main colours of a picture: vivid ones for accents and glows, a dark one for the background
  async function pictureColours(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const cv = document.createElement('canvas'); cv.width = cv.height = 80;
      const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 80, 80);
      const px = g.getImageData(0, 0, 80, 80).data, bins = new Map();
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] < 128) continue;
        const key = (px[i] >> 4) << 8 | (px[i + 1] >> 4) << 4 | (px[i + 2] >> 4), b = bins.get(key) || { n: 0, r: 0, g: 0, b: 0 };
        b.n++; b.r += px[i]; b.g += px[i + 1]; b.b += px[i + 2]; bins.set(key, b);
      }
      const cols = [...bins.values()].map(b => { const hex = rgb2hex(b.r / b.n, b.g / b.n, b.b / b.n), [h, s, l] = toHsl(hex); return { hex, h, s, l, n: b.n }; }).sort((a, b) => b.n - a.n);
      if (!cols.length) throw new Error('That picture has no colours to use.');
      const vivid = cols.filter(c => c.s > 30 && c.l > 22 && c.l < 82).sort((a, b) => b.n * b.s - a.n * a.s), picks = [];
      for (const c of vivid) { if (picks.every(p => hueGap(p.h, c.h) > 26)) picks.push(c); if (picks.length === 3) break; }
      for (const c of cols) { if (picks.length >= 3) break; if (!picks.includes(c)) picks.push(c); }
      while (picks.length < 3) picks.push(picks[0]);
      const avgL = cols.reduce((a, c) => a + c.l * c.n, 0) / cols.reduce((a, c) => a + c.n, 0);
      const dark = cols.filter(c => c.l < 30)[0] || cols[0];
      return { picks, dark, light: avgL > 60, swatches: [...new Set([...picks.map(p => p.hex), ...cols.slice(0, 10).map(c => c.hex)])].slice(0, 10) };
    } finally { URL.revokeObjectURL(url); }
  }
  function fromPicture(p, mode) {
    const c = gen({ hues: p.picks.map(x => x.h), mode, sat: 1 });
    const lift = (x, lo, hi) => hsl(x.h, Math.max(55, x.s), clamp(x.l, lo, hi));
    if (mode === 'light') { c.accent = [lift(p.picks[0], 38, 50), 100]; c.accent2 = [lift(p.picks[1], 34, 48), 100]; }
    else {
      c.accent = [lift(p.picks[0], 60, 74), 100]; c.accent2 = [lift(p.picks[1], 64, 78), 100];
      c.bg = [hsl(p.dark.h, Math.min(60, p.dark.s), clamp(p.dark.l, 4, 9)), 100];
    }
    p.picks.forEach((x, i) => { c['glow' + (i + 1)] = [hsl(x.h, Math.max(60, x.s), mode === 'light' ? 66 : 58), mode === 'light' ? 40 : 58 - i * 6]; });
    c.badge = [lift(p.picks[2], mode === 'light' ? 42 : 62, mode === 'light' ? 52 : 72), 100];
    return c;
  }

  // ---------- theme data ⇄ a full look the Reader's theme code understands ----------
  const BASE = () => TH().BASE;
  function toData(t) {
    const d = { v: 2, colors: {} };
    for (const k of COLOR_KEYS) d.colors[k] = [...(t.colors?.[k] || BASE().colors[k])];
    for (const k of Object.keys(NUMS)) d[k] = t[k] ?? BASE()[k];
    for (const k of BOOLS) d[k] = !!t[k];
    for (const k of ['bgType', 'accentType', 'transition', 'feel']) d[k] = t[k] ?? BASE()[k];
    if (d.transition === 'none') d.transition = 'fade';
    d.font = fontName(t.font || BASE().font); d.titleFont = fontName(t.titleFont || BASE().titleFont);
    d.fx = t.fx || '';
    return d;
  }
  const toLook = d => ({ ...structuredClone(BASE()), ...d, font: fontStack(d.font), titleFont: fontStack(d.titleFont), colors: { ...BASE().colors, ...structuredClone(d.colors) } });
  // the first, simple themes (six colours) open as a full theme
  function fromV1(d) {
    const c = d.colors || {}, t = toData(BASE()), put = (k, v, a = 100) => { if (/^#[0-9a-f]{6}$/i.test(v || '')) t.colors[k] = [v.toLowerCase(), a]; };
    put('bg', c.bg); put('bg2', c.bg2); put('accent', c.accent); put('accent2', c.accent2); put('text', c.text); put('glow1', c.glow, 60); put('badge', c.accent2);
    t.fx = d.fx || '';
    return t;
  }
  function moodData(m) {
    const [, h, scheme, mode, sat, fx, extra] = m, d = toData(BASE());
    d.colors = gen({ hues: hues(h, scheme), mode, sat }); d.fx = fx;
    Object.assign(d, extra);
    return d;
  }
  const fresh = () => moodData(MOODS[Math.floor(Math.random() * MOODS.length)]);

  // ---------- the preview: a little Koru in the theme (the same picture Settings → Appearance draws) ----------
  const COVERS = ['linear-gradient(160deg,#3b4a6b,#151a2b)', 'linear-gradient(160deg,#7a3b3b,#2a1212)', 'linear-gradient(160deg,#3b6b55,#10241c)', 'linear-gradient(160deg,#6b5a3b,#261d0f)'];
  const NAMES = [['Solo Hunter', 'Ch. 182'], ['Crimson Sword', 'Ch. 64'], ['Green Tower', 'Ch. 310'], ['Desert King', 'Ch. 27']];
  function mock() {
    return el('div.lp-app.ts-app',
      el('i.lp-orb.o1'), el('i.lp-orb.o2'), el('i.lp-orb.o3'), el('span.k-fx'), el('i.ts-grain'),
      el('div.lp-side', el('b.lp-logo'), el('i.lp-ic.on'), el('i.lp-ic'), el('i.lp-ic'), el('i.lp-ic'), el('i.lp-ic')),
      el('div.lp-main',
        el('div.lp-head', el('span.lp-title', { text: 'Library' }), el('span.lp-sub', { text: '12 series · 3 new chapters' })),
        el('div.lp-covers', ...COVERS.map((bg, i) => el('div.lp-cover', { style: { background: bg } },
          i === 0 || i === 2 ? el('span.lp-badge', { text: 'NEW' }) : null,
          el('div.lp-cap', el('b', { text: NAMES[i][0] }), el('small', { text: NAMES[i][1] }))))),
        el('div.lp-panel',
          el('div.lp-ptext', el('b', { text: 'Continue reading' }), el('small', { text: 'Solo Hunter · page 14 of 40' })),
          el('div.lp-bar', el('i')),
          el('div.lp-btns', el('span.lp-btn', { text: 'Read' }), el('span.lp-btn2', { text: 'Details' })))),
      el('div.lp-reader', el('small', { text: 'Reader' }), el('i.lp-page'), el('i.lp-page.p2')));
  }
  function paintMock(app, d) {
    const t = toLook(d);
    for (const [k, v] of Object.entries(K.lookPreview.vars(t))) app.style.setProperty(k, v);
    app.style.setProperty('--ts-orb', Math.round(t.orbSize / 60 * 210) + 'px');
    app.style.setProperty('--ts-core', Math.round((1 - t.orbBlur / 200) * 55) + '%');   // soft or sharp glows, drawn without a blur filter
    app.style.setProperty('--ts-orbdur', t.orbMotion > 0 ? (60 - t.orbMotion * 0.52).toFixed(1) + 's' : '0s');
    app.style.setProperty('--ts-tglow', t.textGlow ? `0 0 ${t.textGlow}px ${TH().rgba(t.colors.accent)}` : 'none');
    app.style.setProperty('--ts-bgdur', t.bgSpeed + 's');
    app.style.setProperty('--ts-edge', t.edgeW + 'px');
    app.style.setProperty('--ts-shine', String(t.shineAmt / 100));
    app.style.setProperty('--ts-cglow', Math.round(t.coverGlow / 3) + 'px');
    app.classList.toggle('tg', !!t.titleGrad);
    app.classList.toggle('grain', !!t.noise);
    app.classList.toggle('move', t.orbMotion > 0);
    app.classList.toggle('bgmove', !!t.bgMove && t.bgType !== 'solid');
    app.querySelector('.k-fx').dataset.fx = d.fx || '';
  }
  // a small version for lists (Studio's Market list and the team's queue)
  function thumb(d) {
    const app = mock(); paintMock(app, d.v === 2 ? d : fromV1(d));
    return el('div.ts-thumb', app);
  }

  // ---------- checks: readable, not a copy, and how premium it is ----------
  function checks(d) {
    const c = d.colors, out = [];
    const tb = contrast(c.text[0], c.bg[0]), tb2 = contrast(c.text[0], c.bg2[0]), mb = contrast(c.muted[0], c.bg[0]), ab = contrast(c.accent[0], c.bg[0]);
    out.push([tb >= 4.5 ? 'ok' : tb >= 3 ? 'warn' : 'bad', `Text on the background: ${tb.toFixed(1)} to 1`, tb >= 7 ? 'Very easy to read.' : tb >= 4.5 ? 'Easy to read.' : tb >= 3 ? 'Readable, but it could be clearer.' : 'Too hard to read. The shop won\'t take it until this is fixed.']);
    if (c.text[1] < 60) out.push(['bad', 'The text is too see-through', 'Text needs at least 60% so people can read it.']);
    if (Math.abs(tb2 - tb) > 1 || tb2 < 3) out.push([tb2 >= 4.5 ? 'ok' : tb2 >= 3 ? 'warn' : 'bad', `Text on the background fade: ${tb2.toFixed(1)} to 1`, tb2 < 3 ? 'Where the background fades, text gets hard to read.' : 'Fine where the background fades too.']);
    out.push([mb >= 3 ? 'ok' : 'warn', `Soft text: ${mb.toFixed(1)} to 1`, mb >= 3 ? 'Labels are readable.' : 'Labels and small text are faint. Make Soft text lighter or darker.']);
    out.push([ab >= 2.2 ? 'ok' : 'warn', 'Buttons stand out', ab >= 2.2 ? 'The accent is clear against the background.' : 'The accent is close to the background, so buttons blend in.']);
    const keys = ['bg', 'bg2', 'accent', 'accent2', 'glow1', 'glow2', 'glow3'];
    const near = TH().PRESETS.map(p => [p.name, keys.reduce((a, k) => a + dist(c[k][0], p.theme.colors[k][0]), 0) / keys.length]).sort((a, b) => a[1] - b[1])[0];
    out.push(near[1] < 32 ? ['bad', `Very close to “${near[0]}”`, `That look is free in every copy of Koru. Change the colours so yours is its own; the team won't approve a copy.`]
      : ['ok', 'Its own look', 'Not a copy of one of Koru\'s free looks.']);
    return out;
  }
  // how much of what makes a theme premium it uses, with tips for the rest
  function premium(d) {
    const c = d.colors, B = BASE(), tips = [];
    let s = 0;
    const add = (ok, pts, tip) => { if (ok) s += pts; else if (tip) tips.push(tip); };
    add(!!d.fx, 16, 'Add a moving background (Motion).');
    add(d.bgType !== 'linear' || d.bg3On, 9, 'Try a round glow or swirl background, or a third background colour.');
    add(d.bgMove, 7, 'Turn on Moving background so it slowly turns.');
    const gh = [c.glow1, c.glow2, c.glow3].map(x => toHsl(x[0])[0]);
    add(hueGap(gh[0], gh[1]) > 20 || hueGap(gh[0], gh[2]) > 20, 8, 'Give the three glows different colours.');
    add(d.accentType === 'gradient' && dist(c.accent[0], c.accent2[0]) > 40, 8, 'Make Accent and Accent blend different, for gradient buttons.');
    add(d.glassGrad || d.sideGrad, 8, 'Try Gradient glass or Gradient sidebar.');
    add(d.titleGrad || d.textGlow > 0, 8, 'Give titles a gradient or a glow.');
    add(d.font !== 'Segoe' || d.titleFont !== 'Segoe', 8, 'Pick a font that suits the mood (Motion & type).');
    add(d.accentGlow >= 20 || d.coverGlow >= 40, 5, 'Add some accent or cover glow.');
    const changed = COLOR_KEYS.filter(k => dist(c[k][0], B.colors[k][0]) > 30 || Math.abs(c[k][1] - B.colors[k][1]) > 10).length;
    s += Math.min(13, changed);
    if (changed < 10) tips.push('Make more of the colours your own (Colours).');
    add(checks(d).every(x => x[0] !== 'bad'), 10, null);
    return { score: Math.min(100, Math.round(s)), tips: tips.slice(0, 3) };
  }

  // ---------- the studio ----------
  // ST.themeStudio(data, { locked, onChange }) → { el }. data is a full theme (v 2); onChange gets a copy after each change.
  function studio(start, { locked, onChange }) {
    let st = structuredClone(start?.v === 2 ? start : start?.colors ? fromV1(start) : fresh());
    for (const [k, v] of Object.entries(toData(toLook(st)))) if (!(k in st)) st[k] = v;   // anything missing
    const locks = new Set();
    let tab = 'start', target = 'accent', pic = null, mode = 'dark', harmony = { h: Math.round(toHsl(st.colors.accent[0])[0]), scheme: 'analogous' };
    let hist = [JSON.stringify(st)], at = 0;
    const app = mock(), checkBox = el('div.ts-checks'), meter = el('div.ts-meter'), body = el('div.ts-body'), undoB = el('button.btn.small', { type: 'button', title: 'Undo (Ctrl+Z)', onclick: () => step(-1) }, icon('undo'), 'Undo');
    const redoB = el('button.btn.small', { type: 'button', title: 'Redo (Ctrl+Y)', onclick: () => step(1) }, el('span.ts-flip', icon('undo')), 'Redo');
    const dis = { disabled: !!locked };
    // live: the preview and checks follow every drag; commit: one undo step
    let raf = 0;
    // the preview follows every frame of a drag; the checks and the saved copy at most every 150 ms
    let slow = 0;
    const later = () => { if (slow) return; slow = setTimeout(() => { slow = 0; paintChecks(); onChange?.(structuredClone(st)); }, 150); };
    const live = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paintMock(app, st); }); later(); };
    const commit = () => { const s = JSON.stringify(st); if (s === hist[at]) return; hist = hist.slice(0, at + 1); hist.push(s); if (hist.length > 100) hist.shift(); at = hist.length - 1; tools(); live(); };
    const step = n => { const i = at + n; if (locked || i < 0 || i >= hist.length) return; at = i; st = JSON.parse(hist[at]); tools(); live(); paint(); };
    const tools = () => { undoB.disabled = locked || at <= 0; redoB.disabled = locked || at >= hist.length - 1; };
    const setColors = (cols, extra) => { for (const k of COLOR_KEYS) if (!locks.has(k) && cols[k]) st.colors[k] = [...cols[k]]; if (extra) Object.assign(st, extra); commit(); paint(); };

    function paintChecks() {
      checkBox.replaceChildren(...checks(st).map(([lvl, t, sub]) => el('div.ts-check.' + lvl, el('i'), el('div', el('b', { text: t }), el('small', { text: sub })))));
      const p = premium(st), tier = p.score >= 70 ? 'Premium' : p.score >= 45 ? 'Good' : 'Basic';
      meter.replaceChildren(el('div.ts-mhead', el('b', { text: 'How premium' }), el('span.ts-tier.' + tier.toLowerCase(), { text: tier + ' · ' + p.score })),
        el('div.ts-bar', el('i', { style: { '--p': String(p.score / 100) } })),
        p.tips.length ? el('ul.ts-tips', ...p.tips.map(t => el('li', { text: t }))) : el('small.muted', { text: 'This uses everything that makes a theme stand out.' }));
    }

    // ---- the parts of the tabs ----
    const sec = (title, sub, ...kids) => el('div.ts-sec', el('div.ts-sech', el('b', { text: title }), sub ? el('small.muted', { text: sub }) : null), ...kids);
    const btn = (txt, fn, cls = '', ic) => el('button.btn.small' + cls, { type: 'button', ...dis, onclick: fn }, ic ? icon(ic) : null, txt);
    const swatch = (cols, fx) => el('span.ts-sw', { style: { '--bg': cols.bg[0], '--bg2': cols.bg2[0], '--a': cols.accent[0], '--b': cols.accent2[0], '--g1': cols.glow1[0], '--g2': cols.glow2[0], '--g3': cols.glow3[0], '--tx': cols.text[0] } },
      el('span.k-fx', { dataset: { fx: fx || '' } }), el('i'), el('em'));

    function startTab() {
      // moods
      const moods = el('div.ts-moods', ...MOODS.map(m => { const d = moodData(m); return el('button.ts-mood', { type: 'button', ...dis, title: 'Start from ' + m[0], onclick: () => {
        const keep = Object.fromEntries([...locks].map(k => [k, st.colors[k]]));
        st = { ...d, colors: { ...d.colors, ...keep } }; commit(); paint(); } }, swatch(d.colors, d.fx), el('span', { text: m[0] })); }));
      // harmony
      const wheel = el('input.ts-hue', { type: 'range', min: 0, max: 359, value: harmony.h, 'aria-label': 'Main colour', ...dis, oninput: e => { harmony.h = Number(e.target.value); hdot.style.background = hsl(harmony.h, 90, 60); } });
      const hdot = el('i.ts-hdot', { style: { background: hsl(harmony.h, 90, 60) } });
      const schemes = el('div.seg.ts-seg', ...SCHEMES.map(([k, n]) => el('button' + (harmony.scheme === k ? '.on' : ''), { type: 'button', ...dis, onclick: e => { harmony.scheme = k; schemes.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } }, n)));
      const modes = el('div.seg.ts-seg', ...[['dark', 'Dark'], ['light', 'Light']].map(([k, n]) => el('button' + (mode === k ? '.on' : ''), { type: 'button', ...dis, onclick: e => { mode = k; modes.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } }, n)));
      // picture
      const file = el('input', { type: 'file', accept: 'image/*', hidden: true, 'aria-label': 'Picture', onchange: e => { const f = e.target.files[0]; e.target.value = ''; if (f) usePic(f); } });
      const drop = el('div.ts-drop', { tabIndex: 0, onclick: () => !locked && file.click(), ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
        ondrop: e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f && !locked) usePic(f); } },
        icon('palette'), el('b', { text: 'Colours from a picture' }), el('small.muted', { text: 'Drop a picture here or click: cover art, a wallpaper, a photo. Only its colours are used; the picture stays on this computer.' }));
      async function usePic(f) {
        try { pic = await pictureColours(f); setColors(fromPicture(pic, pic.light && mode !== 'dark' ? 'light' : mode)); K.toast('Colours taken from the picture', 'ok'); }
        catch (e) { K.toast(e.message || 'That picture didn\'t open.', 'error'); }
      }
      const picSw = pic ? el('div.ts-picsw', el('small.muted', { text: `Click a colour to put it in “${label(target)}” (pick which on the Colours tab).` }),
        ...pic.swatches.map(h => el('button.ts-dot', { type: 'button', ...dis, title: h, style: { background: h }, onclick: () => { st.colors[target] = [h, st.colors[target][1]]; commit(); paint(); } }))) : null;
      return [
        sec('Start from a mood', 'Each one is a full theme to build on. Locked colours stay as they are.', moods),
        sec('Colour harmony', 'Pick a colour and how the others go with it.', el('div.ts-harm', hdot, wheel), schemes, el('div.row.ts-row', modes,
          btn('Make colours', () => setColors(gen({ hues: hues(harmony.h, harmony.scheme), mode })), '.primary', 'sparkle'))),
        sec('From a picture', '', file, drop, picSw),
        sec('Feeling lucky', 'New colours that still go together. Lock the ones you like on the Colours tab first.', el('div.row.ts-row',
          btn('Shuffle colours', () => { harmony.h = Math.floor(rnd(0, 360)); harmony.scheme = SCHEMES[Math.floor(rnd(0, SCHEMES.length))][0]; setColors(gen({ hues: hues(harmony.h, harmony.scheme), mode, sat: rnd(.75, 1.1) })); }, '', 'refresh'),
          btn('Shuffle everything', () => {
            harmony.h = Math.floor(rnd(0, 360)); const sc = SCHEMES[Math.floor(rnd(0, SCHEMES.length))][0];
            setColors(gen({ hues: hues(harmony.h, sc), mode, sat: rnd(.75, 1.1) }), { fx: FX[1 + Math.floor(rnd(0, FX.length - 1))][0], bgType: ['linear', 'radial', 'conic'][Math.floor(rnd(0, 3))], bgAngle: Math.round(rnd(0, 72)) * 5,
              glassGrad: Math.random() < .5, titleGrad: Math.random() < .5, bg3On: Math.random() < .5, accentGlow: Math.round(rnd(10, 45)), orbSize: Math.round(rnd(45, 85)), transition: TRANS[Math.floor(rnd(0, TRANS.length))][0] });
          }, '', 'sparkle')))
      ];
    }

    function colourRow(k) {
      const [hex, a] = st.colors[k];
      const sw = el('i.ts-cs', { style: { '--c': TH().rgba(st.colors[k]) } });
      const pick = el('input.ts-col', { type: 'color', value: hex, 'aria-label': label(k), ...dis, oninput: e => { st.colors[k] = [e.target.value, st.colors[k][1]]; hx.value = e.target.value; sw.style.setProperty('--c', TH().rgba(st.colors[k])); live(); }, onchange: commit });
      const hx = el('input.txt.ts-hex', { value: hex, maxLength: 7, spellcheck: false, 'aria-label': label(k) + ' colour code', ...dis, onchange: e => { const v = e.target.value.trim().toLowerCase(); if (/^#[0-9a-f]{6}$/.test(v)) { st.colors[k] = [v, st.colors[k][1]]; pick.value = v; commit(); sw.style.setProperty('--c', TH().rgba(st.colors[k])); } else e.target.value = st.colors[k][0]; } });
      const al = el('input.ts-alpha', { type: 'range', min: 0, max: 100, value: a, 'aria-label': label(k) + ': how solid', ...dis, title: 'How solid (100) or see-through (0)', oninput: e => { st.colors[k] = [st.colors[k][0], Number(e.target.value)]; an.textContent = e.target.value + '%'; sw.style.setProperty('--c', TH().rgba(st.colors[k])); live(); }, onchange: commit });
      const an = el('small.ts-an', { text: a + '%' });
      const lock = el('button.ts-lock' + (locks.has(k) ? '.on' : ''), { type: 'button', ...dis, title: locks.has(k) ? 'Locked: shuffles and moods keep this colour' : 'Lock this colour', onclick: e => { locks.has(k) ? locks.delete(k) : locks.add(k); e.currentTarget.classList.toggle('on', locks.has(k)); } }, icon('lock'));
      const row = el('div.ts-crow' + (target === k ? '.target' : ''), el('label.ts-cpick', sw, pick), el('button.ts-cname', { type: 'button', title: 'Pick this one for picture colours', onclick: () => { target = k; body.querySelectorAll('.ts-crow').forEach(r => r.classList.toggle('target', r === row)); } }, el('b', { text: label(k) }), help(k) ? el('small.muted', { text: help(k) }) : null), hx, el('span.ts-al', al, an), lock);
      return row;
    }
    const colourTab = () => [
      el('div.row.ts-row', btn('Fix readability', fixText, '', 'check'), btn('Glows from the accent', () => { const h = toHsl(st.colors.accent[0])[0]; setColors({ glow1: [hsl(h, 90, 60), st.colors.glow1[1]], glow2: [hsl(h + 40, 90, 58), st.colors.glow2[1]], glow3: [hsl(h - 40, 85, 62), st.colors.glow3[1]] }); }, '', 'sparkle'),
        btn('Swap accents', () => { const a = st.colors.accent; st.colors.accent = st.colors.accent2; st.colors.accent2 = a; commit(); paint(); }, '', 'refresh')),
      ...GROUPS.map(([g, sub, keys]) => sec(g, sub, ...keys.map(colourRow)))
    ];
    // text easy to read on both background colours, by moving its lightness (and soft text's) away from the background
    function fixText() {
      const fix = (k, want) => {
        let [h, s, l] = toHsl(st.colors[k][0]); const bgs = [st.colors.bg[0], st.colors.bg2[0]], dark = lum(st.colors.bg[0]) < .25;
        for (let i = 0; i < 60 && Math.min(...bgs.map(b => contrast(hsl(h, s, l), b))) < want; i++) l = clamp(l + (dark ? 1.5 : -1.5), 0, 100);
        st.colors[k] = [hsl(h, s, l), Math.max(k === 'text' ? 100 : 70, st.colors[k][1])];
      };
      fix('text', 7); fix('muted', 4.5); commit(); paint(); K.toast('Text is easy to read now', 'ok');
    }

    function rangeRow(k) {
      const [, name, lo0, hi0, stp, unit] = slider(k), [lo, hi] = NUMS[k];
      const out = el('small.ts-an', { text: st[k] + unit });
      return el('label.ts-srow', el('span', { text: name }), el('input', { type: 'range', min: Math.max(lo, lo0), max: Math.min(hi, hi0), step: stp, value: st[k], ...dis,
        oninput: e => { st[k] = Number(e.target.value); out.textContent = st[k] + unit; live(); }, onchange: commit }), out);
    }
    const switchRow = k => { const [, name, sub] = toggle(k); return el('label.ts-tog', el('input', { type: 'checkbox', checked: !!st[k], ...dis, onchange: e => { st[k] = e.target.checked; commit(); } }), el('span', el('b', { text: name }), sub ? el('small.muted', { text: sub }) : null)); };
    const choice = (k, list) => { const box = el('div.seg.ts-seg', ...list.map(([v, n]) => el('button' + (st[k] === v ? '.on' : ''), { type: 'button', ...dis, onclick: e => { st[k] = v; box.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); commit(); } }, n.split(':')[0]))); return box; };
    const glassTab = () => [
      sec('Background', 'How the background colours blend.', choice('bgType', TH().BG_TYPES)),
      sec('Accent', 'Buttons in one colour or a gradient.', choice('accentType', TH().ACCENT_TYPES)),
      ...SL_GROUPS.map(([g, sub, nums, bools]) => sec(g, sub, ...nums.map(rangeRow), ...bools.map(switchRow)))
    ];
    const fontSel = k => el('select.txt.ts-font', { ...dis, onchange: e => { st[k] = e.target.value; commit(); } }, ...fontNames().map(n => el('option', { value: n, text: n, selected: st[k] === n, style: { fontFamily: fontStack(n) } })));
    const motionTab = () => [
      sec('Moving background', 'Plays behind everything, and pauses while reading.', el('div.ts-fxs', ...FX.map(([k, n, sub]) => el('button.ts-fxc' + (st.fx === k ? '.on' : ''), { type: 'button', ...dis, onclick: () => { st.fx = k; commit(); paint(); } },
        el('span.ts-fxpv', { style: { '--bg': st.colors.bg[0], '--bg2': st.colors.bg2[0] } }, el('span.k-fx', { dataset: { fx: k } })), el('b', { text: n }), el('small.muted', { text: sub }))))),
      sec('Page change', 'How one page turns into the next.', choice('transition', TRANS)),
      sec('Feel', 'How things move when you click.', choice('feel', TH().FEELS)),
      sec('Fonts', 'For the whole app, and for page titles.', el('div.ts-fonts', el('label.f', el('span', { text: 'Text' }), fontSel('font')), el('label.f', el('span', { text: 'Titles' }), fontSel('titleFont'))))
    ];
    const TABS = [['start', 'Start', 'sparkle', startTab], ['colours', 'Colours', 'palette', colourTab], ['glass', 'Glass & glow', 'sparkle', glassTab], ['motion', 'Motion & type', 'sparkle', motionTab]];
    const tabBar = el('div.seg.ts-tabs');
    function paint() {
      tabBar.replaceChildren(...TABS.map(([k, n]) => el('button' + (tab === k ? '.on' : ''), { type: 'button', onclick: () => { tab = k; paint(); } }, n)));
      body.replaceChildren(...TABS.find(t => t[0] === tab)[3]());
      live();
    }

    // try it on the whole of Studio for a moment (nothing is saved)
    let trying = 0;
    const tryOn = () => {
      clearTimeout(trying);
      const cur = TH().current(), look = toLook(st);
      for (const k of ['side', 'sideStyle', 'sideMin', 'sideSize', 'sideLabels', 'coverW', 'fontScale', 'anim', 'glassUi']) look[k] = cur[k];
      TH().apply(look); K.toast('This is your theme on all of Studio for 20 seconds', 'ok');
      trying = setTimeout(() => TH().apply(), 20000);
    };
    const keys = e => { if (!root.isConnected) return removeEventListener('keydown', keys); if (!(e.ctrlKey || e.metaKey) || e.target.matches('input.txt, textarea')) return; const k = e.key.toLowerCase(); if (k === 'z' && !e.shiftKey) { e.preventDefault(); step(-1); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); step(1); } };
    addEventListener('keydown', keys);

    const root = el('div.ts',
      el('div.ts-left',
        el('div.ts-pv', el('div.ts-pvhead', el('b', { text: 'Live preview' }), el('small.muted', { text: 'How Koru looks with your theme' })), app,
          el('div.row.ts-row', undoB, redoB, el('span.sp'), btn('Try on Studio', tryOn, '', 'eye'))),
        meter, checkBox),
      el('div.ts-right', tabBar, body));
    tools(); paint();
    if (locked) root.classList.add('locked');
    return { el: root, data: () => structuredClone(st) };
  }

  ST.themeStudio = studio;
  Object.assign(ST.themeStudio, { thumb, fromV1, fresh, checks, premium, toLook });
})();
