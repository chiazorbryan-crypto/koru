// Koru Forge: things that stay editable: bubbles, text and sound effects, placed pictures, effect lines, poseable figures, panels.
'use strict';
(function () {
  const F = window.FORGE;
  F.FONTS = [['Comic Sans MS', 'Comic'], ['Segoe Print', 'Handwritten'], ['Ink Free', 'Inky'], ['Segoe Script', 'Script'], ['Trebuchet MS', 'Clean'], ['Arial', 'Plain'], ['Arial Black', 'Heavy'], ['Impact', 'Impact'], ['Bahnschrift', 'Modern'], ['Georgia', 'Book'], ['Gabriola', 'Elegant'], ['Consolas', 'Machine']];
  const font = (t, size) => `${t.italic ? 'italic ' : ''}${t.bold ? '700 ' : '400 '}${size}px "${t.font || 'Comic Sans MS'}", "Comic Sans MS", "Segoe UI", sans-serif`;
  const meas = F.canvas(8, 8).getContext('2d');

  // ---------- text ----------
  // words, and for scripts written without spaces the places a line may break. A leading \u2060 means no space before it.
  const JOIN = '\u2060', seg = window.Intl?.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
  const split = p => p.split(/\s+/).filter(Boolean).flatMap(w => {
    if (!seg || !/[\u0e00-\u0eff\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(w)) return [w];
    const o = []; for (const { segment: s } of seg.segment(w)) { if (o.length && /^[\p{P}\u30fc\u3005]+$/u.test(s) && !/^[\u300c\u300e\uff08(]/.test(s)) o[o.length - 1] += s; else o.push((o.length ? JOIN : '') + s); } return o;
  });
  const shout = t => t.upper ? String(t.text).toLocaleUpperCase() : String(t.text);
  // lines of text that fit a shape. room(y0, y1) gives the width there.
  function wrap(t, size, room, maxH) {
    meas.font = font(t, size); if ('letterSpacing' in meas) meas.letterSpacing = (t.spacing || 0) + 'px';
    const lh = size * (t.lead || 1.18), paras = shout(t).split('\n'), words = []; paras.forEach((p, i) => { if (i) words.push('\n'); words.push(...split(p)); if (!p.trim() && i < paras.length - 1 && paras.length > 1) words.push(''); });
    const W = s => meas.measureText(s).width, sp = W(' ');
    for (let n = 1; n <= 80; n++) {
      const H = n * lh; if (H > maxH + .5) return null;
      const lines = []; let i = 0, ok = true;
      for (let k = 0; k < n && i < words.length; k++) {
        const y0 = -H / 2 + k * lh, w = room(y0, y0 + lh); let line = '', lw = 0;
        while (i < words.length) { if (words[i] === '\n') { i++; break; } const gl = words[i][0] === JOIN, wd = gl ? words[i].slice(1) : words[i], ww = W(wd), nw = lw ? lw + (gl ? 0 : sp) + ww : ww; if (nw > w) { if (!lw) ok = false; break; } line += (line && !gl ? ' ' : '') + wd; lw = nw; i++; if (words[i] === '\n') { i++; break; } }
        if (!ok) break; lines.push(line);
      }
      if (ok && i >= words.length) return { lines, lh };
    }
    return null;
  }
  // the biggest size, up to the chosen one, at which the words fit
  F.fitText = (t, room, maxH) => {
    let lo = 6, hi = t.size || 40, best = null, at = lo; const r0 = wrap(t, hi, room, maxH); if (r0) return { ...r0, size: hi };
    for (let i = 0; i < 9; i++) { const s = (lo + hi) / 2, r = wrap(t, s, room, maxH); if (r) { best = r; at = s; lo = s; } else hi = s; }
    if (best) return { ...best, size: at };
    const r = wrap(t, 6, () => 1e9, 1e9); return { ...(r || { lines: [shout(t)], lh: 7 }), size: 6, tight: true };
  };
  function textLines(ctx, t, fit, cx, cy, boxW) {
    ctx.font = font(t, fit.size); if ('letterSpacing' in ctx) ctx.letterSpacing = (t.spacing || 0) + 'px'; ctx.textBaseline = 'middle'; ctx.textAlign = t.align || 'center';
    const x = t.align === 'left' ? cx - boxW / 2 : t.align === 'right' ? cx + boxW / 2 : cx, y0 = cy - (fit.lines.length - 1) * fit.lh / 2;
    fit.lines.forEach((s, i) => { const y = y0 + i * fit.lh + fit.size * .04; if (t.outline > 0) { ctx.lineJoin = 'round'; ctx.lineWidth = t.outline * 2; ctx.strokeStyle = t.outColor || '#ffffff'; ctx.strokeText(s, x, y); } ctx.fillStyle = t.color || '#111111'; ctx.fillText(s, x, y); });
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }

  // ---------- bubbles ----------
  F.BUBBLES = [['oval', 'Speech'], ['round', 'Rounded box'], ['cloud', 'Thought'], ['burst', 'Shout'], ['whisper', 'Whisper'], ['wobble', 'Scared'], ['electric', 'Phone or robot'], ['spikes', 'Tense lines'], ['double', 'Double line'], ['caption', 'Caption box'], ['none', 'Text only']];
  const EDGE = 96;
  function outline(kind, w, h, seed = 1) {
    const p = new Path2D(), a = w / 2, b = h / 2, r = F.rng(seed * 101 + 3), TAU = Math.PI * 2;
    const sup = (q, n = 2.5) => { const c = Math.cos(q), s = Math.sin(q); return [Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * a, Math.sign(s) * Math.pow(Math.abs(s), 2 / n) * b]; };
    if (kind === 'round' || kind === 'caption') { const k = kind === 'caption' ? Math.min(6, a, b) : Math.min(a, b, Math.min(w, h) * .32); p.roundRect(-a, -b, w, h, k); }
    else if (kind === 'cloud') { const n = F.clamp(Math.round((w + h) / 90), 7, 18); const pts = Array.from({ length: n }, (_, i) => { const q = i / n * TAU; return [Math.cos(q) * a * .86, Math.sin(q) * b * .84]; }); p.moveTo(...pts[0]); for (let i = 0; i < n; i++) { const [x, y] = pts[i], [X, Y] = pts[(i + 1) % n], mx = (x + X) / 2, my = (y + Y) / 2, d = Math.hypot(mx, my) || 1, out = F.dist(x, y, X, Y) * .62; p.quadraticCurveTo(mx + mx / d * out, my + my / d * out, X, Y); } p.closePath(); }
    else if (kind === 'burst') { const n = F.clamp(Math.round((w + h) / 55), 12, 30); for (let i = 0; i < n * 2; i++) { const q = i / (n * 2) * TAU, k = i % 2 ? .8 - r() * .06 : 1 + r() * .22; p.lineTo(Math.cos(q) * a * k, Math.sin(q) * b * k); } p.closePath(); }
    else if (kind === 'wobble') { for (let i = 0; i <= EDGE; i++) { const q = i / EDGE * TAU, k = 1 + Math.sin(q * 17) * .025 + Math.sin(q * 7 + seed) * .02, [x, y] = sup(q); p.lineTo(x * k, y * k); } p.closePath(); }
    else if (kind === 'electric') { const n = 22; for (let i = 0; i < n * 2; i++) { const q = i / (n * 2) * TAU, [x, y] = sup(q, 3.4), k = i % 2 ? .91 : 1.04; p.lineTo(x * k, y * k); } p.closePath(); }
    else { const n = kind === 'spikes' ? 2 : 2.5; for (let i = 0; i <= EDGE; i++) p.lineTo(...sup(i / EDGE * TAU, n)); p.closePath(); }
    return p;
  }
  // fine lines standing out all around the edge, like a held breath or a cold stare
  function spikes(l) {
    const r = F.rng((l.seed || 1) * 53 + 11), a = l.w / 2, b = l.h / 2, lw = Math.max(1, l.line ?? 5), per = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b))), n = F.clamp(Math.round(per / (lw * 1.25)), 60, 900), p = new Path2D(), reach = Math.min(a, b);
    for (let i = 0; i < n; i++) {
      const q = (i + (r() - .5) * .9) / n * Math.PI * 2, c = Math.cos(q), s = Math.sin(q), x = c * a, y = s * b, L = Math.hypot(b * c, a * s) || 1, nx = b * c / L, ny = a * s / L, out = reach * (r() < .16 ? .2 + r() * .24 : .04 + r() * .13), inn = reach * (.03 + r() * .1), w = lw * (.3 + r() * .42);
      p.moveTo(x - nx * inn, y - ny * inn); p.lineTo(x - ny * w / 2, y + nx * w / 2); p.lineTo(x + nx * out, y + ny * out); p.lineTo(x + ny * w / 2, y - nx * w / 2); p.closePath();
    }
    return p;
  }
  function tailPath(l, t) {   // t: { x, y, bend } in the bubble's own space
    const w = l.w, h = l.h, d = Math.hypot(t.x / (w / 2), t.y / (h / 2)) || 1, q = Math.atan2(t.y / h, t.x / w), bx = Math.cos(q) * w * .5 * .66, by = Math.sin(q) * h * .5 * .66, L = Math.hypot(t.x - bx, t.y - by); if (d < 1.02 || L < 6) return null;
    const nx = -(t.y - by) / L, ny = (t.x - bx) / L, k = (t.width || Math.min(w, h) * .2) / 2, bend = (t.bend || 0) * L * .5, mx = (bx + t.x) / 2 + nx * bend, my = (by + t.y) / 2 + ny * bend, p = new Path2D();
    if (l.kind === 'electric') { p.moveTo(bx + nx * k, by + ny * k); p.lineTo(mx + nx * k * .9, my + ny * k * .9); p.lineTo(mx + nx * k * .1 + (t.x - bx) * .1, my + ny * k * .1 + (t.y - by) * .1); p.lineTo(t.x, t.y); p.lineTo(mx - nx * k * .9, my - ny * k * .9); p.lineTo(mx - nx * k * .1, my - ny * k * .1); p.lineTo(bx - nx * k, by - ny * k); p.closePath(); return p; }
    p.moveTo(bx + nx * k, by + ny * k); p.quadraticCurveTo(mx + nx * k * .55, my + ny * k * .55, t.x, t.y); p.quadraticCurveTo(mx - nx * k * .55, my - ny * k * .55, bx - nx * k, by - ny * k); p.closePath(); return p;
  }
  function puffs(l, t) { const w = l.w, h = l.h, q = Math.atan2(t.y / h, t.x / w), bx = Math.cos(q) * w * .5, by = Math.sin(q) * h * .5, r = Math.min(w, h) * .1, p = new Path2D(); for (const [k, s] of [[.18, 1], [.55, .68], [.9, .42]]) { const x = F.lerp(bx, t.x, k), y = F.lerp(by, t.y, k); p.moveTo(x + r * s, y); p.ellipse(x, y, r * s, r * s * .85, 0, 0, 7); } return p; }
  F.bubbleShape = l => { const body = l.kind === 'none' ? null : outline(l.kind, l.w, l.h, l.seed || 1), tails = l.kind === 'none' || l.kind === 'caption' ? [] : (l.tails || []).map(t => l.kind === 'cloud' ? puffs(l, t) : tailPath(l, t)).filter(Boolean); return { body, tails }; };
  F.bubbleText = l => {
    const pad = l.kind === 'burst' || l.kind === 'cloud' ? .74 : l.kind === 'caption' || l.kind === 'round' || l.kind === 'none' ? .9 : .84, a = l.w / 2 * pad, b = l.h / 2 * pad;
    const room = ['caption', 'round', 'none'].includes(l.kind) ? () => a * 2 : (y0, y1) => { const y = Math.min(1, Math.max(Math.abs(y0), Math.abs(y1)) * .88 / b); return 2 * a * Math.pow(Math.max(0, 1 - Math.pow(y, 2.4)), 1 / 2.4); };
    const key = l.kind + '|' + l.w + '|' + l.h + '|' + JSON.stringify(l.style); let f = fits.get(key); if (!f) { f = F.fitText(l.style, room, b * 2); if (fits.size > 600) fits.clear(); fits.set(key, f); } return f;
  };
  const fits = new Map(); F.fontsChanged = () => fits.clear(); document.fonts?.addEventListener?.('loadingdone', F.fontsChanged);
  function bubble(ctx, l, env, part) {
    ctx.save(); ctx.translate(l.x, l.y); if (l.rot) ctx.rotate(l.rot);
    const { body, tails } = F.bubbleShape(l), lw = l.line ?? 5;
    if (body && part !== 'text' && l.kind === 'spikes') {
      if (part !== 'line' && l.bg) { ctx.fillStyle = l.bg; for (const t of tails) ctx.fill(t); ctx.fill(body); }
      if (part !== 'fill' && lw > 0) { ctx.fillStyle = l.color || '#111111'; ctx.fill(spikes(l)); }
    } else if (body && part !== 'text') {
      if (part !== 'fill' && lw > 0 && l.kind === 'double') { for (const [c, w] of [[l.color || '#111111', 6], [l.bg || '#ffffff', 4], [l.color || '#111111', 2]]) { ctx.strokeStyle = c; ctx.lineWidth = lw * w; ctx.lineJoin = 'round'; for (const t of tails) ctx.stroke(t); ctx.stroke(body); } }
      else if (part !== 'fill' && lw > 0) { ctx.strokeStyle = l.color || '#111111'; ctx.lineWidth = lw * 2; ctx.lineJoin = l.kind === 'burst' || l.kind === 'electric' ? 'miter' : 'round'; ctx.miterLimit = 6; if (l.kind === 'whisper') ctx.setLineDash([lw * 3, lw * 2.6]); for (const t of tails) ctx.stroke(t); ctx.stroke(body); ctx.setLineDash([]); }
      if (part !== 'line' && l.bg) { ctx.fillStyle = l.bg; for (const t of tails) ctx.fill(t); ctx.fill(body); }
    }
    if ((!part || part === 'text') && l.style.text && env.editing !== l.id) textLines(ctx, l.style, F.bubbleText(l), 0, 0, l.w * .84);
    ctx.restore();
  }

  // ---------- free text and sound effects ----------
  // style: text, font, size, color, color2 (gradient), outline, outColor, outline2, out2Color, skew, arc, grow, shake, align, spacing
  F.textLayout = l => {
    const t = l.style, lines = shout(t).split('\n'), size = t.size || 120, lh = size * (t.lead || 1.05); meas.font = font(t, size);
    const rows = lines.map(s => { let x = 0; const n = [...s].length, g = [...s].map((ch, i) => { const k = 1 + (t.grow || 0) * (n > 1 ? i / (n - 1) - .5 : 0) * 1.2, w = (meas.measureText(ch).width + (t.spacing || 0)) * k, o = { ch, x: x + w / 2, k, w }; x += w; return o; }); return { g, w: x }; });
    const W = Math.max(10, ...rows.map(r => r.w)), H = rows.length * lh; return { rows, lh, w: W, h: H, size };
  };
  function freeText(ctx, l, env) {
    if (env.editing === l.id) return; const t = l.style, o = F.textLayout(l), r = F.rng((l.seed || 1) * 37);
    ctx.save(); ctx.translate(l.x, l.y); if (l.rot) ctx.rotate(l.rot); ctx.scale((l.sx ?? 1), (l.sy ?? 1)); if (t.skew) ctx.transform(1, 0, -t.skew, 1, 0, 0);
    ctx.font = font(t, o.size); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    const list = []; o.rows.forEach((row, i) => { const y = (i - (o.rows.length - 1) / 2) * o.lh, x0 = t.align === 'left' ? -o.w / 2 : t.align === 'right' ? o.w / 2 - row.w : -row.w / 2; for (const g of row.g) { let x = x0 + g.x, yy = y, q = (r() - .5) * (t.shake || 0), dy = (r() - .5) * (t.shake || 0) * o.size * .35; if (t.arc) { const R = o.w / (t.arc * 2.2), a = x / R; x = Math.sin(a) * R; yy += R - Math.cos(a) * R; q += a; } list.push({ ...g, x, y: yy + dy, q }); } });
    const each = fn => { for (const g of list) { ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.q); ctx.scale(g.k, g.k); fn(g); ctx.restore(); } };
    if (t.outline2 > 0) { ctx.strokeStyle = t.out2Color || '#111111'; each(g => { ctx.lineWidth = ((t.outline || 0) + t.outline2) * 2 / g.k; ctx.strokeText(g.ch, 0, 0); }); }
    if (t.outline > 0) { ctx.strokeStyle = t.outColor || '#ffffff'; each(g => { ctx.lineWidth = t.outline * 2 / g.k; ctx.strokeText(g.ch, 0, 0); }); }
    each(() => 0); let fill = t.color || '#111111';
    each(g => { if (t.color2) { fill = ctx.createLinearGradient(0, -o.size / 2, 0, o.size / 2); fill.addColorStop(.1, t.color || '#111111'); fill.addColorStop(.9, t.color2); } ctx.fillStyle = fill; ctx.fillText(g.ch, 0, 0); });
    ctx.restore();
  }
  F.SFX = [
    { name: 'Boom', style: { text: 'BOOM!', font: 'Impact', size: 220, color: '#ffd23e', color2: '#ff5a1f', outline: 10, outColor: '#111111', outline2: 8, out2Color: '#ffffff', skew: .12, shake: .25, grow: .2 } },
    { name: 'Slash', style: { text: 'SLASH', font: 'Segoe Script', bold: true, size: 190, color: '#ffffff', outline: 12, outColor: '#111111', skew: .5, grow: .7 } },
    { name: 'Crash', style: { text: 'CRASH', font: 'Arial Black', size: 190, color: '#ff3b3b', outline: 12, outColor: '#ffffff', outline2: 7, out2Color: '#111111', shake: .5 } },
    { name: 'Whisper', style: { text: 'psst…', font: 'Ink Free', size: 90, color: '#555a70' } },
    { name: 'Heartbeat', style: { text: 'ba-dump', font: 'Segoe Print', bold: true, size: 120, color: '#e0446d', outline: 6, outColor: '#ffffff', arc: .5 } },
    { name: 'Glow', style: { text: 'SHIINE', font: 'Bahnschrift', size: 150, color: '#ffffff', color2: '#8fe9ff', outline: 8, outColor: '#2b6cff', spacing: 14 } },
    { name: 'Creepy', style: { text: 'creeeak', font: 'Segoe Print', size: 130, color: '#111111', shake: .7, grow: -.6 } },
    { name: 'Impact', style: { text: 'THUD', font: 'Impact', size: 240, color: '#111111', outline: 10, outColor: '#ffffff', skew: -.08 } }
  ];

  // ---------- effects: drawn from settings, so they can always be changed ----------
  F.FX = [['focus', 'Focus lines'], ['speed', 'Speed lines'], ['flash', 'Flash'], ['tone', 'Tone fade'], ['rain', 'Rain'], ['snow', 'Snow'], ['sparks', 'Sparks'], ['gradient', 'Colour fade']];
  F.fxDefaults = (kind, page) => ({ kind, p: { x: page.w / 2, y: Math.min(page.h / 2, 1200), n: kind === 'rain' ? 160 : kind === 'snow' ? 150 : kind === 'sparks' ? 60 : 140, inner: .32, len: .45, thick: kind === 'rain' ? 3 : 9, angle: kind === 'speed' ? 0 : kind === 'rain' ? 1.35 : kind === 'gradient' || kind === 'tone' ? Math.PI / 2 : 0, color: kind === 'gradient' ? '#1b2a6b' : kind === 'snow' || kind === 'sparks' ? '#ffffff' : '#111111', color2: kind === 'gradient' ? 'none' : '#ffffff', seed: 1 }, box: null });
  F.fxBox = (l, page, parent) => l.box || (parent?.pts ? F.polyBox(parent.pts) : { x: 0, y: 0, w: page.w, h: Math.min(page.h, page.w * 1.5) });
  function effect(ctx, l, env) {
    const p = l.p, b = l.box || env.boxOf?.(l) || { x: 0, y: 0, w: 1600, h: 2400 }, r = F.rng(p.seed * 7919 + 13), R = Math.hypot(b.w, b.h) * .75;
    ctx.save(); ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip(); ctx.fillStyle = p.color; ctx.strokeStyle = p.color;
    if (p.kind === 'focus' || l.kind === 'focus') { ctx.beginPath(); for (let i = 0; i < p.n; i++) { const a = (i + r() * .9) / p.n * Math.PI * 2, d = Math.min(b.w, b.h) * p.inner * (1 + (r() - .35) * p.len), t = p.thick * (.3 + r()) / R * 1.6; ctx.moveTo(p.x + Math.cos(a) * d * b.w / Math.max(b.w, b.h) * 1.15, p.y + Math.sin(a) * d * b.h / Math.max(b.w, b.h) * 1.15); ctx.lineTo(p.x + Math.cos(a - t) * R * 2, p.y + Math.sin(a - t) * R * 2); ctx.lineTo(p.x + Math.cos(a + t) * R * 2, p.y + Math.sin(a + t) * R * 2); } ctx.fill(); }
    else if (l.kind === 'speed') { ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.rotate(p.angle); ctx.beginPath(); for (let i = 0; i < p.n; i++) { const y = (r() - .5) * R * 2, L = R * 2 * (p.len + r() * (1 - p.len)), s = r() < .5 ? -1 : 1, x = s * R, t = p.thick * (.15 + r() * .6); ctx.moveTo(x, y - t); ctx.lineTo(x - s * L, y); ctx.lineTo(x, y + t); } ctx.fill(); }
    else if (l.kind === 'flash') { ctx.fillStyle = p.color; ctx.fillRect(b.x, b.y, b.w, b.h); ctx.fillStyle = p.color2 || '#ffffff'; ctx.beginPath(); const n = Math.max(12, p.n >> 1); for (let i = 0; i < n * 2; i++) { const a = i / (n * 2) * Math.PI * 2, d = Math.min(b.w, b.h) * (i % 2 ? p.inner * (.85 + r() * .2) : p.inner * (1.15 + r() * p.len * 1.4)); ctx.lineTo(p.x + Math.cos(a) * d * b.w / Math.min(b.w, b.h), p.y + Math.sin(a) * d * b.h / Math.min(b.w, b.h)); } ctx.fill(); }
    else if (l.kind === 'tone') { const q = Math.max(8, p.thick * 2), ca = Math.cos(p.angle), sa = Math.sin(p.angle), half = (Math.abs(b.w * ca) + Math.abs(b.h * sa)) / 2, cx = b.x + b.w / 2, cy = b.y + b.h / 2; ctx.beginPath(); for (let y = Math.floor(b.y / q) * q, j = 0; y < b.y + b.h + q; y += q / 2, j++) for (let x = Math.floor(b.x / q) * q + (j % 2 ? q / 2 : 0); x < b.x + b.w + q; x += q) { const t = ((x - cx) * ca + (y - cy) * sa) / half / 2 + .5, rad = q * .72 * Math.sqrt(F.clamp((t - p.inner * .6) / (1 - p.inner * .6), 0, 1)) * (p.len + .55); if (rad > .4) { ctx.moveTo(x + rad, y); ctx.arc(x, y, Math.min(rad, q), 0, 7); } } ctx.fill(); }
    else if (l.kind === 'rain') { ctx.lineCap = 'round'; ctx.lineWidth = p.thick; ctx.globalAlpha *= .7; ctx.beginPath(); for (let i = 0; i < p.n; i++) { const x = b.x + r() * b.w * 1.4 - b.w * .2, y = b.y + r() * b.h, L = b.h * .12 * (.4 + p.len + r()); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(p.angle) * L, y + Math.sin(p.angle) * L); } ctx.stroke(); }
    else if (l.kind === 'snow') { for (let i = 0; i < p.n; i++) { const s = p.thick * (.2 + r() * r() * 2); ctx.globalAlpha = .4 + r() * .6; ctx.beginPath(); ctx.arc(b.x + r() * b.w, b.y + r() * b.h, s, 0, 7); ctx.fill(); } }
    else if (l.kind === 'sparks') { for (let i = 0; i < p.n; i++) { const x = b.x + r() * b.w, y = b.y + r() * b.h, s = p.thick * (.6 + r() * r() * 6); ctx.beginPath(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, d = k % 2 ? s * .15 : s; ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); } ctx.fill(); } }
    else if (l.kind === 'gradient') { const ca = Math.cos(p.angle), sa = Math.sin(p.angle), h = (Math.abs(b.w * ca) + Math.abs(b.h * sa)) / 2, cx = b.x + b.w / 2, cy = b.y + b.h / 2, g = ctx.createLinearGradient(cx - ca * h, cy - sa * h, cx + ca * h, cy + sa * h), [R0, G0, B0] = F.hexRgb(p.color); g.addColorStop(0, p.color); g.addColorStop(1, p.color2 === 'none' ? `rgba(${R0},${G0},${B0},0)` : p.color2 || '#ffffff'); ctx.fillStyle = g; ctx.fillRect(b.x, b.y, b.w, b.h); }
    ctx.restore();
  }

  // ---------- poseable figure: real 3D directions, so it can be turned ----------
  // each bone has a length and a direction; a joint is where its parent bone ends
  F.BONES = { spine: ['hips', 1.15], neck: ['spine', .34], head: ['neck', .52], shL: ['spine', .48], armL: ['shL', .78], foreL: ['armL', .72], handL: ['foreL', .22], shR: ['spine', .48], armR: ['shR', .78], foreR: ['armR', .72], handR: ['foreR', .22], hipL: ['hips', .24], thighL: ['hipL', 1.06], shinL: ['thighL', 1], footL: ['shinL', .34], hipR: ['hips', .24], thighR: ['hipR', 1.06], shinR: ['thighR', 1], footR: ['shinR', .34] };
  const N = v => { const d = Math.hypot(...v) || 1; return v.map(x => x / d); };
  const P = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, N(v)]));
  const STAND = { spine: [0, -1, 0], neck: [0, -1, .08], head: [0, -1, .05], shL: [1, .1, 0], armL: [.18, 1, 0], foreL: [.06, 1, .12], handL: [0, 1, .1], shR: [-1, .1, 0], armR: [-.18, 1, 0], foreR: [-.06, 1, .12], handR: [0, 1, .1], hipL: [1, .2, 0], thighL: [.06, 1, .02], shinL: [0, 1, -.04], footL: [.15, .35, 1], hipR: [-1, .2, 0], thighR: [-.06, 1, .02], shinR: [0, 1, -.04], footR: [-.15, .35, 1] };
  const pz = (name, o) => ({ name, pose: P({ ...STAND, ...o }) });
  F.POSES = [
    pz('Standing', {}),
    pz('Walking', { thighL: [.05, 1, .5], shinL: [0, 1, -.1], thighR: [-.05, 1, -.35], shinR: [0, 1, -.6], armL: [.1, 1, -.45], foreL: [0, 1, -.05], armR: [-.1, 1, .45], foreR: [0, .9, .55] }),
    pz('Running', { spine: [0, -1, .25], neck: [0, -1, .3], thighL: [.05, .5, 1], shinL: [0, 1, -.25], thighR: [-.05, 1, -.55], shinR: [0, .2, -1], armL: [.2, .8, -.8], foreL: [.1, .5, .9], armR: [-.2, .9, .6], foreR: [0, -.5, 1] }),
    pz('Sitting', { thighL: [.2, .12, 1], shinL: [0, 1, .05], thighR: [-.2, .12, 1], shinR: [0, 1, .05], armL: [.15, 1, .35], foreL: [0, .35, 1], armR: [-.15, 1, .35], foreR: [0, .35, 1] }),
    pz('Punch', { spine: [.1, -1, .25], armR: [-.2, .05, 1], foreR: [.1, 0, 1], armL: [.3, 1, .1], foreL: [-.25, -.7, .8], thighL: [.25, 1, .55], shinL: [0, 1, -.1], thighR: [-.25, 1, -.5], shinR: [0, 1, -.3] }),
    pz('Kick', { spine: [0, -1, -.35], thighR: [-.15, -.1, 1], shinR: [0, -.15, 1], footR: [0, -1, .3], thighL: [.05, 1, -.05], armL: [.7, .5, -.3], foreL: [.5, .1, .7], armR: [-.8, .4, -.2], foreR: [-.3, -.3, .8] }),
    pz('Jump', { spine: [0, -1, .1], armL: [.7, -.9, .1], foreL: [.2, -1, .1], armR: [-.7, -.9, .1], foreR: [-.2, -1, .1], thighL: [.3, .7, .7], shinL: [0, .5, -1], thighR: [-.3, .9, -.2], shinR: [0, .5, -1] }),
    pz('Arms crossed', { armL: [.3, 1, .25], foreL: [-1, -.05, .45], handL: [-1, -.2, .1], armR: [-.3, 1, .25], foreR: [1, .1, .5], handR: [1, -.2, .1] }),
    pz('Thinking', { neck: [.05, -1, .25], armR: [-.15, 1, .35], foreR: [.35, -1, .5], handR: [.1, -1, .1], armL: [.2, 1, .2], foreL: [-.95, .1, .6] }),
    pz('Pointing', { armR: [-.35, -.05, 1], foreR: [-.2, 0, 1], handR: [0, 0, 1], armL: [.35, 1, 0], foreL: [-.4, .5, .5], thighL: [.2, 1, 0], thighR: [-.2, 1, 0] }),
    pz('Waving', { armR: [-.9, -.2, .1], foreR: [-.1, -1, .1], handR: [.15, -1, 0] }),
    pz('Crying', { spine: [0, -1, .25], neck: [0, -.7, .7], head: [0, -.6, .8], armL: [.15, .9, .6], foreL: [-.35, -1, .25], armR: [-.15, .9, .6], foreR: [.35, -1, .25] }),
    pz('Kneeling', { thighL: [.15, 1, .25], shinL: [0, .12, -1], footL: [0, .2, -1], thighR: [-.1, .15, 1], shinR: [0, 1, 0], armR: [-.1, .9, .55], foreR: [0, .6, .8] }),
    pz('Lying down', { spine: [-1, 0, 0], neck: [-1, 0, .1], head: [-1, 0, .05], shL: [0, 0, 1], shR: [0, 0, -1], armL: [.9, .05, .3], foreL: [1, .05, 0], armR: [.9, .05, -.3], foreR: [1, .05, 0], hipL: [0, 0, 1], hipR: [0, 0, -1], thighL: [1, -.1, .05], shinL: [1, .1, 0], footL: [.3, -1, 0], thighR: [1, -.1, -.05], shinR: [1, .1, 0], footR: [.3, -1, 0] }),
    pz('Hero landing', { spine: [0, -.8, .75], neck: [0, -.9, .3], thighL: [.4, .2, 1], shinL: [.1, 1, -.15], thighR: [-.3, 1, -.2], shinR: [0, .15, -1], footR: [0, .3, -1], armR: [-.1, 1, .5], foreR: [0, 1, .3], armL: [.8, -.5, -.6], foreL: [.5, -.7, -.5] }),
    pz('Sword ready', { armR: [-.1, .7, .8], foreR: [.3, -.1, 1], armL: [.1, .8, .7], foreL: [-.35, .1, 1], thighL: [.3, 1, .35], thighR: [-.3, 1, -.4], shinR: [0, 1, -.25] })
  ];
  const rot = ([x, y, z], yaw, pitch) => { const a = Math.cos(yaw), b = Math.sin(yaw), X = x * a + z * b, Z = -x * b + z * a, c = Math.cos(pitch), d = Math.sin(pitch); return [X, y * c - Z * d, y * d + Z * c]; };
  F.joints = l => { const j = { hips: [0, 0, 0] }, u = l.size / 4.6, { yaw = 0, pitch = 0 } = l; for (const [k, [par, len]] of Object.entries(F.BONES)) { const d = rot(l.pose[k], yaw, pitch), L = len * u * (l.build?.[k] || 1) * (k === 'head' ? (l.head || 1) : 1), p = j[par]; j[k] = [p[0] + d[0] * L, p[1] + d[1] * L, p[2] + d[2] * L]; } return j; };
  const THICK = { spine: .42, neck: .16, shL: .17, shR: .17, armL: .17, armR: .17, foreL: .14, foreR: .14, handL: .13, handR: .13, hipL: .22, hipR: .22, thighL: .24, thighR: .24, shinL: .18, shinR: .18, footL: .12, footR: .12 };
  function figure(ctx, l) {
    const j = F.joints(l), u = l.size / 4.6, w = l.wide || 1; ctx.save(); ctx.translate(l.x, l.y); ctx.globalAlpha *= l.ghost ?? 1;
    const parts = Object.entries(F.BONES).map(([k, [par]]) => ({ k, a: j[par], b: j[k], z: (j[par][2] + j[k][2]) / 2 })); parts.push({ k: 'chest', z: (j.spine[2] + j.hips[2]) / 2 });
    parts.sort((p, q) => p.z - q.z);
    const line = l.color || '#4d7dff', skin = l.skin || '#e9eefc';
    const cap = (a, b, ra, rb) => { const q = Math.atan2(b[1] - a[1], b[0] - a[0]), p = new Path2D(); p.arc(a[0], a[1], ra, q + Math.PI / 2, q - Math.PI / 2); p.arc(b[0], b[1], rb, q - Math.PI / 2, q + Math.PI / 2); p.closePath(); return p; };
    for (const s of parts) {
      ctx.lineWidth = u * .045; ctx.strokeStyle = line; ctx.fillStyle = skin;
      if (s.k === 'spine' || s.k === 'shL' || s.k === 'shR' || s.k === 'hipL' || s.k === 'hipR') continue;
      let p;
      if (s.k === 'chest') { p = new Path2D(); const m = t => [F.lerp(j.hips[0], j.spine[0], t), F.lerp(j.hips[1], j.spine[1], t)], g = [j.shL, j.shR, j.hipR, j.hipL], r = [.19, .19, .25, .25].map(v => v * u * w); const hull = []; g.forEach((q, i) => { for (let a = 0; a < 12; a++) hull.push([q[0] + Math.cos(a / 6 * Math.PI) * r[i], q[1] + Math.sin(a / 6 * Math.PI) * r[i]]); }); for (const t of [.25, .6]) { const q = m(t); for (let a = 0; a < 12; a++) hull.push([q[0] + Math.cos(a / 6 * Math.PI) * u * .33 * w, q[1] + Math.sin(a / 6 * Math.PI) * u * .33 * w]); } const h = F.hull(hull); p = F.polyPath(h); }
      else if (s.k === 'head') { const c = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], L = F.dist(...s.a, 0, 0) && Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]), q = Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]); p = new Path2D(); p.ellipse(c[0], c[1], L * .62, L * .48, q, 0, 7); }
      else { const r = (THICK[s.k] || .15) * u * w, [ra, rb] = /thigh/.test(s.k) ? [r, r * .72] : /shin/.test(s.k) ? [r * .95, r * .55] : /arm/.test(s.k) ? [r, r * .8] : /fore/.test(s.k) ? [r, r * .62] : [r * .75, r * .8]; p = cap(s.a, s.b, ra, rb); }
      ctx.fill(p); ctx.stroke(p);
      if (s.k === 'head') {   // which way it faces
        const c = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]), f = rot([0, 0, 1], l.yaw || 0, l.pitch || 0), up = [(s.b[0] - s.a[0]) / L, (s.b[1] - s.a[1]) / L], side = rot([1, 0, 0], l.yaw || 0, l.pitch || 0);
        ctx.lineWidth = u * .03; ctx.beginPath(); if (f[2] > -.15) { const ex = k => [c[0] + f[0] * L * .46 + side[0] * L * .2 * k, c[1] + f[1] * L * .4 + side[1] * L * .2 * k + up[1] * -L * .02]; for (const k of [-1, 1]) { const e = ex(k); ctx.moveTo(e[0] + L * .05, e[1]); ctx.arc(e[0], e[1], L * .05, 0, 7); } const nX = c[0] + f[0] * L * .52, nY = c[1] + f[1] * L * .45 - up[1] * L * .16; ctx.moveTo(nX, nY - L * .05); ctx.lineTo(nX + f[0] * L * .06, nY + L * .03); } ctx.stroke();
      }
    }
    ctx.restore();
  }
  F.hull = pts => { const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), x = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = []; for (const q of p) { while (lo.length > 1 && x(lo.at(-2), lo.at(-1), q) <= 0) lo.pop(); lo.push(q); } for (const q of p.reverse()) { while (up.length > 1 && x(up.at(-2), up.at(-1), q) <= 0) up.pop(); up.push(q); } lo.pop(); up.pop(); return [...lo, ...up]; };
  // drag a joint: its bone turns, and what hangs from it turns along
  F.dragJoint = (l, k, X, Y) => {
    if (k === 'hips') { l.x = X; l.y = Y; return; }
    const j = F.joints(l), [par, len] = F.BONES[k], a = j[par], u = l.size / 4.6, L = len * u * (l.build?.[k] || 1) * (k === 'head' ? (l.head || 1) : 1); let dx = X - l.x - a[0], dy = Y - l.y - a[1]; const d = Math.hypot(dx, dy); if (d > L) { dx *= L / d; dy *= L / d; }
    const was = [j[k][0] - a[0], j[k][1] - a[1], j[k][2] - a[2]], z = Math.sqrt(Math.max(0, L * L - dx * dx - dy * dy)) * (was[2] < 0 ? -1 : 1), v = N([dx, dy, z]), w = N(was);
    // the turn that takes w to v
    const c = [w[1] * v[2] - w[2] * v[1], w[2] * v[0] - w[0] * v[2], w[0] * v[1] - w[1] * v[0]], s = Math.hypot(...c), co = w[0] * v[0] + w[1] * v[1] + w[2] * v[2]; if (s < 1e-6) return; const ax = c.map(q => q / s);
    const turn = q => { const dt = ax[0] * q[0] + ax[1] * q[1] + ax[2] * q[2], cr = [ax[1] * q[2] - ax[2] * q[1], ax[2] * q[0] - ax[0] * q[2], ax[0] * q[1] - ax[1] * q[0]]; return q.map((n, i) => n * co + cr[i] * s + ax[i] * dt * (1 - co)); };
    const back = q => { const p = -(l.pitch || 0), [x, y, zz] = q, cc = Math.cos(p), dd = Math.sin(p), y1 = y * cc - zz * dd, z1 = y * dd + zz * cc, yw = -(l.yaw || 0), e = Math.cos(yw), f = Math.sin(yw); return [x * e + z1 * f, y1, -x * f + z1 * e]; };
    const under = b => b === k || (F.BONES[b][0] !== 'hips' && under(F.BONES[b][0]));
    for (const b of Object.keys(F.BONES)) if (under(b)) l.pose[b] = N(back(turn(rot(l.pose[b], l.yaw || 0, l.pitch || 0))));
  };

  // ---------- pictures ----------
  F.images = new Map();   // asset id -> ImageBitmap or canvas
  function picture(ctx, l, env) {
    const im = F.images.get(l.asset); ctx.save(); ctx.translate(l.x, l.y); if (l.rot) ctx.rotate(l.rot); ctx.scale(l.fx ? -1 : 1, l.fy ? -1 : 1); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    if (im) { const c = l.crop || { x: 0, y: 0, w: 1, h: 1 }; ctx.drawImage(im, c.x * im.width, c.y * im.height, c.w * im.width, c.h * im.height, -l.w / 2, -l.h / 2, l.w, l.h); }
    else { env.missingImage?.(l.asset); ctx.fillStyle = 'rgba(120,120,160,.25)'; ctx.fillRect(-l.w / 2, -l.h / 2, l.w, l.h); }
    ctx.restore();
  }
  F.drawObject = (ctx, l, env = {}) => {
    if (l.type === 'bubble') bubble(ctx, l, env);
    else if (l.type === 'text') freeText(ctx, l, env);
    else if (l.type === 'image') picture(ctx, l, env);
    else if (l.type === 'fx') effect(ctx, l, env);
    else if (l.type === 'pose') figure(ctx, l);
    else if (l.type === 'fill') { ctx.fillStyle = l.color; ctx.fillRect(-1e5, -1e5, 2e5, 2e5); }
  };
  // joined bubbles are drawn as one shape: every line first, then every fill (see F.drawLayers)
  F.drawBubbles = (ctx, list, env) => { for (const l of list) bubble(ctx, l, env, 'line'); for (const l of list) bubble(ctx, l, env, 'fill'); for (const l of list) bubble(ctx, l, env, 'text'); };
  F.objBox = l => {   // its box before turning, around (x, y)
    if (l.type === 'bubble' || l.type === 'image') return { w: l.w, h: l.h };
    if (l.type === 'text') { const o = F.textLayout(l); return { w: (o.w + o.size * .2) * Math.abs(l.sx ?? 1), h: (o.h + o.size * .1) * Math.abs(l.sy ?? 1) }; }
    if (l.type === 'pose') return { w: l.size * .7, h: l.size * 1.1 };
    return null;
  };
  F.hit = (l, x, y) => { const b = F.objBox(l); if (!b) return false; let dx = x - l.x, dy = y - l.y; if (l.rot) { const c = Math.cos(-l.rot), s = Math.sin(-l.rot); [dx, dy] = [dx * c - dy * s, dx * s + dy * c]; } if (l.type === 'pose') { const j = F.joints(l); return Object.values(j).some(q => F.dist(q[0], q[1], dx, dy) < l.size * .07); } if (Math.abs(dx) <= b.w / 2 && Math.abs(dy) <= b.h / 2) return true; return l.type === 'bubble' && (l.tails || []).some(t => F.dist(t.x, t.y, dx, dy) < 30); };

  // ---------- panels ----------
  F.polyBox = pts => { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }; };
  F.polyArea = pts => Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  F.inPoly = (pts, x, y) => { let r = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [c, d] = pts[j]; if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) r = !r; } return r; };
  F.panel = (pts, more = {}) => F.layer('panel', { pts, border: 6, color: '#111111', bg: '#ffffff', ...more });
  // cut a shape along the line a-b, leaving a gap
  F.cutPoly = (pts, a, b, gap = 24) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 4) return null; const nx = -dy / L, ny = dx / L, side = (p, o) => (p[0] - a[0]) * nx + (p[1] - a[1]) * ny - o;
    const half = (o, sg) => { const r = []; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], s = side(p, o) * sg, t = side(q, o) * sg; if (s >= 0) r.push(p); if ((s > 0 && t < 0) || (s < 0 && t > 0)) { const k = s / (s - t); r.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]); } } return r; };
    const A = half(-gap / 2, -1), B = half(gap / 2, 1); return A.length > 2 && B.length > 2 && F.polyArea(A) > 900 && F.polyArea(B) > 900 ? [A, B] : null;
  };
  // layouts as fractions of the page inside its margin. Koru's own.
  F.LAYOUTS = [
    ['Full page', [[0, 0, 1, 1]]], ['Two', [[0, 0, 1, .5], [0, .5, 1, .5]]], ['Three rows', [[0, 0, 1, .33], [0, .33, 1, .34], [0, .67, 1, .33]]],
    ['Wide and two', [[0, 0, 1, .42], [0, .42, .5, .58], [.5, .42, .5, .58]]], ['Two and wide', [[0, 0, .5, .4], [.5, 0, .5, .4], [0, .4, 1, .6]]],
    ['Four', [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]]], ['Tall and three', [[0, 0, .42, 1], [.42, 0, .58, .33], [.42, .33, .58, .34], [.42, .67, .58, .33]]],
    ['Five', [[0, 0, .6, .33], [.6, 0, .4, .33], [0, .33, 1, .3], [0, .63, .4, .37], [.4, .63, .6, .37]]], ['Six', [[0, 0, .5, .33], [.5, 0, .5, .33], [0, .33, .5, .34], [.5, .33, .5, .34], [0, .67, .5, .33], [.5, .67, .5, .33]]],
    ['Talk', [[0, 0, 1, .3], [0, .3, .33, .22], [.33, .3, .34, .22], [.67, .3, .33, .22], [0, .52, 1, .48]]],
    ['Slanted', [{ p: [[0, 0], [1, 0], [1, .28], [0, .4]] }, { p: [[0, .4], [1, .28], [1, .68], [0, .6]] }, { p: [[0, .6], [1, .68], [1, 1], [0, 1]] }]],
    ['Action', [{ p: [[0, 0], [.6, 0], [.42, .38], [0, .44]] }, { p: [[.6, 0], [1, 0], [1, .33], [.42, .38]] }, { p: [[0, .44], [.42, .38], [1, .33], [1, .7], [0, .62]] }, { p: [[0, .62], [.5, .66], [.4, 1], [0, 1]] }, { p: [[.5, .66], [1, .7], [1, 1], [.4, 1]] }]],
    ['Big moment', [[0, 0, 1, .68], [0, .68, .33, .32], [.33, .68, .34, .32], [.67, .68, .33, .32]]], ['Nine', Array.from({ length: 9 }, (_, i) => [(i % 3) / 3, ((i / 3) | 0) / 3, 1 / 3, 1 / 3])]
  ];
  F.SCROLL_LAYOUTS = [
    ['One', [[.06, 0, .88, 900]], 900], ['Edge to edge', [[0, 0, 1, 1000]], 1000], ['Two slow', [[.06, 0, .88, 760], [.06, 1160, .88, 760]], 1920], ['Left then right', [[.04, 0, .62, 640], [.34, 800, .62, 640]], 1440],
    ['Tall', [[.12, 0, .76, 1800]], 1800], ['Beat', [[.06, 0, .88, 700], [.3, 900, .4, 360], [.06, 1460, .88, 700]], 2160], ['Side by side', [[.05, 0, .43, 620], [.52, 0, .43, 620]], 620], ['Slanted', [{ p: [[0, 0], [1, 120], [1, 820], [0, 940]] }], 940]
  ];
  F.layoutPanels = (lay, page, { margin = page.w * .05, gap = page.w * .016, border = 6 } = {}) => {
    const W = page.w - margin * 2, H = page.h - margin * 2, g = gap / 2, edge = v => v <= .001 || v >= .999;
    return lay.map(r => {
      if (r.p) { const c = r.p.reduce((a, p) => [a[0] + p[0] / r.p.length, a[1] + p[1] / r.p.length], [0, 0]); return F.panel(F.inset(r.p.map(([x, y]) => [margin + x * W, margin + y * H]), (A, B) => { const on = (k, v, M, S) => Math.abs(A[k] - (M + v * S)) < 1 && Math.abs(B[k] - (M + v * S)) < 1; return on(0, 0, margin, W) || on(0, 1, margin, W) || on(1, 0, margin, H) || on(1, 1, margin, H) ? 0 : g; }), { border }); }
      const [x, y, w, h] = r, x0 = margin + x * W + (edge(x) ? 0 : g), y0 = margin + y * H + (edge(y) ? 0 : g), x1 = margin + (x + w) * W - (edge(x + w) ? 0 : g), y1 = margin + (y + h) * H - (edge(y + h) ? 0 : g);
      return F.panel([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], { border });
    });
  };
  // move each side of a shape inwards by by(a, b)
  F.inset = (pts, by) => {
    const n = pts.length, sg = pts.reduce((a, p, i) => { const q = pts[(i + 1) % n]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) > 0 ? 1 : -1;
    const L = pts.map((p, i) => { const q = pts[(i + 1) % n], d = F.dist(...p, ...q) || 1, k = by(p, q), nx = -(q[1] - p[1]) / d * sg * k, ny = (q[0] - p[0]) / d * sg * k; return [[p[0] + nx, p[1] + ny], [q[0] + nx, q[1] + ny]]; });
    return pts.map((_, i) => { const [a, b] = L[(i + n - 1) % n], [c, d] = L[i], x = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0]); if (Math.abs(x) < 1e-6) return c; const t = ((a[0] - c[0]) * (c[1] - d[1]) - (a[1] - c[1]) * (c[0] - d[0])) / x; return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]; });
  };
  F.scrollPanels = (lay, page, y0) => lay.map(r => r.p ? F.panel(r.p.map(([x, y]) => [x * page.w, y0 + y])) : F.panel([[r[0] * page.w, y0 + r[1]], [(r[0] + r[2]) * page.w, y0 + r[1]], [(r[0] + r[2]) * page.w, y0 + r[1] + r[3]], [r[0] * page.w, y0 + r[1] + r[3]]]));
  F.newBubble = (kind, x, y, page, text = '') => F.layer('bubble', { kind, x, y, w: page.w * (kind === 'caption' ? .36 : .28), h: page.w * (kind === 'caption' ? .1 : .17), rot: 0, seed: 1 + (Math.random() * 50 | 0), line: kind === 'none' ? 0 : Math.max(3, Math.round(page.w / 320)), bg: kind === 'caption' ? '#fff7d6' : '#ffffff', color: '#111111', tails: ['caption', 'none', 'spikes'].includes(kind) ? [] : [{ x: page.w * .06, y: page.w * .16, bend: .2 }], style: { text, font: 'Comic Sans MS', size: Math.round(page.w / 34), color: '#111111', align: 'center', upper: false, bold: kind === 'burst' } });
})();
