// Koru Forge: the panels docked at the sides. Presets of the tool, brush sizes, colour, navigator, layers, pages.
'use strict';
(function () {
  const F = window.FORGE, { el } = K, { num, pickList, btn, ic } = F.ui, D = F.docks = {};
  const boxOf = p => l => { const f = F.find(p, l.id); return F.fxBox(l, p, f?.parent); };

  // ---------- colour: a ring for the colour, a square for strength and brightness ----------
  const hsv = (r, g, b) => { r /= 255; g /= 255; b /= 255; const M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m; let h = 0; if (d) h = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h / 6, M ? d / M : 0, M]; };
  const rgb = (h, s, v) => { h = (h % 1 + 1) % 1; const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s); return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6].map(x => x * 255); };
  D.color = ed => {
    let [h, s, v] = hsv(...F.hexRgb(ed.color)), mine = false, mode = F.prefs.colNum || 'hsv';
    const wheel = el('div.fg-wheel', { tabIndex: 0, role: 'slider', 'aria-label': 'Colour', 'aria-valuemin': 0, 'aria-valuemax': 360 }), hm = el('i'), sq = el('div.fg-sv', { tabIndex: 0, role: 'slider', 'aria-label': 'Strength and brightness' }), dot = el('i'), hex = el('input.fg-hex', { type: 'text', maxLength: 7, spellcheck: false, 'aria-label': 'Colour code' }), nums = [0, 1, 2].map(i => el('input', { type: 'number', 'aria-label': 'Colour value ' + (i + 1) })), kind = el('button.fg-mini', { type: 'button', title: 'HSV or RGB' }), rec = el('div.fg-sw'), pal = el('div.fg-sw');
    wheel.append(hm, sq); sq.append(dot);
    const set = () => { mine = true; ed.setColor(F.rgbHex(...rgb(h, s, v))); mine = false; paint(); };
    const drag = (node, fn) => { node.onpointerdown = e => { e.stopPropagation(); if (node === wheel) { const r = wheel.getBoundingClientRect(), d = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) / (r.width / 2); if (d < .72 || d > 1.06) return; } node.setPointerCapture(e.pointerId); fn(e); node.onpointermove = fn; }; node.onpointerup = node.onpointercancel = () => { node.onpointermove = null; }; };
    drag(sq, e => { const r = sq.getBoundingClientRect(); s = F.clamp((e.clientX - r.left) / r.width, 0, 1); v = 1 - F.clamp((e.clientY - r.top) / r.height, 0, 1); set(); });
    drag(wheel, e => { const r = wheel.getBoundingClientRect(); h = ((Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) / Math.PI / 2) + 1) % 1; set(); });
    sq.onkeydown = e => { const d = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, .02], ArrowDown: [0, -.02] }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); s = F.clamp(s + d[0], 0, 1); v = F.clamp(v + d[1], 0, 1); set(); } };
    wheel.onkeydown = e => { if (e.target !== wheel) return; const d = { ArrowLeft: -.01, ArrowDown: -.01, ArrowRight: .01, ArrowUp: .01 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); h = (h + d + 1) % 1; set(); } };
    hex.onchange = () => { let t = hex.value.trim().replace(/^#?/, '#'); if (/^#[0-9a-f]{3}$/i.test(t)) t = '#' + [...t.slice(1)].map(c => c + c).join(''); if (/^#[0-9a-f]{6}$/i.test(t)) ed.setColor(t.toLowerCase()); else hex.value = ed.color; };
    nums.forEach((n, i) => { n.onchange = () => { const x = nums.map(q => Number(q.value) || 0); if (mode === 'rgb') ed.setColor(F.rgbHex(...x)); else { h = (x[0] % 360) / 360; s = F.clamp(x[1] / 100, 0, 1); v = F.clamp(x[2] / 100, 0, 1); set(); } }; });
    kind.onclick = () => { mode = mode === 'hsv' ? 'rgb' : 'hsv'; F.prefs.colNum = mode; F.savePrefs(); paint(); };
    const chip = (c, del) => el('button', { type: 'button', style: { background: c }, title: c + (del ? ' (right-click to remove)' : ''), 'aria-label': 'Colour ' + c, onclick: () => ed.setColor(c), oncontextmenu: e => { e.preventDefault(); del?.(); } });
    function paint() {
      if (!mine) { const n = hsv(...F.hexRgb(ed.color)); if (n[1] > 0 && n[2] > 0) h = n[0]; s = n[2] > 0 ? n[1] : s; v = n[2]; }
      sq.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${h * 360} 100% 50%))`; dot.style.left = s * 100 + '%'; dot.style.top = (1 - v) * 100 + '%'; const a = h * Math.PI * 2; hm.style.left = 50 + Math.cos(a) * 45.2 + '%'; hm.style.top = 50 + Math.sin(a) * 45.2 + '%'; wheel.setAttribute('aria-valuenow', Math.round(h * 360));
      if (document.activeElement !== hex) hex.value = ed.color; const x = mode === 'rgb' ? F.hexRgb(ed.color) : [h * 360, s * 100, v * 100]; nums.forEach((n, i) => { if (document.activeElement !== n) n.value = Math.round(x[i]); n.max = mode === 'rgb' ? 255 : i ? 100 : 360; n.min = 0; }); kind.textContent = mode.toUpperCase();
    }
    const paintRec = () => rec.replaceChildren(...ed.recent.map(c => chip(c))), paintPal = () => pal.replaceChildren(...ed.doc.swatches.map((c, i) => chip(c, () => { ed.doc.swatches.splice(i, 1); paintPal(); ed.emit('change', 'Palette'); })), el('button.add', { type: 'button', title: 'Keep this colour in the project\'s palette', 'aria-label': 'Add colour to palette', onclick: () => { if (!ed.doc.swatches.includes(ed.color) && ed.doc.swatches.length < 60) { ed.doc.swatches.push(ed.color); paintPal(); ed.emit('change', 'Palette'); } } }, ic('plus')));
    ed.on('color', paint); ed.on('recent', paintRec); paint(); paintRec(); paintPal();
    return el('div.fg-color', wheel, el('div.fg-cnum', kind, nums, hex), rec, pal);
  };
  // the main and the second colour, under the tools
  D.chips = ed => {
    const now = el('button.fg-now', { type: 'button', title: 'Main colour. Click to swap (C)', 'aria-label': 'Swap colours' }), two = el('button.fg-two', { type: 'button', title: 'Second colour. Click to swap (C)', 'aria-label': 'Second colour, swap' });
    const paint = () => { now.style.background = ed.color; two.style.background = ed.color2; }; ed.swap = () => { const c = ed.color; ed.color2 && ed.setColor(ed.color2); ed.color2 = c; F.prefs.color2 = c; F.savePrefs(); paint(); }; now.onclick = two.onclick = () => ed.swap(); ed.on('color', paint); paint();
    return el('div.fg-cc', two, now);
  };

  // ---------- presets: what the tool can be ----------
  const thumbs = new Map();
  const ink = () => document.querySelector('.forge')?.dataset.look === 'light' ? '#26262a' : '#e4e4e7';
  const brushThumb = id => {
    const k = id + ink(); if (thumbs.has(k)) return thumbs.get(k); const b = F.brush(id), c = F.canvas(150, 26), x = F.cx(c), fake = { page: { w: 512, h: 512 }, dirty() {}, view: { s: 1 }, sel: null, symmetry: null }, l = F.layer('paint');
    if (b.kind === 'blend') { x.fillStyle = ink(); for (let i = 0; i < 12; i++) { x.globalAlpha = .9 - i * .07; x.beginPath(); x.arc(14 + i * 11, 13, 9 - i * .4, 0, 7); x.fill(); } } else { const s = new F.Stroke(fake, l, { ...b, erase: false, size: F.clamp(b.size * .5, 4, 17), scatter: Math.min(b.scatter, .3) }, b.erase ? '#c98a94' : ink(), { smooth: 0, seed: 7 }); for (let i = 0; i <= 30; i++) s.add(8 + i * 4.5, 13 + Math.sin(i / 30 * 6.3) * 5, .25 + .7 * Math.sin(i / 30 * Math.PI), i * 16, true); s.end(); const t = l.tiles.get('0,0'); if (t) x.drawImage(t.cv, 0, 0); }
    thumbs.set(k, c); return c;
  };
  const pic = (w, h, fn) => { const c = F.canvas(w * 2, h * 2), x = F.cx(c); x.scale(2, 2); try { fn(x); } catch (e) { console.warn(e); } c.style.width = w + 'px'; c.style.height = h + 'px'; return c; };
  const objThumb = (l, w, h, k) => pic(w, h, x => { x.translate(w / 2, h / 2); x.scale(k, k); F.drawObject(x, { ...l, x: 0, y: 0 }, { boxOf: () => ({ x: -300, y: -200, w: 600, h: 400 }) }, { s: k * 2 }); });
  D.presets = ed => {
    const box = el('div.fg-presets'); let group = F.prefs.brushGroup || 'Ink';
    const row = (on, pict, name, fn, title) => el('button.fg-pr' + (on ? '.on' : ''), { type: 'button', title: title || name, 'aria-pressed': String(!!on), onclick: fn }, pict, el('span', { text: name }));
    const cell = (on, pict, name, fn) => el('button.fg-pc' + (on ? '.on' : ''), { type: 'button', title: name, 'aria-label': name, 'aria-pressed': String(!!on), onclick: fn }, pict, el('span', { text: name }));
    const choose = id => { const er = F.brush(id).erase; if (er) { ed.eraserId = id; F.prefs.eraser = id; } else { ed.brushId = id; F.prefs.brush = id; } F.savePrefs(); ed.setTool(er ? 'eraser' : 'brush'); ed.emit('brush'); };
    function paint() {
      const t = ed.tool, o = ed.opt, kids = [], st = box.scrollTop;
      if (t === 'brush' || t === 'eraser') {
        const cur = t === 'eraser' ? ed.eraserId : ed.brushId, groups = [...new Set(F.BRUSHES.map(b => b.group))]; if (!groups.includes(group)) group = 'Ink'; if (t === 'eraser') group = 'Eraser'; else if (group === 'Eraser') group = F.brush(cur).group;
        kids.push(el('div.fg-tabs', { role: 'tablist' }, groups.map(g => el('button' + (g === group ? '.on' : ''), { type: 'button', role: 'tab', 'aria-selected': String(g === group), onclick: () => { group = g; F.prefs.brushGroup = g; F.savePrefs(); const own = F.BRUSHES.filter(b => b.group === g); if (!own.some(b => b.id === (ed.tool === 'eraser' ? ed.eraserId : ed.brushId)) || (g === 'Eraser') !== (ed.tool === 'eraser')) choose(own[0].id); else paint(); } }, g))));
        for (const b of F.BRUSHES.filter(b => b.group === group)) kids.push(row(b.id === cur, brushThumb(b.id), b.name, () => choose(b.id)));
      } else if (t === 'bubble') { const pg = { w: 1000 }; kids.push(el('div.fg-grid', F.BUBBLES.map(([k, n]) => { const l = F.newBubble(k, 0, 0, pg, k === 'none' ? 'Abc' : ''); l.seed = 3; l.w = 300; l.h = k === 'caption' ? 130 : 190; l.tails = l.tails.map(q => ({ ...q, x: 80, y: 150 })); return cell(o.bubble === k, objThumb(l, 62, 42, .175), n, () => { ed.setOpt({ bubble: k }); paint(); }); }))); }
      else if (t === 'text') kids.push(row(o.sfx == null, el('b.fg-aa', { text: 'Abc' }), 'Plain text', () => { ed.setOpt({ sfx: null }); paint(); }), ...F.SFX.map((s, i) => row(o.sfx === i, objThumb(F.layer('text', { x: 0, y: 0, rot: 0, seed: 1, style: s.style }), 112, 34, Math.min(.16, 12 / (s.style.size * .5 + 1))), s.name, () => { ed.setOpt({ sfx: i }); paint(); })));
      else if (t === 'fx') kids.push(el('div.fg-grid', F.FX.map(([k, n]) => cell(o.fx === k, pic(62, 42, x => { x.fillStyle = '#fff'; if (['rain', 'snow', 'sparks', 'flash'].includes(k)) x.fillStyle = '#3b4252'; x.fillRect(0, 0, 62, 42); x.scale(.104, .104); const d = F.fxDefaults(k, { w: 596, h: 404 }); d.p = { ...d.p, x: 298, y: 202, n: Math.min(d.p.n, 60), ...(k === 'rain' || k === 'snow' ? { thick: (d.p.thick || 3) * 2.4 } : {}) }; F.drawObject(x, F.layer('fx', { ...d, box: { x: 0, y: 0, w: 596, h: 404 } }), {}, { s: .2 }); }), n, () => { ed.setOpt({ fx: k }); paint(); }))));
      else if (t === 'pose') kids.push(el('div.fg-grid', F.POSES.map((p, i) => cell(o.pose === i, objThumb(F.layer('pose', { x: 0, y: 0, size: 400, yaw: .25, pitch: 0, pose: p.pose }), 62, 62, .105), p.name, () => { ed.setOpt({ pose: i }); paint(); }))));
      else if (t === 'panel' || t === 'cut' || t === 'space') kids.push(F.layoutGrid(ed));
      else if (t === 'shape') for (const [k, n] of [['line', 'Straight line'], ['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['triangle', 'Triangle'], ['star', 'Star']]) kids.push(row(o.shape === k, pic(34, 20, x => { x.strokeStyle = ink(); x.lineWidth = 1.5; x.beginPath(); if (k === 'line') { x.moveTo(5, 16); x.lineTo(29, 4); } else if (k === 'rect') x.rect(6, 4, 22, 12); else if (k === 'ellipse') x.ellipse(17, 10, 12, 7, 0, 0, 7); else if (k === 'triangle') { x.moveTo(17, 3); x.lineTo(29, 17); x.lineTo(5, 17); x.closePath(); } else { for (let i = 0; i < 10; i++) { const q = i / 10 * 6.283 - 1.571, m = i % 2 ? 4 : 9; x.lineTo(17 + Math.cos(q) * m, 10 + Math.sin(q) * m); } x.closePath(); } x.stroke(); }), n, () => { ed.setOpt({ shape: k }); paint(); }));
      else if (t === 'ruler') for (const [k, n] of [['', 'Off'], ['line', 'Straight'], ['parallel', 'Parallel lines'], ['circle', 'Circles'], ['radial', 'From a point'], ['persp1', 'Perspective, 1 point'], ['persp2', 'Perspective, 2 points'], ['persp3', 'Perspective, 3 points']]) kids.push(row((ed.ruler?.type || '') === k, ic('ruler'), n, () => { ed.setRuler(k || null); paint(); ed.repaintOpts?.(); }));
      else if (t === 'gradient') for (const [k, n] of F.GRADIENTS) kids.push(row((o.gradient || 'fade') === k, F.gradientArt(k, ed.color, ed.color2), n, () => { ed.setOpt({ gradient: k }); paint(); }));
      else if (t === 'fill') for (const [k, n] of [['all', 'Look at all layers'], ['layer', 'Look at this layer only'], ['ref', 'Look at reference layers']]) kids.push(row(o.fillRef === k, ic('fill'), n, () => { ed.setOpt({ fillRef: k }); paint(); }));
      else if (['marquee', 'lasso', 'wand'].includes(t)) for (const [k, n] of [['marquee', 'Box'], ['lasso', 'Freehand'], ['wand', 'By colour']]) kids.push(row(t === k, ic(k), n, () => ed.setTool(k)));
      else if (['hand', 'zoom', 'turn'].includes(t)) for (const [k, n] of [['hand', 'Move the view'], ['zoom', 'Zoom'], ['turn', 'Turn the view']]) kids.push(row(t === k, ic(k), n, () => ed.setTool(k)));
      else { const n = F.TOOL_LIST.find(q => q[0] === t); kids.push(row(true, ic(t), n?.[1] || t, () => {})); }
      box.replaceChildren(...kids); box.scrollTop = st;
    }
    let was = ''; const again = () => { const k = ed.tool + (ed.tool === 'eraser' ? ed.eraserId : ed.brushId); if (k === was) return; was = k; paint(); }; ed.on('tool', again); ed.on('brush', again); ed.on('looks', () => { was = ''; again(); }); ed.on('color', () => { if (ed.tool === 'gradient') paint(); }); again(); return box;
  };
  // ---------- brush sizes ----------
  D.sizes = ed => {
    const S = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 17, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200, 300, 500], box = el('div.fg-sizes');
    const paint = () => { const b = ed.brush(ed.tool === 'eraser' ? ed.eraserId : ed.brushId), near = S.reduce((a, s) => Math.abs(s - b.size) < Math.abs(a - b.size) ? s : a, 1); box.replaceChildren(...S.map(s => el('button' + (s === near ? '.on' : ''), { type: 'button', title: s + ' px', 'aria-label': 'Brush size ' + s, onclick: () => { ed.setBrush({ size: s }, ed.tool === 'eraser' ? ed.eraserId : ed.brushId); ed.repaintOpts?.(); } }, el('i', { style: { width: Math.min(20, Math.max(1.5, s * .55)) + 'px', height: Math.min(20, Math.max(1.5, s * .55)) + 'px' } }), el('span', { text: s })))); };
    ed.on('brush', paint); ed.on('tool', paint); paint(); return box;
  };
  // ---------- navigator ----------
  D.navigator = ed => {
    const c = F.canvas(10, 10), box = el('i'), hold = el('div.fg-nav', c, box), z = el('input', { type: 'range', min: 0, max: 1000, 'aria-label': 'Zoom' }), zt = el('output'), r = el('input', { type: 'range', min: -180, max: 180, 'aria-label': 'Turn the view' }), rt = el('output'); let t = 0, k = .1; const V = () => ed.main.view;
    const draw = () => { if (ed.closed || !hold.isConnected) return; const p = ed.page, W = hold.clientWidth - 12, H = hold.clientHeight - 12; if (W < 10) return; const d = Math.min(2, devicePixelRatio || 1); k = Math.min(W / p.w, H / p.h); const im = F.flatten(p, { s: k * d, final: false, boxOf: boxOf(p) }); c.width = im.width; c.height = im.height; c.style.width = im.width / d + 'px'; c.style.height = im.height / d + 'px'; F.cx(c).drawImage(im, 0, 0); where(); };
    const where = () => { const v = V(), p = ed.page, W = v.W / v.dpr, H = v.H / v.dpr, q = [[0, 0], [W, 0], [W, H], [0, H]].map(a => v.in(...a)), b = F.polyBox(q), x0 = Math.max(0, b.x), y0 = Math.max(0, b.y), x1 = Math.min(p.w, b.x + b.w), y1 = Math.min(p.h, b.y + b.h), o = c.offsetLeft, u = c.offsetTop; box.style.cssText = `left:${o + x0 * k}px;top:${u + y0 * k}px;width:${Math.max(4, (x1 - x0) * k)}px;height:${Math.max(4, (y1 - y0) * k)}px`; if (document.activeElement !== z) z.value = Math.log(v.s / .02) / Math.log(8 / .02) * 1000; zt.textContent = (v.s * 100).toFixed(v.s < .1 ? 1 : 0) + '%'; const a = Math.round(v.rot * 180 / Math.PI); if (document.activeElement !== r) r.value = a; rt.textContent = a + '°'; };
    const go = fn => { fn(V()); V().keep(ed.page); ed.emit('view'); ed.redraw(); }, mid = s => go(v => v.zoomAt(v.W / v.dpr / 2, v.H / v.dpr / 2, s));
    const at = e => { const q = c.getBoundingClientRect(); go(v => { v.cx = (e.clientX - q.left) / k; v.cy = (e.clientY - q.top) / k; }); }; hold.onpointerdown = e => { hold.setPointerCapture(e.pointerId); at(e); hold.onpointermove = at; }; hold.onpointerup = hold.onpointercancel = () => { hold.onpointermove = null; };
    z.oninput = () => mid(.02 * Math.pow(8 / .02, z.value / 1000)); r.oninput = () => go(v => { v.rot = r.value * Math.PI / 180; });
    ed.on('view', where); ed.on('pages', () => setTimeout(draw, 40)); ed.on('undone', () => setTimeout(draw, 40)); ed.on('change', () => { clearTimeout(t); t = setTimeout(draw, 700); }); setTimeout(draw, 300); D.redrawNav = draw; new ResizeObserver(() => draw()).observe(hold);
    return el('div.fg-navp', hold, el('div.fg-nr', btn('zoomout', 'Zoom out (Ctrl+-)', () => mid(V().s / 1.25)), z, btn('zoomin', 'Zoom in (Ctrl++)', () => mid(V().s * 1.25)), zt, btn('fit', 'Fit (Ctrl+0)', () => ed.fit())), el('div.fg-nr', btn('turnl', 'Turn left', () => go(v => { v.rot -= Math.PI / 12; })), r, btn('turnr', 'Turn right', () => go(v => { v.rot += Math.PI / 12; })), rt, btn('flip', 'Mirror the view (to spot mistakes)', () => go(v => { v.flip = !v.flip; }))));
  };

  // ---------- layers ----------
  const KIND = { paint: 'brush', panel: 'panel', group: 'folder', bubble: 'bubble', text: 'text', image: 'image', fx: 'fx', pose: 'pose', fill: 'fill' }, cache = new WeakMap();
  // a small picture of what's on a layer. Only made again when it changed.
  const sig = l => l.type === 'paint' ? [...l.tiles.values()].map(t => t.id + (t.cv ? 1 : 0)).join() : JSON.stringify(l, (k, v) => k === 'children' ? v.map(c => c.id + (c.tiles ? c.tiles.size : '')) : k === 'tiles' || k === 'name' || k === 'visible' || k === 'opacity' ? undefined : v);
  const lthumbs = new Map();
  function layerThumb(ed, l) {
    const p = ed.page, k = sig(l), old = lthumbs.get(l.id); if (old && old.k === k) return old.c; const c = F.canvas(72, 52), x = F.cx(c);
    const b = l.type === 'paint' ? F.bounds(l) : l.type === 'panel' ? F.polyBox(l.pts) : F.objBox(l) ? { x: l.x - F.objBox(l).w * .6, y: l.y - F.objBox(l).h * .6, w: F.objBox(l).w * 1.2, h: F.objBox(l).h * 1.2 } : l.type === 'fx' ? boxOf(p)(l) : null;
    if (b) { const s = Math.min(72 / b.w, 52 / b.h), ox = 36 - (b.x + b.w / 2) * s, oy = 26 - (b.y + b.h / 2) * s; try { F.drawLayers(x, [{ ...l, visible: true, opacity: 1, blend: 'source-over', clip: false }], { s, ox, oy }, { x: 0, y: 0, w: 72, h: 52 }, { boxOf: boxOf(p) }); } catch {} }
    lthumbs.set(l.id, { k, c }); if (lthumbs.size > 900) lthumbs.clear(); return c;
  }
  D.layers = ed => {
    const list = el('div.fg-layers', { role: 'tree', 'aria-label': 'Layers' }), top = el('div.fg-lset'); let drag = null;
    const flag = (l, k, n, title) => el('button.fg-b.fl' + (l[k] ? '.on' : ''), { type: 'button', title, 'aria-label': title, 'aria-pressed': String(!!l[k]), onclick: e => { e.stopPropagation(); ed.setLayer(l.id, { [k]: !l[k] }, title); } }, ic(n));
    function row(l, d) {
      const on = l.id === ed.page.active, words = l.type === 'bubble' || l.type === 'text' ? (l.style.text ? l.style.text.slice(0, 24) : l.name) : l.name, blend = (F.BLENDS.find(b => b[0] === l.blend) || F.BLENDS[0])[1];
      const r = el('div.fg-l' + (on ? '.on' : '') + (l.visible ? '' : '.off') + (l.clip ? '.clip' : ''), { role: 'treeitem', tabIndex: 0, 'aria-selected': String(on), draggable: true, dataset: { id: l.id }, onclick: () => { ed.setActive(l.id); if (l.type !== 'paint' && l.type !== 'group' && ['move', 'bubble', 'text', 'pose'].includes(ed.tool)) { ed.picked = l.id; ed.emit('layers'); } }, ondblclick: () => rename(l), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); ed.setActive(l.id); } }, oncontextmenu: e => { e.preventDefault(); ed.setActive(l.id); F.menu(r, F.layerMenu(ed), e); } },
        el('button.fg-eye', { type: 'button', title: l.visible ? 'Hide' : 'Show', 'aria-label': (l.visible ? 'Hide ' : 'Show ') + words, onclick: e => { e.stopPropagation(); ed.setLayer(l.id, { visible: !l.visible }, l.visible ? 'Hide layer' : 'Show layer'); } }, l.visible ? ic('eye') : null),
        el('span.fg-mark', on ? ic('brush') : null), el('span.fg-ind', { style: { width: d * 12 + 'px' } }), l.children ? el('button.fg-tw', { type: 'button', 'aria-label': l.closed ? 'Open' : 'Close', onclick: e => { e.stopPropagation(); l.closed = !l.closed; paint(); } }, el('i' + (l.closed ? '' : '.o'))) : null, l.clip ? el('span.fg-clipm') : null,
        el('span.fg-lt', layerThumb(ed, l)), el('span.fg-ln', el('b', { text: words }), el('small', { text: `${Math.round(l.opacity * 100)}% ${blend}` })), l.draft ? el('span.fg-tag', { text: 'rough' }) : null, l.ref ? el('span.fg-tag', { text: 'ref' }) : null, l.lock ? ic('lock') : null, l.type !== 'paint' ? el('span.fg-lk', ic(KIND[l.type])) : null);
      r.ondragstart = e => { drag = l.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', l.id); }; r.ondragend = () => { drag = null; [...list.children].forEach(c => c.classList.remove('da', 'db', 'di')); };
      const where = e => { const b = r.getBoundingClientRect(), k = (e.clientY - b.top) / b.height; return l.children && k > .25 && k < .75 ? 'in' : k < .5 ? 'above' : 'below'; };
      r.ondragover = e => { if (!drag || drag === l.id) return; e.preventDefault(); const w = where(e); r.classList.toggle('da', w === 'above'); r.classList.toggle('db', w === 'below'); r.classList.toggle('di', w === 'in'); }; r.ondragleave = () => r.classList.remove('da', 'db', 'di'); r.ondrop = e => { e.preventDefault(); if (drag) ed.moveLayer(drag, l.id, where(e)); };
      return r;
    }
    function rename(l) { const i = el('input.txt', { type: 'text', value: l.name, maxLength: 60 }), go = () => { ed.setLayer(l.id, { name: i.value.trim() || l.name }, 'Rename layer'); d.close(); }, d = F.dialog('Rename layer', el('form', { onsubmit: e => { e.preventDefault(); go(); } }, i), { foot: [el('button.btn.primary', { type: 'button', onclick: go }, 'OK')] }); }
    F.renameLayer = () => ed.active && rename(ed.active);
    function paint() {
      const rows = [], add = (arr, d) => { for (let i = arr.length - 1; i >= 0; i--) { rows.push(row(arr[i], d)); if (arr[i].children && !arr[i].closed) add(arr[i].children, d + 1); } }; add(ed.page.layers, 0); const st = list.scrollTop; list.replaceChildren(...rows); list.scrollTop = st;
      const l = ed.active; if (!l) { top.replaceChildren(); return; }
      top.replaceChildren(el('div.fg-lr', pickList(F.BLENDS, l.blend, v => ed.setLayer(l.id, { blend: v }, 'Blend mode'), 'Blend mode'), num('Opacity', Math.round(l.opacity * 100), 0, 100, v => ed.setLayer(l.id, { opacity: v / 100 }, 'Opacity', 'op'), { unit: '%' })),
        el('div.fg-lr.flags', l.type === 'paint' ? flag(l, 'alphaLock', 'alpha', 'Lock see-through parts') : null, flag(l, 'clip', 'clip', 'Clip to the layer below'), flag(l, 'lock', 'lock', 'Lock'), flag(l, 'draft', 'rough', 'Rough layer (never published)'), flag(l, 'ref', 'ref', 'Reference for filling')));
    }
    const bar = el('div.fg-lbar', btn('plus', 'New layer (Ctrl+Shift+N)', () => ed.addLayer(F.layer('paint', { name: 'Layer ' + (F.count(ed.page) + 1) }))), btn('folder', 'New folder', () => ed.addLayer(F.layer('group'), { label: 'New folder' })), btn('copy', 'Duplicate (Ctrl+J)', () => ed.copyLayer()), btn('merge', 'Merge with the one below (Ctrl+E)', () => ed.mergeDown()), btn('raster', 'Turn into a painted layer', () => ed.rasterize()), btn('trash', 'Delete layer', () => ed.removeLayer()));
    let t = 0; ed.on('layers', () => { if (top.contains(document.activeElement) && document.activeElement.type === 'range') { clearTimeout(t); t = setTimeout(paint, 250); } else paint(); }); ed.on('pages', paint); paint(); return el('div.fg-lay', top, bar, list);
  };
  F.layerMenu = ed => [['New layer', () => ed.addLayer(F.layer('paint', { name: 'Layer ' + (F.count(ed.page) + 1) }))], ['Duplicate', () => ed.copyLayer()], ['Rename…', () => F.renameLayer()], ['Merge down', () => ed.mergeDown()], ['Turn into a painted layer', () => ed.rasterize()], ['Clear', () => ed.clearLayer()], ['Delete', () => ed.removeLayer()]];

  // ---------- pages: a strip in the dock, and all of them as a sheet ----------
  D.pages = (ed, big) => {
    const list = el('div.fg-pages' + (big ? '.big' : ''), { role: 'listbox', 'aria-label': 'Pages' }), thumbs = new Map(), W = big ? 150 : 62, H = big ? 220 : 88; let drag = null, t = 0;
    async function draw(p, c) { const mine = p.rev; if (c._rev === mine) return; let miss = false; F.walk(p.layers, l => { if (l.tiles) for (const x of l.tiles.values()) if (!x.cv) miss = true; }); if (miss) { if (c._rev) return; await F.store.loadPage(p); } if (ed.closed) return; const vh = Math.min(p.h, p.w * 1.6), d = Math.min(2, devicePixelRatio || 1), k = Math.min(W / p.w, H / vh), im = F.flatten(p, { s: k * d, w: p.w, h: vh, boxOf: boxOf(p) }); c.width = im.width; c.height = im.height; c.style.width = im.width / d + 'px'; F.cx(c).drawImage(im, 0, 0); c._rev = mine; if (Math.abs(ed.doc.pages.indexOf(p) - ed.doc.cur) > 2) F.store.trim(ed.doc); }
    const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { const p = ed.doc.pages.find(x => x.id === e.target.dataset.id); if (p) draw(p, e.target.querySelector('canvas')).catch(() => {}); } }, { root: list, rootMargin: '300px' });
    function paint() {
      const n = ed.doc.pages.length, kids = ed.doc.pages.map((p, i) => {
        let c = thumbs.get(p.id); if (!c) { c = F.canvas(W * .9, H * .9); thumbs.set(p.id, c); }
        const b = el('button.fg-pg' + (i === ed.doc.cur ? '.on' : ''), { type: 'button', role: 'option', 'aria-selected': String(i === ed.doc.cur), title: (p.name || 'Page ' + (i + 1)) + (big ? ' (double-click to open)' : ''), draggable: true, dataset: { id: p.id }, onclick: () => ed.go(i), ondblclick: () => { if (big) ed.emit('sheet', false); }, oncontextmenu: e => { e.preventDefault(); F.menu(b, [['Open', () => { ed.go(i); ed.emit('sheet', false); }], ['Duplicate', () => ed.copyPage(i)], ['Add a page after', () => ed.addPage(i + 1)], i ? ['Move earlier', () => ed.movePage(i, i - 1)] : null, i < n - 1 ? ['Move later', () => ed.movePage(i, i + 1)] : null, ['Delete', () => ed.removePage(i)]].filter(Boolean), e); } }, c, el('span', { text: String(i + 1) }));
        b.ondragstart = e => { drag = i; e.dataTransfer.setData('text/plain', 'page'); }; b.ondragover = e => { if (drag != null && drag !== i) { e.preventDefault(); b.classList.add('dz'); } }; b.ondragleave = () => b.classList.remove('dz'); b.ondrop = e => { e.preventDefault(); if (drag != null) ed.movePage(drag, i); drag = null; }; return b;
      });
      io.disconnect(); list.replaceChildren(...kids, el('button.fg-pg.add', { type: 'button', title: 'Add a page', 'aria-label': 'Add a page', onclick: () => ed.addPage(n) }, ic('plus'))); for (const k of kids) io.observe(k); list.children[ed.doc.cur]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    ed.on('pages', paint); ed.on('change', () => { clearTimeout(t); t = setTimeout(() => { const c = thumbs.get(ed.page.id); if (c && !ed.closed && list.isConnected) draw(ed.page, c).catch(() => {}); }, 700); }); paint(); ed.offs.push(() => io.disconnect()); return list;
  };
})();
