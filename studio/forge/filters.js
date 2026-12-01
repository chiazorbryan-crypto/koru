// Koru Forge: changing what's already painted (colours, blur, outlines, scanned lines), the gradient tool, selection sizes and the list of steps.
'use strict';
(function () {
  const F = window.FORGE, { el } = K, { num, tick, colorIn } = F.ui, C = F.clamp;
  const each = (d, fn) => { for (let i = 0; i < d.length; i += 4) if (d[i + 3]) fn(d, i); };
  const toHsl = (r, g, b) => { const M = Math.max(r, g, b), m = Math.min(r, g, b), l = (M + m) / 2, d = M - m; if (!d) return [0, 0, l]; const s = d / (1 - Math.abs(2 * l - 1)), h = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h / 6, s, l]; };
  const fromHsl = (h, s, l) => { const c = (1 - Math.abs(2 * l - 1)) * s, k = ((h % 1) + 1) % 1 * 6, x = c * (1 - Math.abs(k % 2 - 1)), m = l - c / 2, [r, g, b] = k < 1 ? [c, x, 0] : k < 2 ? [x, c, 0] : k < 3 ? [0, c, x] : k < 4 ? [0, x, c] : k < 5 ? [x, 0, c] : [c, 0, x]; return [(r + m) * 255, (g + m) * 255, (b + m) * 255]; };
  const pixels = (c, fn) => { const x = F.cx(c), im = x.getImageData(0, 0, c.width, c.height); fn(im.data, c.width, c.height); x.putImageData(im, 0, 0); return c; };
  const blurred = (c, r) => { const o = F.canvas(c.width, c.height), x = F.cx(o); x.filter = `blur(${r}px)`; x.drawImage(c, 0, 0); return o; };
  // each: fields [key, label, min, max, start, unit], pad = how far it can reach outside the art, run(canvas, values, scale) -> canvas
  const LIST = F.FILTERS = [
    { id: 'hsl', name: 'Hue, strength, brightness', fields: [['h', 'Hue', -180, 180, 0, '°'], ['s', 'Strength', -100, 100, 0, '%'], ['l', 'Brightness', -100, 100, 0, '%']], run: (c, v) => pixels(c, d => each(d, (d, i) => { let [h, s, l] = toHsl(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255); h += v.h / 360; s = C(s * (1 + v.s / 100), 0, 1); l = v.l < 0 ? l * (1 + v.l / 100) : l + (1 - l) * v.l / 100; [d[i], d[i + 1], d[i + 2]] = fromHsl(h, s, l); })) },
    { id: 'contrast', name: 'Contrast', fields: [['c', 'Contrast', -100, 100, 25, '%'], ['b', 'Brightness', -100, 100, 0, '%']], run: (c, v) => pixels(c, d => { const k = v.c < 0 ? 1 + v.c / 100 : 1 + v.c / 34, b = v.b * 1.28; each(d, (d, i) => { for (let j = 0; j < 3; j++) d[i + j] = (d[i + j] - 128) * k + 128 + b; }); }) },
    { id: 'colour', name: 'One colour', fields: [['k', 'Amount', 0, 100, 100, '%']], color: '#3a5fa8', run: (c, v) => pixels(c, d => { const [r, g, b] = F.hexRgb(v.color).map(x => x / 255), [h, s] = toHsl(r, g, b), k = v.k / 100; each(d, (d, i) => { const l = (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) / 255, o = fromHsl(h, s, l); for (let j = 0; j < 3; j++) d[i + j] += (o[j] - d[i + j]) * k; }); }) },
    { id: 'grey', name: 'Black and white', fields: [['t', 'Hard edge', 0, 100, 0, '%']], run: (c, v) => pixels(c, d => { const k = v.t / 100, f = 1 + k * k * 60; each(d, (d, i) => { const l = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; d[i] = d[i + 1] = d[i + 2] = (l - 128) * f + 128; }); }) },
    { id: 'invert', name: 'Invert colours', fields: [], run: c => pixels(c, d => each(d, (d, i) => { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; })) },
    { id: 'blur', name: 'Blur', pad: v => v.r * 3 + 4, fields: [['r', 'Size', 1, 80, 8, ' px']], run: (c, v, k) => blurred(c, v.r * k) },
    { id: 'motion', name: 'Motion blur', pad: v => v.r + 4, fields: [['r', 'Length', 2, 160, 40, ' px'], ['a', 'Angle', -90, 90, 0, '°']], run: (c, v, k) => { const o = F.canvas(c.width, c.height), x = F.cx(o), L = v.r * k, n = Math.max(2, Math.min(48, Math.ceil(L))), a = v.a * Math.PI / 180; for (let i = 0; i < n; i++) { const t = (i / (n - 1) - .5) * L; x.globalAlpha = 1 / (i + 1); x.globalCompositeOperation = 'source-over'; x.drawImage(c, Math.cos(a) * t, Math.sin(a) * t); } return o; } },
    { id: 'sharp', name: 'Sharpen', fields: [['k', 'Amount', 0, 200, 60, '%']], run: (c, v, k) => { const s = F.cx(blurred(c, Math.max(.6, 1.4 * k))).getImageData(0, 0, c.width, c.height).data; return pixels(c, d => { const q = v.k / 100; each(d, (d, i) => { if (s[i + 3] > 8) for (let j = 0; j < 3; j++) d[i + j] += (d[i + j] - s[i + j]) * q; }); }); } },
    { id: 'lines', name: 'Lines from a scan', help: 'Turns white paper see-through and keeps the pencil or ink.', fields: [['w', 'Paper', 100, 255, 235, ''], ['b', 'Ink', 0, 160, 60, '']], color: '#111111', run: (c, v) => pixels(c, d => { const [r, g, b] = F.hexRgb(v.color), w = Math.max(v.w, v.b + 4); for (let i = 0; i < d.length; i += 4) { const l = (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) * d[i + 3] / 255 + 255 - d[i + 3]; d[i + 3] = C((w - l) / (w - v.b), 0, 1) * 255; d[i] = r; d[i + 1] = g; d[i + 2] = b; } }) },
    { id: 'outline', name: 'Outline', pad: v => v.r + 6, fields: [['r', 'Thickness', 1, 60, 8, ' px']], color: '#ffffff', extra: ['under', 'Only the outline', false], run: (c, v, k) => { const o = F.canvas(c.width, c.height), x = F.cx(o), R = Math.max(.5, v.r * k), n = Math.max(12, Math.min(72, Math.ceil(R * 4))); for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; x.drawImage(c, Math.cos(a) * R, Math.sin(a) * R); } for (let q = R - 2; q > 0; q -= Math.max(2, R / 6)) for (let i = 0; i < 16; i++) x.drawImage(c, Math.cos(i / 8 * Math.PI) * q, Math.sin(i / 8 * Math.PI) * q); x.globalCompositeOperation = 'source-in'; x.fillStyle = v.color; x.fillRect(0, 0, o.width, o.height); x.globalCompositeOperation = v.under ? 'destination-out' : 'source-over'; x.drawImage(c, 0, 0); return o; } },
    { id: 'glow', name: 'Soft glow', pad: v => v.r * 3 + 4, fields: [['r', 'Size', 2, 80, 18, ' px'], ['k', 'Amount', 10, 300, 120, '%']], color: '#fff2b0', run: (c, v, k) => { const t = F.canvas(c.width, c.height), y = F.cx(t); y.drawImage(c, 0, 0); y.globalCompositeOperation = 'source-in'; y.fillStyle = v.color; y.fillRect(0, 0, t.width, t.height); const g = blurred(t, v.r * k), o = F.canvas(c.width, c.height), x = F.cx(o); for (let a = v.k / 100; a > 0; a--) { x.globalAlpha = Math.min(1, a); x.drawImage(g, 0, 0); } x.globalAlpha = 1; x.drawImage(c, 0, 0); return o; } },
    { id: 'pixel', name: 'Mosaic', fields: [['s', 'Size', 2, 120, 24, ' px']], run: (c, v, k) => { const s = Math.max(1, v.s * k), w = Math.max(1, Math.ceil(c.width / s)), h = Math.max(1, Math.ceil(c.height / s)), t = F.canvas(w, h), y = F.cx(t); y.imageSmoothingEnabled = true; y.drawImage(c, 0, 0, w, h); const o = F.canvas(c.width, c.height), x = F.cx(o); x.imageSmoothingEnabled = false; x.drawImage(t, 0, 0, w, h, 0, 0, w * s, h * s); return o; } }
  ];
  const start = f => ({ ...Object.fromEntries(f.fields.map(q => [q[0], q[4]])), color: f.color, ...(f.extra ? { [f.extra[0]]: f.extra[2] } : {}) });
  // what a filter would work on: the painted layer, or the part of it that's selected
  function target(ed) {
    const l = ed.active; if (!l || l.type !== 'paint') { ed.say(l ? 'Pick a painted layer. Layer > Turn into a painted layer makes one of this.' : 'Pick a layer first.'); return null; } if (ed.locked(l) || !ed.shown(l)) { ed.say('This layer is locked or hidden.', 'error'); return null; }
    const ink = F.inkBox(l); if (!ink) { ed.say('This layer is empty.'); return null; } let b = ink; if (ed.sel) { const s = ed.sel.box, x = Math.max(ink.x, Math.floor(s.x)), y = Math.max(ink.y, Math.floor(s.y)), X = Math.min(ink.x + ink.w, Math.ceil(s.x + s.w)), Y = Math.min(ink.y + ink.h, Math.ceil(s.y + s.h)); if (X <= x || Y <= y) { ed.say('Nothing is painted inside the selection.'); return null; } b = { x, y, w: X - x, h: Y - y }; }
    return { l, b };
  }
  const MAXPX = 36e6;
  // the result as one undo step. Tall art is done in pieces that overlap, so it never needs one huge picture
  F.applyFilter = (ed, f, v = start(f)) => {
    const t = target(ed); if (!t) return false; const { l, b } = t, pad = Math.ceil(f.pad?.(v) || 0), step = Math.max(256, Math.floor(MAXPX / (b.w + pad * 2)) - pad * 2), src = { tiles: new Map(l.tiles) };
    const p = ed.page, full = { x: Math.max(-p.w, b.x - pad), y: Math.max(-p.h, b.y - pad) }; full.w = Math.min(p.w * 2, b.x + b.w + pad) - full.x; full.h = Math.min(p.h * 2, b.y + b.h + pad) - full.y; if (full.w < 1 || full.h < 1) return false;
    for (let y = full.y; y < full.y + full.h; y += step) {
      const h = Math.min(step, full.y + full.h - y), r = { x: full.x - pad, y: y - pad, w: full.w + pad * 2, h: h + pad * 2 }, out = f.run(F.lift(src, r), v, 1), box = { x: full.x, y, w: full.w, h };
      F.paintInto(l, box, x => { if (ed.sel) x.clip(ed.sel.path, 'evenodd'); if (l.alphaLock) { x.globalCompositeOperation = 'source-atop'; x.drawImage(out, r.x, r.y); return; } x.beginPath(); x.rect(box.x, box.y, box.w, box.h); x.clip(); x.clearRect(box.x - 1, box.y - 1, box.w + 2, box.h + 2); x.drawImage(out, r.x, r.y); });
    }
    F.tidy(l); ed.commit(f.name); return true;
  };
  F.filterBox = (ed, id) => {
    if (ed.float) ed.endFloat(true); const f = LIST.find(x => x.id === id), t = f && target(ed); if (!t) return; if (!f.fields.length && !f.color) { F.applyFilter(ed, f); return; }
    const v = { ...start(f), ...(F.prefs.filters?.[id] || {}) }, pad = Math.ceil(Math.max(...[0, f.pad?.(Object.assign({}, v, Object.fromEntries(f.fields.map(q => [q[0], q[3]]))) ) || 0].map(x => Math.min(x, Math.max(t.b.w, t.b.h) * .25)))), r = { x: t.b.x - pad, y: t.b.y - pad, w: t.b.w + pad * 2, h: t.b.h + pad * 2 }, k = Math.min(1, 360 / r.w, 420 / r.h);
    const small = F.canvas(Math.max(1, Math.round(r.w * k)), Math.max(1, Math.round(r.h * k))); F.drawLayers(F.cx(small), [{ ...t.l, opacity: 1, blend: 'source-over', clip: false, visible: true }], { s: k, ox: -r.x * k, oy: -r.y * k }, { x: 0, y: 0, w: small.width, h: small.height }, {});
    const pv = F.canvas(small.width, small.height), show = () => { const c = F.canvas(small.width, small.height); F.cx(c).drawImage(small, 0, 0); let o = c; try { o = f.run(c, v, k); } catch (e) { console.error(e); } const x = F.cx(pv); x.clearRect(0, 0, pv.width, pv.height); if (ed.sel) { x.drawImage(small, 0, 0); x.save(); x.setTransform(k, 0, 0, k, -r.x * k, -r.y * k); x.clip(ed.sel.path, 'evenodd'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, pv.width, pv.height); x.drawImage(o, 0, 0); x.restore(); } else x.drawImage(o, 0, 0); };
    let wait = 0; const soon = () => { cancelAnimationFrame(wait); wait = requestAnimationFrame(show); }; pv.className = 'fg-fpv'; show();
    const go = () => { F.prefs.filters = { ...(F.prefs.filters || {}), [id]: { ...v } }; F.savePrefs(); d.close(); try { F.applyFilter(ed, f, v); } catch (e) { ed.say('That didn\'t work: ' + e.message, 'error'); } };
    const d = F.dialog(f.name, [f.help ? el('p.muted', { text: f.help }) : null, el('div.fg-fhold', pv), ...f.fields.map(([key, label, min, max, , unit]) => num(label, v[key], min, max, x => { v[key] = x; soon(); }, { unit })), f.color ? colorIn('Colour', v.color, x => { v.color = x; soon(); }) : null, f.extra ? tick(f.extra[1], v[f.extra[0]], x => { v[f.extra[0]] = x; soon(); }) : null], { foot: [el('button.btn.primary', { type: 'button', onclick: go }, 'OK'), el('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel')] });
  };

  // ---------- gradient: drag from where it starts to where it ends ----------
  F.GRADIENTS = [['fade', 'Main colour to see-through'], ['two', 'Main to second colour'], ['round', 'Round, to see-through'], ['round2', 'Round, two colours']];
  const clear = c => { const [r, g, b] = F.hexRgb(c); return `rgba(${r},${g},${b},0)`; };
  function paint(x, kind, a, b, c1, c2) { const R = Math.max(1, F.dist(...a, ...b)), g = kind.startsWith('round') ? x.createRadialGradient(...a, 0, ...a, R) : x.createLinearGradient(...a, ...b); g.addColorStop(0, c1); g.addColorStop(1, kind === 'fade' || kind === 'round' ? clear(c1) : c2); return g; }
  F.gradientBox = (ed, x, y) => { const p = ed.page, panel = ed.panelAt(x, y), q = ed.sel ? ed.sel.box : panel ? F.polyBox(panel.pts) : ed.region(x, y); return { box: ed.clipBox(q), panel: ed.sel ? null : panel }; };
  F.TOOLS.gradient = {
    down(ed, g) { if (ed.float) ed.endFloat(true); if (!ed.paintLayer()) return false; },
    up(ed, g, e) {
      if (F.dist(g.X, g.Y, g.X0, g.Y0) < 4) return; const l = ed.paintLayer(); if (!l) return; let end = [g.x, g.y]; if (e.shiftKey) end = Math.abs(g.x - g.x0) > Math.abs(g.y - g.y0) ? [g.x, g.y0] : [g.x0, g.y];
      const { box, panel } = F.gradientBox(ed, g.x0, g.y0); if (!box) return; const path = panel && F.polyPath(panel.pts);
      F.paintInto(l, box, x => { if (ed.sel) x.clip(ed.sel.path, 'evenodd'); else if (path) x.clip(path); if (l.alphaLock) x.globalCompositeOperation = 'source-atop'; x.fillStyle = paint(x, ed.opt.gradient || 'fade', [g.x0, g.y0], end, ed.color, ed.color2); x.fillRect(box.x, box.y, box.w, box.h); }); F.tidy(l); ed.used(ed.color); ed.commit('Gradient');
    },
    over(ed, g, x) { const a = ed.view.out(g.x0, g.y0), b = ed.view.out(g.x, g.y); x.beginPath(); x.moveTo(...a); x.lineTo(...b); x.lineWidth = 4; x.strokeStyle = '#000'; x.stroke(); x.lineWidth = 2; x.strokeStyle = '#fff'; x.stroke(); for (const [q, c] of [[a, ed.color], [b, /2|two/.test(ed.opt.gradient || '') ? ed.color2 : '#fff']]) { x.beginPath(); x.arc(...q, 7, 0, 7); x.fillStyle = c; x.fill(); x.strokeStyle = '#000'; x.stroke(); } }
  };
  F.gradientArt = (kind, c1, c2) => { const c = F.canvas(120, 36), x = F.cx(c); for (let i = 0; i < 30; i++) for (let j = 0; j < 9; j++) { x.fillStyle = (i + j) % 2 ? '#fff' : '#d4d4d4'; x.fillRect(i * 4, j * 4, 4, 4); } x.fillStyle = paint(x, kind, kind.startsWith('round') ? [60, 18] : [8, 18], kind.startsWith('round') ? [108, 18] : [112, 18], c1, c2); x.fillRect(0, 0, 120, 36); c.style.width = '56px'; c.style.height = '18px'; c.style.justifySelf = 'end'; return c; };

  // ---------- selection: bigger, smaller, the layer's art ----------
  F.resizeSel = (ed, by) => {
    if (!ed.sel || !by) return; const p = ed.page, b = ed.sel.box, m = Math.abs(by) + 2, x0 = Math.floor(b.x - m), y0 = Math.floor(b.y - m), k = Math.min(1, 3000 / Math.max(b.w + m * 2, b.h + m * 2)), w = Math.ceil((b.w + m * 2) * k) + 2, h = Math.ceil((b.h + m * 2) * k) + 2, c = F.canvas(w, h), x = F.cx(c);
    x.setTransform(k, 0, 0, k, -x0 * k, -y0 * k); x.fill(ed.sel.path, 'evenodd'); x.lineWidth = Math.abs(by) * 2; x.lineJoin = 'round'; if (by < 0) x.globalCompositeOperation = 'destination-out'; x.stroke(ed.sel.path);
    const d = x.getImageData(0, 0, w, h).data, mask = new Uint8Array(w * h); for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3] > 127 ? 1 : 0; ed.setSel(F.trace({ mask, w, h }).map(l => l.map(([X, Y]) => [X / k + x0, Y / k + y0])));
  };
  F.selectArt = ed => {
    const l = ed.active, b = l?.type === 'paint' && F.inkBox(l); if (!b) { ed.say('Pick a painted layer with something on it.'); return; } const k = Math.min(1, 3000 / Math.max(b.w, b.h)), w = Math.ceil(b.w * k) + 4, h = Math.ceil(b.h * k) + 4, c = F.canvas(w, h); F.drawLayers(F.cx(c), [{ ...l, opacity: 1, blend: 'source-over', clip: false, visible: true }], { s: k, ox: 2 - b.x * k, oy: 2 - b.y * k }, { x: 0, y: 0, w, h }, {});
    const d = F.cx(c).getImageData(0, 0, w, h).data, mask = new Uint8Array(w * h); for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3] > 100 ? 1 : 0; ed.setSel(F.trace({ mask, w, h }).map(q => q.map(([X, Y]) => [(X - 2) / k + b.x, (Y - 2) / k + b.y])));
  };
  F.resizeSelBox = ed => { if (!ed.sel) { ed.say('Select something first.'); return; } let by = 8; const d = F.dialog('Grow or shrink the selection', [num('By', by, -200, 200, v => { by = v; }, { unit: ' px' }), el('p.muted', { text: 'Below 0 makes it smaller.' })], { foot: [el('button.btn.primary', { type: 'button', onclick: () => { d.close(); F.resizeSel(ed, by); } }, 'OK'), el('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel')] }); };

  // ---------- the steps so far: click one to go back to it ----------
  F.docks.steps = ed => {
    const box = el('div.fg-steps', { role: 'listbox', 'aria-label': 'History' }); let busy = false;
    const go = async i => { if (busy) return; busy = true; try { const d = i < ed.hist.at ? -1 : 1; for (let n = 0; n < 200 && ed.hist.at !== i && ed.hist.can(d); n++) await ed.undo(d); } finally { busy = false; paint(); } };
    function paint() { if (busy || ed.closed) return; const h = ed.hist; box.replaceChildren(...h.list.map((s, i) => el('button' + (i === h.at ? '.on' : i > h.at ? '.next' : ''), { type: 'button', role: 'option', 'aria-selected': String(i === h.at), onclick: () => go(i) }, s.label)).slice(-60)); box.lastChild && box.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }
    ed.on('change', paint); ed.on('undone', paint); paint(); return box;
  };
})();
