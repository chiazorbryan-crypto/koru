// Koru Studio: the badge maker and the frame maker (Market → Make something → Badge or Frame, 5 December 2026).
// Instead of only uploading a picture, a creator can make one here: shapes, gradients, borders, glow, a symbol or emoji,
// shine and sparkles for badges; rings, beads, petals, thorns, gradients and ornaments for frames. It draws on a canvas
// (once per change, nothing moves, so it stays smooth on any graphics card) and gives a PNG, which goes up the same way
// as an uploaded picture and is checked by the server and the team the same way.
'use strict';
(function () {
  const { el, icon } = K;
  const fonts = () => K.theme.FONTS;
  const stack = n => fonts().find(f => f[1] === n)?.[0] || fonts()[0][0];
  const rnd = (a, b) => a + Math.random() * (b - a), pickOf = l => l[Math.floor(Math.random() * l.length)];
  const hsl = (h, s, l) => `hsl(${Math.round(h)} ${s}% ${l}%)`;
  const toHex = c => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = c; return x.fillStyle; };

  // ---------- shared controls ----------
  function controls(o, onChange) {
    const commit = () => onChange(true), live = () => onChange(false);
    return {
      colour: (k, name) => el('label.mkr-col', el('input', { type: 'color', value: toHex(o[k]), oninput: e => { o[k] = e.target.value; live(); }, onchange: commit }), el('span', { text: name })),
      range: (k, name, lo, hi, step = 1, unit = '') => { const out = el('small.mkr-n', { text: o[k] + unit }); return el('label.mkr-r', el('span', { text: name }), el('input', { type: 'range', min: lo, max: hi, step, value: o[k], oninput: e => { o[k] = Number(e.target.value); out.textContent = o[k] + unit; live(); }, onchange: commit }), out); },
      seg: (k, list) => { const box = el('div.seg.mkr-seg', ...list.map(([v, n]) => el('button' + (o[k] === v ? '.on' : ''), { type: 'button', onclick: e => { o[k] = v; box.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); commit(); } }, n))); return box; },
      check: (k, name) => el('label.mkr-chk', el('input', { type: 'checkbox', checked: !!o[k], onchange: e => { o[k] = e.target.checked; commit(); } }), el('span', { text: name })),
      text: (k, name, max, ph) => el('label.mkr-t', el('span', { text: name }), el('input.txt', { value: o[k], maxLength: max, placeholder: ph || '', oninput: e => { o[k] = e.target.value; live(); }, onchange: commit })),
      font: (k, name) => el('label.mkr-t', el('span', { text: name }), el('select.txt', { onchange: e => { o[k] = e.target.value; commit(); } }, ...fonts().map(([s, n]) => el('option', { value: n, text: n, selected: o[k] === n, style: { fontFamily: s } }))))
    };
  }
  // one maker: a canvas, its options, presets, undo/redo, shuffle, previews in place, and "Use this picture"
  function maker({ size, draw, start, presets, shuffle, panel, previews, limit, use, title, tip }) {
    let o = structuredClone(start), hist = [JSON.stringify(o)], at = 0, raf = 0, url = '';
    const cv = el('canvas.mkr-cv', { width: size, height: size }), ctx = cv.getContext('2d');
    const prevBox = el('div.mkr-prev'), body = el('div.mkr-body'), msg = el('small.muted.mkr-msg');
    const undo = el('button.btn.small', { type: 'button', onclick: () => go(-1) }, icon('undo'), 'Undo'), redo = el('button.btn.small', { type: 'button', onclick: () => go(1) }, el('span.ts-flip', icon('undo')), 'Redo');
    const paintPrev = () => { cv.toBlob(b => { if (!b) return; if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(b); prevBox.replaceChildren(...previews(url)); msg.textContent = `${size} × ${size} PNG · ${Math.ceil(b.size / 1024)} KB`; }, 'image/png'); };
    let slow = 0;
    const repaint = full => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; ctx.clearRect(0, 0, size, size); draw(ctx, o, size); }); clearTimeout(slow); slow = setTimeout(paintPrev, full ? 0 : 200); };
    const onChange = full => { if (full) { const s = JSON.stringify(o); if (s !== hist[at]) { hist = hist.slice(0, at + 1); hist.push(s); if (hist.length > 80) hist.shift(); at = hist.length - 1; } tools(); } repaint(full); };
    const tools = () => { undo.disabled = at <= 0; redo.disabled = at >= hist.length - 1; };
    const go = n => { const i = at + n; if (i < 0 || i >= hist.length) return; at = i; o = JSON.parse(hist[at]); paint(); };
    const set = next => { o = structuredClone(next); onChange(true); paint(); };
    function paint() { body.replaceChildren(...panel(controls(o, onChange), o)); tools(); repaint(true); }
    const useBtn = el('button.btn.primary', { type: 'button', onclick: async e => {
      const b = e.currentTarget; b.disabled = true;
      try {
        let blob = await new Promise(r => cv.toBlob(r, 'image/png'));
        if (blob.size > limit) {   // too big: the same picture a little smaller
          const s2 = Math.round(size * .75), c2 = el('canvas', { width: s2, height: s2 }); c2.getContext('2d').drawImage(cv, 0, 0, s2, s2);
          blob = await new Promise(r => c2.toBlob(r, 'image/png'));
        }
        if (blob.size > limit) throw new Error(`The picture is ${Math.ceil(blob.size / 1024)} KB; the most is ${limit / 1024} KB. Use fewer ornaments or less glow.`);
        await use(new File([blob], title.toLowerCase() + '.png', { type: 'image/png' }));
      } catch (er) { K.toast(er.message, 'error'); }
      b.disabled = false;
    } }, icon('check'), 'Use this picture');
    const root = el('div.mkr',
      el('div.mkr-left', el('div.mkr-stage', cv), prevBox, msg),
      el('div.mkr-right',
        el('div.mkr-head', el('b', { text: title + ' maker' }), el('small.muted', { text: tip })),
        el('div.mkr-presets', ...presets.map(([n, p]) => el('button.chip', { type: 'button', onclick: () => set({ ...structuredClone(start), ...p }) }, n))),
        el('div.row.mkr-tools', undo, redo, el('button.btn.small', { type: 'button', onclick: () => set(shuffle(o)) }, icon('sparkle'), 'Surprise me'), el('span.sp'), useBtn),
        body));
    paint();
    return { el: root, useBtn };
  }

  // ---------- badges: 256 × 256, shown next to names ----------
  const P = d => new Path2D(d);
  const poly = (n, r, rot = -Math.PI / 2) => { const p = new Path2D(); for (let i = 0; i < n; i++) { const a = rot + i * 2 * Math.PI / n; p[i ? 'lineTo' : 'moveTo'](128 + r * Math.cos(a), 128 + r * Math.sin(a)); } p.closePath(); return p; };
  const star = (n, r1, r2, rot = -Math.PI / 2) => { const p = new Path2D(); for (let i = 0; i < n * 2; i++) { const r = i % 2 ? r2 : r1, a = rot + i * Math.PI / n; p[i ? 'lineTo' : 'moveTo'](128 + r * Math.cos(a), 128 + r * Math.sin(a)); } p.closePath(); return p; };
  const SHAPES = {
    circle: () => { const p = new Path2D(); p.arc(128, 128, 96, 0, Math.PI * 2); return p; },
    shield: () => P('M128 30 L208 58 C208 138 178 190 128 226 C78 190 48 138 48 58 Z'),
    star: () => star(5, 104, 48),
    burst: () => star(12, 100, 80),
    hexagon: () => poly(6, 98),
    diamond: () => poly(4, 104),
    heart: () => P('M128 216 C48 160 30 116 46 84 C62 52 106 50 128 86 C150 50 194 52 210 84 C226 116 208 160 128 216 Z'),
    square: () => { const p = new Path2D(); p.roundRect(40, 40, 176, 176, 40); return p; },
    pentagon: () => poly(5, 100),
    drop: () => P('M128 28 C160 80 204 116 204 156 C204 198 170 226 128 226 C86 226 52 198 52 156 C52 116 96 80 128 28 Z')
  };
  const SHAPE_NAMES = [['circle', 'Circle'], ['shield', 'Shield'], ['star', 'Star'], ['burst', 'Burst'], ['hexagon', 'Hexagon'], ['diamond', 'Diamond'], ['heart', 'Heart'], ['square', 'Square'], ['pentagon', 'Pentagon'], ['drop', 'Drop']];
  const fillOf = (ctx, o, x0, y0, x1, y1, r0, r1, c) => {
    if (o.fill === 'solid') return o.a;
    if (o.fill === 'radial') { const g = ctx.createRadialGradient(c * .4, c * .35, r0, c / 2, c / 2, r1); g.addColorStop(0, o.b); g.addColorStop(1, o.a); return g; }
    const a = o.angle * Math.PI / 180, dx = Math.cos(a) * c / 2, dy = Math.sin(a) * c / 2, g = ctx.createLinearGradient(c / 2 - dx, c / 2 - dy, c / 2 + dx, c / 2 + dy);
    g.addColorStop(0, o.a); g.addColorStop(1, o.b); return g;
  };
  const sparkle = (ctx, x, y, r) => { ctx.beginPath(); for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * .28 : r, a = -Math.PI / 2 + i * Math.PI / 4; ctx[i ? 'lineTo' : 'moveTo'](x + rr * Math.cos(a), y + rr * Math.sin(a)); } ctx.closePath(); ctx.fill(); };
  function drawBadge(ctx, o) {
    const path = SHAPES[o.shape]?.() || SHAPES.circle();
    if (o.glow > 0) { ctx.save(); ctx.shadowColor = o.glowColor; ctx.shadowBlur = o.glow; ctx.fillStyle = o.a; ctx.fill(path); ctx.restore(); }
    ctx.save(); ctx.fillStyle = fillOf(ctx, o, 0, 0, 256, 256, 8, 150, 256); ctx.fill(path);
    if (o.shine) { ctx.clip(path); const g = ctx.createLinearGradient(0, 30, 0, 140); g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(128, 64, 104, 64, 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    if (o.border > 0) { ctx.save(); ctx.lineWidth = o.border; ctx.lineJoin = 'round'; ctx.strokeStyle = o.borderColor; ctx.stroke(path); ctx.restore(); }
    if (o.ring) { ctx.save(); ctx.translate(128, 128); ctx.scale(.8, .8); ctx.translate(-128, -128); ctx.lineWidth = Math.max(3, o.border * .55) / .8; ctx.lineJoin = 'round'; ctx.strokeStyle = o.borderColor; ctx.globalAlpha = .75; ctx.stroke(path); ctx.restore(); }
    const sym = [...(o.symbol || '')].slice(0, 3).join('');
    if (sym) {
      const px = 256 * o.symSize / 100 / Math.max(1, [...sym].length * .62);
      ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `800 ${px}px ${stack(o.font)}`; ctx.fillStyle = o.ink;
      ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2; ctx.fillText(sym, 128, 128 + o.dy + px * .05); ctx.restore();
    }
    if (o.sparkles) { ctx.save(); ctx.fillStyle = '#fff'; ctx.shadowColor = '#fff'; ctx.shadowBlur = 8; sparkle(ctx, 196, 62, 16); sparkle(ctx, 62, 192, 11); sparkle(ctx, 206, 190, 8); ctx.restore(); }
  }
  const BADGE = { shape: 'shield', fill: 'linear', a: '#ffcf4a', b: '#c8790e', angle: 90, border: 8, borderColor: '#fff3c4', ring: true, symbol: '★', symSize: 46, ink: '#ffffff', font: 'Segoe', dy: 0, glow: 14, glowColor: '#ffb020', shine: true, sparkles: false };
  const BADGE_PRESETS = [
    ['Gold medal', {}],
    ['Ruby heart', { shape: 'heart', a: '#ff3d6e', b: '#9b0d3a', borderColor: '#ffd0dc', symbol: '', glowColor: '#ff3d6e', sparkles: true }],
    ['Neon star', { shape: 'star', fill: 'radial', a: '#7a00ff', b: '#00f0ff', border: 5, borderColor: '#00f0ff', ring: false, symbol: '', glow: 26, glowColor: '#00f0ff' }],
    ['Emerald', { shape: 'hexagon', a: '#2cf5b0', b: '#0b7a55', borderColor: '#c9ffe9', symbol: '✦', glowColor: '#2cf5b0' }],
    ['Sakura', { shape: 'circle', fill: 'radial', a: '#ff7fb6', b: '#ffe3ef', borderColor: '#ffffff', symbol: '🌸', symSize: 52, glowColor: '#ff7fb6', ring: false }],
    ['Ice', { shape: 'diamond', a: '#bfefff', b: '#3fb6ff', borderColor: '#ffffff', symbol: '❄', ink: '#ffffff', glowColor: '#7cf0ff', sparkles: true }],
    ['Flame', { shape: 'drop', a: '#ffb000', b: '#ff2a55', angle: 270, borderColor: '#ffe2a1', symbol: '🔥', symSize: 44, glowColor: '#ff5a1f', ring: false }],
    ['Royal', { shape: 'burst', a: '#6a55ff', b: '#2a0f6b', borderColor: '#f6c453', symbol: 'K', font: 'Georgia', ink: '#f6c453', glowColor: '#8f7dff' }]
  ];
  const badgeShuffle = o => { const h = rnd(0, 360), h2 = h + pickOf([30, 150, 180, -40]); return { ...o, shape: pickOf(SHAPE_NAMES)[0], fill: pickOf(['linear', 'radial', 'solid']), a: toHex(hsl(h, 85, 58)), b: toHex(hsl(h2, 80, 38)), angle: Math.round(rnd(0, 36)) * 10,
    border: Math.round(rnd(0, 12)), borderColor: toHex(hsl(h, 70, 88)), ring: Math.random() < .5, glow: Math.round(rnd(0, 26)), glowColor: toHex(hsl(h, 90, 60)), shine: Math.random() < .6, sparkles: Math.random() < .35,
    symbol: pickOf(['★', '✦', '♛', '♥', '⚡', '✿', '☾', '🔥', '🌸', '💎', '👑', '🐉', '']) }; };
  const badgePanel = (c, o) => [
    sec('Shape', c.seg('shape', SHAPE_NAMES)),
    sec('Colour', c.seg('fill', [['linear', 'Gradient'], ['radial', 'Round glow'], ['solid', 'One colour']]), el('div.mkr-row', c.colour('a', 'Colour 1'), o.fill !== 'solid' ? c.colour('b', 'Colour 2') : null), o.fill === 'linear' ? c.range('angle', 'Direction', 0, 360, 5, '°') : null, c.check('shine', 'Glossy shine')),
    sec('Edge', el('div.mkr-row', c.colour('borderColor', 'Edge colour')), c.range('border', 'Edge thickness', 0, 20), c.check('ring', 'Inner ring')),
    sec('Symbol', c.text('symbol', 'Letters or an emoji (up to 3)', 6, 'e.g. ★, K, 🔥'), el('div.mkr-row', c.colour('ink', 'Colour'), c.font('font', 'Font')), c.range('symSize', 'Size', 20, 80, 1, '%'), c.range('dy', 'Up or down', -40, 40)),
    sec('Glow', el('div.mkr-row', c.colour('glowColor', 'Glow colour')), c.range('glow', 'Glow', 0, 28), c.check('sparkles', 'Sparkles'))
  ];
  const me = () => ST.me?.user || {};
  const face = (url, px, frame) => el('span.k-face.mkr-face' + (frame ? '.lk-pic' : ''), { style: { width: px + 'px', height: px + 'px', fontSize: px * .4 + 'px', ...(frame ? { '--lk-img': `url("${url}")` } : {}) } },
    me().avatar ? el('img', { src: me().avatar, alt: '', referrerpolicy: 'no-referrer' }) : el('b', { text: (me().name || '?').charAt(0).toUpperCase() }));
  const badgePreviews = url => [
    el('div.mkr-p.dark', el('small', { text: 'In chat' }), el('span.mkr-line', face(url, 28), el('b', { text: me().name || 'Your name' }), el('img.lk-badge', { src: url, alt: '' }), el('span.muted', { text: 'hey, chapter 40 was wild' }))),
    el('div.mkr-p.light', el('small', { text: 'On a light theme' }), el('span.mkr-line', el('b', { text: me().name || 'Your name' }), el('img.lk-badge', { src: url, alt: '' }))),
    el('div.mkr-p.dark', el('small', { text: 'Profile and shop' }), el('span.mkr-line.big', el('b', { text: me().name || 'Your name' }), el('img.lk-badge', { src: url, alt: '' })), el('img.mkr-big', { src: url, alt: '' }))
  ];

  // ---------- frames: 512 × 512, around a profile picture ----------
  // The picture sits in the middle: the frame shows 48% bigger than it (koins.css .lk-pic), so its edge is at 173 of 256.
  const EDGE = 173;
  const ringFill = (ctx, o, rin, rout) => {
    if (o.fill === 'solid') return o.a;
    if (o.fill === 'radial') { const g = ctx.createRadialGradient(256, 256, rin, 256, 256, rout); g.addColorStop(0, o.a); g.addColorStop(.5, o.b); g.addColorStop(1, o.c); return g; }
    const g = ctx.createConicGradient(o.angle * Math.PI / 180, 256, 256); g.addColorStop(0, o.a); g.addColorStop(.33, o.b); g.addColorStop(.66, o.c); g.addColorStop(1, o.a); return g;
  };
  function drawFrame(ctx, o) {
    const rin = EDGE - 6, rout = EDGE + o.thick, mid = (rin + rout) / 2, w = rout - rin;
    ctx.save();
    if (o.glow > 0) { ctx.shadowColor = o.glowColor; ctx.shadowBlur = o.glow; }
    ctx.fillStyle = ringFill(ctx, o, rin, rout); ctx.strokeStyle = ctx.fillStyle;
    const annulus = (r1, r2) => { const p = new Path2D(); p.arc(256, 256, r2, 0, Math.PI * 2); p.arc(256, 256, r1, 0, Math.PI * 2, true); ctx.fill(p); };
    const around = (n, f) => { for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / n + o.turn * Math.PI / 180; f(256 + mid * Math.cos(a), 256 + mid * Math.sin(a), a); } };
    if (o.style === 'solid') annulus(rin, rout);
    else if (o.style === 'double') { annulus(rin, rin + w * .38); annulus(rout - w * .38, rout); }
    else if (o.style === 'dashed') { ctx.lineWidth = w; ctx.setLineDash([o.count > 0 ? 2 * Math.PI * mid / (o.count * 2) : 20]); ctx.beginPath(); ctx.arc(256, 256, mid, 0, Math.PI * 2); ctx.stroke(); }
    else if (o.style === 'beads') { annulus(rin, rin + Math.max(4, w * .18)); const n = Math.max(8, Math.round(2 * Math.PI * mid / (w * 1.05))); around(n, (x, y) => { ctx.beginPath(); ctx.arc(x, y, w * .45, 0, Math.PI * 2); ctx.fill(); }); }
    else if (o.style === 'petals') { const n = Math.max(8, Math.round(2 * Math.PI * mid / (w * .9))); around(n, (x, y, a) => { ctx.beginPath(); ctx.ellipse(x, y, w * .62, w * .32, a, 0, Math.PI * 2); ctx.fill(); }); annulus(rin, rin + Math.max(4, w * .2)); }
    else if (o.style === 'thorns') { annulus(rin, rin + w * .35); const n = Math.max(10, Math.round(2 * Math.PI * rout / (w * .7))); for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / n + o.turn * Math.PI / 180, s = Math.PI / n;
      ctx.beginPath(); ctx.moveTo(256 + (rin + w * .3) * Math.cos(a - s), 256 + (rin + w * .3) * Math.sin(a - s)); ctx.lineTo(256 + rout * Math.cos(a), 256 + rout * Math.sin(a)); ctx.lineTo(256 + (rin + w * .3) * Math.cos(a + s), 256 + (rin + w * .3) * Math.sin(a + s)); ctx.fill(); } }
    else if (o.style === 'lace') { annulus(rin, rin + w * .45); const n = Math.max(12, Math.round(2 * Math.PI * (rin + w * .45) / (w * .55))); for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / n, r = rin + w * .45; ctx.beginPath(); ctx.arc(256 + r * Math.cos(a), 256 + r * Math.sin(a), w * .32, 0, Math.PI * 2); ctx.fill(); } }
    ctx.restore();
    if (o.edge) { ctx.save(); ctx.strokeStyle = o.edgeColor; ctx.lineWidth = 3; ctx.globalAlpha = .9; ctx.beginPath(); ctx.arc(256, 256, rin + 1.5, 0, Math.PI * 2); ctx.stroke(); if (o.style === 'solid' || o.style === 'double') { ctx.beginPath(); ctx.arc(256, 256, rout - 1.5, 0, Math.PI * 2); ctx.stroke(); } ctx.restore(); }
    if (o.shine) { ctx.save(); ctx.globalCompositeOperation = 'source-atop'; const g = ctx.createLinearGradient(0, 60, 0, 300); g.addColorStop(0, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 300); ctx.restore(); }
    // ornaments: emoji or symbols, around the ring or at a few places
    const orn = [...(o.orn || '')].slice(0, 2).join('');
    if (orn && o.ornCount > 0) {
      const at = { around: [...Array(o.ornCount)].map((_, i) => -90 + i * 360 / o.ornCount), top: o.ornCount === 1 ? [-90] : [...Array(o.ornCount)].map((_, i) => -150 + i * 120 / (o.ornCount - 1)),
        sides: [180, 0], 'top and bottom': [-90, 90], corners: [-135, -45, 45, 135] }[o.ornAt] || [-90];
      ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `${o.ornSize}px ${stack('Segoe')}`; ctx.fillStyle = o.edgeColor; ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 6;
      for (const d of at) { const a = (d + o.turn) * Math.PI / 180, r = rout - w * .2 + o.ornOut; ctx.save(); ctx.translate(256 + r * Math.cos(a), 256 + r * Math.sin(a)); if (o.ornTurn) ctx.rotate(a + Math.PI / 2); ctx.fillText(orn, 0, 0); ctx.restore(); }
      ctx.restore();
    }
    // the middle stays see-through, whatever was drawn
    ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); ctx.arc(256, 256, EDGE - 7, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  const FRAME = { style: 'solid', fill: 'conic', a: '#ff6fb1', b: '#8a5cff', c: '#38d6ff', angle: 0, thick: 26, glow: 18, glowColor: '#ff6fb1', edge: true, edgeColor: '#ffffff', shine: true, count: 24, turn: 0,
    orn: '', ornCount: 1, ornAt: 'top', ornSize: 64, ornOut: 0, ornTurn: false };
  const FRAME_PRESETS = [
    ['Prism', {}],
    ['Gold crown', { fill: 'conic', a: '#ffe08a', b: '#b37a12', c: '#fff3c4', glowColor: '#ffb020', orn: '👑', ornCount: 1, ornAt: 'top', ornSize: 92, ornOut: 18 }],
    ['Sakura', { style: 'petals', fill: 'radial', a: '#ffd0e4', b: '#ff7fb6', c: '#ff4f9a', thick: 40, glowColor: '#ff7fb6', orn: '🌸', ornCount: 3, ornAt: 'top', ornSize: 52 }],
    ['Neon', { style: 'double', fill: 'conic', a: '#00f0ff', b: '#ff2bd6', c: '#7a00ff', thick: 30, glow: 30, glowColor: '#00f0ff', shine: false, edge: false }],
    ['Pearls', { style: 'beads', fill: 'radial', a: '#ffffff', b: '#e9e4f5', c: '#b9b0d0', thick: 30, glow: 8, glowColor: '#ffffff', shine: true }],
    ['Thorns', { style: 'thorns', fill: 'conic', a: '#2a0f22', b: '#ff2a55', c: '#140603', thick: 50, glowColor: '#ff2a55', orn: '🥀', ornCount: 1, ornAt: 'top', ornSize: 60 }],
    ['Angel', { style: 'lace', fill: 'radial', a: '#ffffff', b: '#fff6d8', c: '#ffe08a', thick: 36, glowColor: '#fff3c4', orn: '🪽', ornCount: 2, ornAt: 'sides', ornSize: 96, ornTurn: false, ornOut: 10 }],
    ['Stars', { style: 'dashed', fill: 'conic', a: '#8f7dff', b: '#38d6ff', c: '#ff7fb6', count: 18, thick: 16, orn: '✦', ornCount: 8, ornAt: 'around', ornSize: 40, ornOut: 14 }]
  ];
  const FRAME_STYLES = [['solid', 'Ring'], ['double', 'Double'], ['dashed', 'Dashes'], ['beads', 'Beads'], ['petals', 'Petals'], ['thorns', 'Thorns'], ['lace', 'Lace']];
  const frameShuffle = o => { const h = rnd(0, 360); return { ...o, style: pickOf(FRAME_STYLES)[0], fill: pickOf(['conic', 'radial', 'solid']), a: toHex(hsl(h, 85, 62)), b: toHex(hsl(h + pickOf([40, 120, 180]), 85, 55)), c: toHex(hsl(h + pickOf([-60, 240]), 80, 60)),
    thick: Math.round(rnd(14, 48)), glow: Math.round(rnd(0, 26)), glowColor: toHex(hsl(h, 90, 62)), shine: Math.random() < .6, turn: Math.round(rnd(0, 12)) * 15,
    orn: pickOf(['', '', '👑', '🌸', '✦', '⭐', '❄', '🔥', '💎', '🦋', '🪽']), ornCount: pickOf([1, 2, 3, 6, 8]), ornAt: pickOf(['top', 'around', 'sides', 'top and bottom']) }; };
  const framePanel = (c, o) => [
    sec('Style', c.seg('style', FRAME_STYLES), c.range('thick', 'Thickness', 8, 60), o.style === 'dashed' ? c.range('count', 'Dashes', 6, 48) : null, c.range('turn', 'Turn', 0, 180, 5, '°')),
    sec('Colour', c.seg('fill', [['conic', 'All the way round'], ['radial', 'Inside to outside'], ['solid', 'One colour']]),
      el('div.mkr-row', c.colour('a', 'Colour 1'), o.fill !== 'solid' ? c.colour('b', 'Colour 2') : null, o.fill !== 'solid' ? c.colour('c', 'Colour 3') : null), o.fill === 'conic' ? c.range('angle', 'Start', 0, 360, 5, '°') : null,
      c.check('shine', 'Shine from above'), el('div.mkr-row', c.check('edge', 'Fine edge'), c.colour('edgeColor', 'Edge and symbols'))),
    sec('Glow', el('div.mkr-row', c.colour('glowColor', 'Glow colour')), c.range('glow', 'Glow', 0, 34)),
    sec('Ornaments', c.text('orn', 'An emoji or symbol', 4, 'e.g. 👑, 🌸, ✦'), c.seg('ornAt', [['top', 'Top'], ['around', 'All around'], ['sides', 'Sides'], ['top and bottom', 'Top and bottom'], ['corners', 'Corners']]),
      o.ornAt === 'top' || o.ornAt === 'around' ? c.range('ornCount', 'How many', 1, 16) : null, c.range('ornSize', 'Size', 20, 120), c.range('ornOut', 'Further out', -20, 40), c.check('ornTurn', 'Turn with the ring'))
  ];
  const framePreviews = url => [
    el('div.mkr-p.dark', el('small', { text: 'In chat' }), el('span.mkr-line', face(url, 32, true), el('b', { text: me().name || 'Your name' }), el('span.muted', { text: 'who’s reading tonight?' }))),
    el('div.mkr-p.dark', el('small', { text: 'Shop and friends' }), el('span.mkr-line', face(url, 64, true))),
    el('div.mkr-p.light', el('small', { text: 'Profile' }), el('span.mkr-line.center', face(url, 110, true)))
  ];

  const sec = (title, ...kids) => el('div.mkr-sec', el('b', { text: title }), ...kids);
  // ST.picMaker('badge' | 'frame', { use(file) }) → { el }
  ST.picMaker = (kind, { use }) => kind === 'frame'
    ? maker({ size: 512, draw: drawFrame, start: FRAME, presets: FRAME_PRESETS, shuffle: frameShuffle, panel: framePanel, previews: framePreviews, limit: 400 * 1024, use, title: 'Frame',
      tip: 'The middle stays see-through for the profile picture. Thin, bright rings look best small; ornaments stand out on profiles.' })
    : maker({ size: 256, draw: drawBadge, start: BADGE, presets: BADGE_PRESETS, shuffle: badgeShuffle, panel: badgePanel, previews: badgePreviews, limit: 200 * 1024, use, title: 'Badge',
      tip: 'Badges show small next to names, so a bold shape and a big symbol read best. Check the chat preview.' });
})();
