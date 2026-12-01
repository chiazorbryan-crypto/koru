// Koru Forge: the tools, and what's drawn over the page (handles, selection, rulers, brush ring).
'use strict';
(function () {
  const F = window.FORGE;
  const L = F.TOOLS = {};
  const how = e => e.shiftKey ? 'add' : e.altKey ? 'sub' : 'new';
  const near = (ed, X, Y, x, y, r = 13) => { const [a, b] = ed.view.out(x, y); return F.dist(a, b, X, Y) <= r; };

  // ---------- drawing ----------
  const draw = {
    down(ed, g, e) {
      if (ed.float) ed.endFloat(true);
      const er = g.kind === 'eraser' || e.button === 5 || (e.buttons & 32), id = er ? ed.eraserId : ed.brushId, b = ed.brush(id); const l = ed.paintLayer(); if (!l) return false;
      const snap = ed.snapper(); g.line = e.shiftKey && !snap && ed.lastPt ? ed.lastPt : null;
      const s = ed.stroke = new F.Stroke(ed, l, b, ed.color, { size: b.size, opacity: b.opacity, smooth: ed.opt.smooth ?? undefined, curve: F.prefs.curve || 1, snap });
      g.pen = e.pointerType === 'pen'; g.still = performance.now(); g.at = [g.X, g.Y];
      if (g.line && g.line.page === ed.page.id) { s.shaped = true; const p = e.pointerType === 'pen' ? e.pressure : .7; s.redo([{ x: g.line.x, y: g.line.y, p }, { x: g.x, y: g.y, p }]); } else { g.line = null; s.add(g.x, g.y, e.pressure, e.timeStamp, g.pen); }
      ed.emit('drawing', true);
    },
    move(ed, g, e, list, at) {
      const s = ed.stroke; if (!s) return;
      if (g.line) { s.redo([{ x: g.line.x, y: g.line.y, p: .7 }, { x: g.x, y: g.y, p: .7 }]); return; }
      if (F.dist(g.X, g.Y, ...g.at) > 3) { g.at = [g.X, g.Y]; g.still = performance.now(); clearTimeout(g.timer); if (F.prefs.shapes !== false && s.b.kind === 'ink' && !s.shaped && !ed.ruler) g.timer = setTimeout(() => this.settle(ed, g), 520); }
      if (s.shaped) { this.reshape(ed, g, s); return; }
      for (const q of list) { const [x, y] = ed.view.in(...at(q)); s.add(x, y, q.pressure, q.timeStamp, g.pen); }
    },
    settle(ed, g) { const s = ed.stroke; if (!s || s.shaped || ed.gesture !== g) return; const r = F.shape(s.raw.map(p => ({ x: p.x, y: p.y, p: .75 }))); if (!r || r.kind === 'curve' && s.raw.length < 8) return; s.shaped = r; s.o.noTaper = r.kind !== 'line' && r.kind !== 'curve'; if (r.poly) { s.redoPoly(r.pts); } else s.redo(r.pts); ed.say({ line: 'Straight line', ellipse: 'Ellipse', rectangle: 'Rectangle', triangle: 'Triangle', polygon: 'Shape', curve: 'Smooth curve' }[r.kind]); },
    reshape(ed, g, s) { const r = s.shaped; if (r.kind === 'line') { const a = r.pts[0]; s.redo([a, { x: g.x, y: g.y, p: .75 }]); } },
    up(ed, g) { clearTimeout(g.timer); const s = ed.stroke; ed.stroke = null; ed.emit('drawing', false); if (!s) return; const p = s.shaped ? s.pts.at(-1) : s.last || s.pts.at(-1); if (s.end()) { if (p) ed.lastPt = { x: p.x, y: p.y, page: ed.page.id }; if (!s.b.erase) ed.used(ed.color); ed.commit(s.b.erase ? 'Erase' : s.b.name); } else ed.redraw(); }
  };
  L.brush = draw; L.eraser = draw;
  // corners stay sharp: straight pieces, not one smoothed line
  F.Stroke.prototype.redoPoly = function (pts) { this.redo([pts[0], pts[0]]); this.len = 0; this.left = 0; const o = []; for (let i = 1; i < pts.length; i++) this.march(pts[i - 1].x, pts[i - 1].y, pts[i - 1].p, pts[i].x, pts[i].y, pts[i].p, o); this.put(o); this.pts = pts; };
  L.fill = { down(ed, g) { if (ed.float) ed.endFloat(true); if (!ed.fillAt(g.x, g.y)) return false; return false; } };
  const lasso = (done, label) => ({
    down(ed, g) { if (ed.float) ed.endFloat(true); g.pts = [[g.x, g.y]]; },
    move(ed, g, e, list, at) { for (const q of list) { const p = ed.view.in(...at(q)), l = g.pts.at(-1); if (F.dist(...p, ...l) * ed.view.s > 2) g.pts.push(p); } },
    up(ed, g, e) { if (g.pts.length > 3) done(ed, g, e); else if (label === 'sel' && how(e) === 'new') ed.setSel([]); },
    over(ed, g, x) { x.beginPath(); g.pts.forEach((p, i) => { const q = ed.view.out(...p); i ? x.lineTo(...q) : x.moveTo(...q); }); x.closePath(); x.fillStyle = label === 'sel' ? 'rgba(80,140,255,.12)' : ed.color + '88'; x.fill(); ants(x); }
  });
  L.lassofill = lasso((ed, g) => ed.fillLoops([g.pts], ed.color, 'Lasso fill'));
  L.lasso = lasso((ed, g, e) => ed.setSel([g.pts], how(e)), 'sel');
  L.marquee = {
    down(ed, g) { if (ed.float) ed.endFloat(true); }, up(ed, g, e) { const r = box(g, false); if (r.w * ed.view.s < 3 || r.h * ed.view.s < 3) { if (how(e) === 'new') ed.setSel([]); return; } ed.setSel([rectPts(r)], how(e)); },
    over(ed, g, x) { polyOut(ed, x, rectPts(box(g, false))); x.fillStyle = 'rgba(80,140,255,.12)'; x.fill(); ants(x); }
  };
  L.wand = { down(ed, g, e) { if (ed.float) ed.endFloat(true); ed.wandAt(g.x, g.y, how(e)); return false; } };
  L.pick = { down(ed, g) { ed.pick(g.x, g.y); }, move(ed, g) { ed.pick(g.x, g.y); } };
  L.hand = { down(ed) { ed.over.style.cursor = 'grabbing'; }, move(ed, g) { ed.view.pan(g.X - g.X1, g.Y - g.Y1); ed.view.keep(ed.page); [g.x, g.y] = ed.view.in(g.X, g.Y); ed.emit('view'); ed.pan(); }, up(ed) { ed.cursor(); } };
  L.zoom = { down(ed, g, e) { g.s = ed.view.s; g.out = e.altKey; }, move(ed, g) { ed.view.zoomAt(g.X0, g.Y0, g.s * Math.exp((g.X - g.X0) * .008)); ed.emit('view'); ed.redraw(); }, up(ed, g) { if (F.dist(g.X, g.Y, g.X0, g.Y0) < 4) { ed.view.zoomAt(g.X0, g.Y0, g.s * (g.out ? .5 : 2)); ed.emit('view'); ed.redraw(); } } };
  L.turn = { down(ed, g) { g.r = ed.view.rot; const c = [ed.view.W / ed.view.dpr / 2, ed.view.H / ed.view.dpr / 2]; g.q = Math.atan2(g.Y - c[1], g.X - c[0]); g.c = c; }, move(ed, g, e) { let r = g.r + Math.atan2(g.Y - g.c[1], g.X - g.c[0]) - g.q; if (e.shiftKey) r = Math.round(r / (Math.PI / 12)) * Math.PI / 12; if (Math.abs(Math.atan2(Math.sin(r), Math.cos(r))) < .03) r = 0; ed.view.rot = Math.atan2(Math.sin(r), Math.cos(r)); ed.emit('view'); ed.redraw(); } };
  L.resize = { down(ed, g) { g.b = ed.brush(); }, move(ed, g) { ed.setBrush({ size: F.clamp(Math.round(g.b.size * Math.exp((g.X - g.X0) * .012) * 10) / 10, 1, 600) }); } };

  // ---------- shapes ----------
  const box = (g, sq) => { let w = g.x - g.x0, h = g.y - g.y0; if (sq) { const m = Math.max(Math.abs(w), Math.abs(h)); w = m * Math.sign(w || 1); h = m * Math.sign(h || 1); } return { x: Math.min(g.x0, g.x0 + w), y: Math.min(g.y0, g.y0 + h), w: Math.abs(w), h: Math.abs(h) }; };
  const rectPts = r => [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
  const polyOut = (ed, x, pts) => { x.beginPath(); pts.forEach((p, i) => { const q = ed.view.out(...p); i ? x.lineTo(...q) : x.moveTo(...q); }); x.closePath(); };
  const shapePts = (ed, g, e) => {
    const k = ed.opt.shape, r = box(g, g.shift); if (k === 'line') { let x = g.x, y = g.y; if (g.shift) { const d = F.dist(g.x0, g.y0, x, y), q = Math.round(Math.atan2(y - g.y0, x - g.x0) / (Math.PI / 12)) * Math.PI / 12; x = g.x0 + Math.cos(q) * d; y = g.y0 + Math.sin(q) * d; } return [[g.x0, g.y0], [x, y]]; }
    if (k === 'ellipse') return Array.from({ length: 72 }, (_, i) => { const q = i / 72 * Math.PI * 2; return [r.x + r.w / 2 + Math.cos(q) * r.w / 2, r.y + r.h / 2 + Math.sin(q) * r.h / 2]; });
    if (k === 'triangle') return [[r.x + r.w / 2, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]]; if (k === 'star') return Array.from({ length: 10 }, (_, i) => { const q = i / 10 * Math.PI * 2 - Math.PI / 2, m = i % 2 ? .42 : 1; return [r.x + r.w / 2 + Math.cos(q) * r.w / 2 * m, r.y + r.h / 2 + Math.sin(q) * r.h / 2 * m]; });
    return rectPts(r);
  };
  L.shape = {
    down(ed, g, e) { if (ed.float) ed.endFloat(true); g.shift = e.shiftKey; if (!ed.paintLayer()) return false; }, move(ed, g, e) { g.shift = e.shiftKey; },
    up(ed, g) {
      const pts = shapePts(ed, g), b = F.polyBox(pts); if (Math.max(b.w, b.h) * ed.view.s < 3) return; const l = ed.paintLayer(); if (!l) return; const lw = ed.brush(ed.brushId).size, fill = ed.opt.shapeFill && ed.opt.shape !== 'line', bx = ed.clipBox({ x: b.x - lw, y: b.y - lw, w: b.w + lw * 2, h: b.h + lw * 2 }); if (!bx) return;
      const p = new Path2D(); pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); if (ed.opt.shape !== 'line') p.closePath();
      F.paintInto(l, bx, x => { if (ed.sel) x.clip(ed.sel.path, 'evenodd'); if (l.alphaLock) x.globalCompositeOperation = 'source-atop'; x.lineJoin = 'round'; x.lineCap = 'round'; x.lineWidth = lw; if (fill) { x.fillStyle = ed.color; x.fill(p); } else { x.strokeStyle = ed.color; x.stroke(p); } }); F.tidy(l); ed.used(ed.color); ed.commit('Shape');
    },
    over(ed, g, x) { const pts = shapePts(ed, g); x.beginPath(); pts.forEach((p, i) => { const q = ed.view.out(...p); i ? x.lineTo(...q) : x.moveTo(...q); }); if (ed.opt.shape !== 'line') x.closePath(); x.lineWidth = Math.max(1, ed.brush(ed.brushId).size * ed.view.s); x.lineJoin = 'round'; x.lineCap = 'round'; if (ed.opt.shapeFill && ed.opt.shape !== 'line') { x.fillStyle = ed.color; x.fill(); } else { x.strokeStyle = ed.color; x.stroke(); } }
  };

  // ---------- panels ----------
  L.panel = {
    down(ed, g, e) { const s = ed.snapTo(g.x, g.y); g.x0 = s[0]; g.y0 = s[1]; }, move(ed, g, e) { const s = ed.snapTo(g.x, g.y); g.x = s[0]; g.y = s[1]; },
    up(ed, g) { const r = box(g, false); if (r.w < 30 || r.h < 30) { const p = ed.panelAt(g.x, g.y); if (p) { ed.page.active = p.id; ed.picked = p.id; ed.emit('layers'); ed.setTool('move'); ed.picked = p.id; } return; } const l = F.panel(rectPts(r), { border: ed.opt.border }); const n = []; F.walk(ed.page.layers, q => { if (q.type === 'panel') n.push(q); }); l.name = 'Panel ' + (n.length + 1); ed.page.active = ed.page.layers.at(-1)?.id; ed.addLayer(l, { label: 'New panel', into: null }); ed.picked = l.id; },
    over(ed, g, x) { polyOut(ed, x, rectPts(box(g, false))); x.fillStyle = 'rgba(255,255,255,.25)'; x.fill(); ants(x); }
  };
  L.cut = {
    down(ed, g) {}, move(ed, g, e) { if (e.shiftKey || (Math.abs(g.x - g.x0) * ed.view.s < 8) || (Math.abs(g.y - g.y0) * ed.view.s < 8)) { Math.abs(g.x - g.x0) > Math.abs(g.y - g.y0) ? g.y = g.y0 : g.x = g.x0; } },
    up(ed, g) { if (F.dist(g.x0, g.y0, g.x, g.y) * ed.view.s < 8) return; if (!ed.cutPanels([g.x0, g.y0], [g.x, g.y])) ed.say('Drag all the way across a panel to cut it.'); },
    over(ed, g, x) { const a = ed.view.out(g.x0, g.y0), b = ed.view.out(g.x, g.y); x.beginPath(); x.moveTo(...a); x.lineTo(...b); x.lineWidth = Math.max(2, ed.opt.gutter * ed.view.s); x.strokeStyle = 'rgba(255,70,110,.55)'; x.stroke(); }
  };
  // ---------- bubbles and text ----------
  L.bubble = {
    down(ed, g) { const l = ed.objAt(g.x, g.y); if (l && l.type === 'bubble') return pickObj(ed, g, l); if (ed.picked && grabHandle(ed, g)) return; g.make = true; },
    move(ed, g, e) { if (!g.make) L.move.move(ed, g, e); },
    up(ed, g, e) { if (!g.make) return L.move.up(ed, g, e); const r = box(g, false), b = F.newBubble(ed.opt.bubble, g.x, g.y, ed.page); if (r.w * ed.view.s > 20 && r.h * ed.view.s > 20) { b.x = r.x + r.w / 2; b.y = r.y + r.h / 2; b.w = r.w; b.h = r.h; b.tails.forEach(t => { t.x = r.w * .25; t.y = r.h * .95; }); } if (!topLayer(ed, b)) return; ed.commit('New bubble'); ed.picked = b.id; ed.emit('edittext', b); },
    over(ed, g, x) { if (!g.make) return; const r = box(g, false); polyOut(ed, x, rectPts(r)); ants(x); }
  };
  // bubbles and text sit above the panel they're over, so panels never crop them
  const topLayer = (ed, l) => { if (F.count(ed.page) >= F.MAX.layers) { ed.say(`A page can have ${F.MAX.layers} layers.`, 'error'); return false; } ed.page.layers.push(l); ed.page.active = l.id; return true; };
  F.topLayer = topLayer;
  L.text = {
    down(ed, g) { const l = ed.objAt(g.x, g.y); if (l && l.type === 'text') return pickObj(ed, g, l); if (ed.picked && grabHandle(ed, g)) return; g.make = true; }, move(ed, g, e) { if (!g.make) L.move.move(ed, g, e); },
    up(ed, g, e) { if (!g.make) return L.move.up(ed, g, e); const st = ed.opt.sfx != null ? F.SFX[ed.opt.sfx]?.style : null, k = ed.page.w / 1600, style = st ? { ...structuredClone(st), size: st.size * k } : { text: 'Text', font: 'Comic Sans MS', size: Math.round(ed.page.w / 22), color: ed.color, align: 'center' }, l = F.layer('text', { name: st ? 'Sound effect' : 'Text', x: g.x, y: g.y, rot: 0, sx: 1, sy: 1, seed: 1 + (Math.random() * 99 | 0), style }); if (!topLayer(ed, l)) return; ed.commit(st ? 'Sound effect' : 'New text'); ed.picked = l.id; ed.emit('edittext', l); }
  };
  L.pose = {
    down(ed, g) { const p = ed.picked && F.find(ed.page, ed.picked)?.l; if (p?.type === 'pose' && grabHandle(ed, g)) return; const l = ed.objAt(g.x, g.y); if (l?.type === 'pose') return pickObj(ed, g, l); g.make = true; }, move(ed, g, e) { if (!g.make) L.move.move(ed, g, e); },
    up(ed, g, e) { if (!g.make) return L.move.up(ed, g, e); const h = Math.abs(g.y - g.y0) * ed.view.s > 30 ? Math.abs(g.y - g.y0) : ed.page.w * .5, q = F.POSES[ed.opt.pose] || F.POSES[0]; const l = F.layer('pose', { name: q.name + ' figure', x: g.x0 + (g.x - g.x0) / 2, y: (g.y + g.y0) / 2, size: h, yaw: .25, pitch: 0, ghost: .85, pose: structuredClone(q.pose) }); if (!ed.addLayer(l, { label: 'New figure' })) return; ed.picked = l.id; ed.emit('layers'); }
  };
  L.fx = { down(ed, g) {}, up(ed, g) { const d = F.fxDefaults(ed.opt.fx, ed.page), r = box(g, false), p = ed.panelAt(g.x0, g.y0); d.p.x = g.x0; d.p.y = g.y0; if (r.w * ed.view.s > 24 && r.h * ed.view.s > 24) { d.box = r; d.p.x = r.x + r.w / 2; d.p.y = r.y + r.h / 2; } else if (!p) d.box = { x: 0, y: F.clamp(g.y0 - ed.page.w * .6, 0, ed.page.h), w: ed.page.w, h: Math.min(ed.page.w * 1.2, ed.page.h) }; const l = F.layer('fx', { name: F.FX.find(f => f[0] === ed.opt.fx)[1], ...d }); if (['tone', 'gradient'].includes(ed.opt.fx) && p && !d.box) p.children.unshift(l); else if (p && !d.box) p.children.push(l); else ed.page.layers.push(l); if (F.count(ed.page) > F.MAX.layers) { ed.say('This page has too many layers.', 'error'); return; } ed.page.active = l.id; ed.commit('Effect'); ed.picked = l.id; ed.emit('layers'); }, over(ed, g, x) { polyOut(ed, x, rectPts(box(g, false))); ants(x); } };
  // scroll pacing: drag down to add space, up to take it away
  L.space = { down() {}, up(ed, g) { const d = Math.round(g.y - g.y0); if (Math.abs(d) < 8) return; const r = d > 0 ? ed.space(g.y0, d) : ed.space(g.y, d); if (r) { ed.commit(r > 0 ? 'Add space' : 'Remove space'); ed.emit('pages'); ed.say(r > 0 ? `${r} px of space added` : `${-r} px of space taken away`); } }, over(ed, g, x) { const y0 = Math.min(g.y0, g.y), y1 = Math.max(g.y0, g.y); polyOut(ed, x, rectPts({ x: 0, y: y0, w: ed.page.w, h: y1 - y0 })); x.fillStyle = g.y > g.y0 ? 'rgba(60,200,140,.3)' : 'rgba(255,70,110,.3)'; x.fill(); } };
  L.ruler = { down(ed, g) { const i = ed.ruler?.pts.findIndex(p => near(ed, g.X, g.Y, ...p, 18)); if (i == null || i < 0) return false; g.i = i; }, move(ed, g) { ed.ruler.pts[g.i] = [g.x, g.y]; } };

  // ---------- picking, moving, resizing, turning ----------
  const rotPt = (l, dx, dy) => { const c = Math.cos(l.rot || 0), s = Math.sin(l.rot || 0); return [l.x + dx * c - dy * s, l.y + dx * s + dy * c]; };
  const unrot = (l, x, y) => { const c = Math.cos(-(l.rot || 0)), s = Math.sin(-(l.rot || 0)), dx = x - l.x, dy = y - l.y; return [dx * c - dy * s, dx * s + dy * c]; };
  const CORN = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
  F.handles = ed => {   // what can be grabbed on the picked thing
    const out = [], f = ed.float, l = f || (ed.picked && F.find(ed.page, ed.picked)?.l); if (!l) return out;
    if (!f && l.type === 'panel') { l.pts.forEach((p, i) => out.push({ k: 'pt', i, x: p[0], y: p[1] })); l.pts.forEach((p, i) => { const q = l.pts[(i + 1) % l.pts.length]; out.push({ k: 'side', i, x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2 }); }); return out; }
    if (!f && l.type === 'pose') { const j = F.joints(l); for (const k of ['hips', 'spine', 'head', 'shL', 'armL', 'foreL', 'handL', 'shR', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']) out.push({ k: 'joint', j: k, x: l.x + j[k][0], y: l.y + j[k][1] }); out.push({ k: 'turn3', x: l.x, y: l.y + l.size * .62 }); out.push({ k: 'size3', x: l.x + l.size * .42, y: l.y - l.size * .5 }); return out; }
    if (!f && l.type === 'fx') { out.push({ k: 'fxc', x: l.p.x, y: l.p.y }); if (l.box) CORN.filter((_, i) => i % 2 === 0).forEach(([a, b]) => out.push({ k: 'fxb', a, b, x: l.box.x + (a + 1) / 2 * l.box.w, y: l.box.y + (b + 1) / 2 * l.box.h })); return out; }
    const b = f ? { w: f.w * Math.abs(f.sx), h: f.h * Math.abs(f.sy) } : F.objBox(l); if (!b) return out;
    for (const [a, c] of CORN) { const [x, y] = rotPt(l, a * b.w / 2, c * b.h / 2); out.push({ k: 'size', a, b: c, x, y }); }
    const [rx, ry] = rotPt(l, 0, -b.h / 2 - 34 / ed.view.s); out.push({ k: 'rot', x: rx, y: ry });
    if (!f && l.type === 'bubble') (l.tails || []).forEach((t, i) => { const [x, y] = rotPt(l, t.x, t.y); out.push({ k: 'tail', i, x, y }); const [mx, my] = rotPt(l, t.x * .62, t.y * .62), n = Math.hypot(t.x, t.y) || 1; out.push({ k: 'bend', i, x: mx - t.y / n * (t.bend || 0) * n * .25, y: my + t.x / n * (t.bend || 0) * n * .25 }); });
    return out;
  };
  function grabHandle(ed, g) { const hs = F.handles(ed).map(h => { const [a, b] = ed.view.out(h.x, h.y); return [h, F.dist(a, b, g.X, g.Y)]; }).filter(h => h[1] < (g.e0.pointerType === 'touch' ? 24 : 13)).sort((a, b) => a[1] - b[1]); if (!hs.length) return false; g.h = hs[0][0]; g.l = ed.float || F.find(ed.page, ed.picked).l; if (!ed.float && ed.locked(g.l)) { ed.say('It\'s locked.', 'error'); return false; } g.was = ed.float ? { ...ed.float } : F.cloneLayer(g.l); g.b = ed.float ? null : F.objBox(g.l); return true; }
  function pickObj(ed, g, l) { if (ed.locked(l)) { ed.page.active = l.id; ed.emit('layers'); ed.say('It\'s locked.', 'error'); return false; } ed.picked = l.id; ed.page.active = l.id; ed.emit('layers'); g.l = l; g.h = { k: 'move' }; g.was = F.cloneLayer(l); }
  L.move = {
    down(ed, g, e) {
      if (grabHandle(ed, g)) return;
      if (ed.float) { const [dx, dy] = unrot(ed.float, g.x, g.y), f = ed.float; if (Math.abs(dx) <= f.w * Math.abs(f.sx) / 2 && Math.abs(dy) <= f.h * Math.abs(f.sy) / 2) { g.l = f; g.h = { k: 'move' }; g.was = { ...f }; return; } ed.endFloat(true); }
      const l = ed.objAt(g.x, g.y); if (l) return pickObj(ed, g, l);
      const a = ed.active; if (a?.type === 'fx' && ed.picked === a.id) { g.l = a; g.h = { k: 'fxc' }; g.was = F.cloneLayer(a); return; }
      const p = ed.panelAt(g.x, g.y), inside = a && p && (() => { const f = F.find(ed.page, a.id); return f.parent?.id === p.id; })();
      if (a?.type === 'paint' && (!p || inside || ed.sel)) { const ink = ed.sel ? ed.sel.box : F.bounds(a); if (ink && g.x >= ink.x && g.y >= ink.y && g.x <= ink.x + ink.w && g.y <= ink.y + ink.h) { g.lift = true; ed.picked = null; return; } }
      if (p) return pickObj(ed, g, p);
      ed.picked = null; ed.emit('layers'); return false;
    },
    move(ed, g, e) {
      if (g.lift) { if (F.dist(g.X, g.Y, g.X0, g.Y0) < 4) return; g.lift = false; const f = ed.startFloat(e.altKey); if (!f) { ed.gesture = null; return; } g.l = f; g.h = { k: 'move' }; g.was = { ...f }; }
      const l = g.l, h = g.h, w = g.was; if (!l) return; g.did = true; const dx = g.x - g.x0, dy = g.y - g.y0, f = l === ed.float;
      if (f) l.moved = true;
      if (h.k === 'move') {
        let mx = dx, my = dy; if (e.shiftKey) Math.abs(mx) > Math.abs(my) ? my = 0 : mx = 0;
        if (l.type === 'panel') { const b = F.polyBox(w.pts), [sx, sy] = ed.snapTo(b.x + mx, b.y + my); mx = sx - b.x; my = sy - b.y; l.pts = w.pts.map(([x, y]) => [x + mx, y + my]); g.shift = [mx, my]; }
        else { l.x = w.x + mx; l.y = w.y + my; }
      } else if (h.k === 'pt') l.pts[h.i] = e.shiftKey ? [g.x, g.y] : ed.snapTo(g.x, g.y);
      else if (h.k === 'side') { const n = l.pts.length, a = w.pts[h.i], b = w.pts[(h.i + 1) % n], d = F.dist(...a, ...b) || 1, nx = -(b[1] - a[1]) / d, ny = (b[0] - a[0]) / d; let t = dx * nx + dy * ny; if (Math.abs(nx) > .99 || Math.abs(ny) > .99) { const m = [(a[0] + b[0]) / 2 + nx * t, (a[1] + b[1]) / 2 + ny * t], s = ed.snapTo(...m); t = Math.abs(nx) > .99 ? t + (s[0] - m[0]) * nx : t + (s[1] - m[1]) * ny; } l.pts[h.i] = [a[0] + nx * t, a[1] + ny * t]; l.pts[(h.i + 1) % n] = [b[0] + nx * t, b[1] + ny * t]; }
      else if (h.k === 'joint') F.dragJoint(l, h.j, g.x, g.y);
      else if (h.k === 'turn3') { l.yaw = (w.yaw || 0) + dx / l.size * 5; l.pitch = F.clamp((w.pitch || 0) - dy / l.size * 3, -1.4, 1.4); }
      else if (h.k === 'size3') l.size = F.clamp(w.size * (1 + (dx - dy) / w.size), 40, 8000);
      else if (h.k === 'fxc') { l.p.x = w.p.x + dx; l.p.y = w.p.y + dy; }
      else if (h.k === 'fxb') { const b = w.box, x0 = h.a < 0 ? b.x + dx : b.x, x1 = h.a > 0 ? b.x + b.w + dx : b.x + b.w, y0 = h.b < 0 ? b.y + dy : b.y, y1 = h.b > 0 ? b.y + b.h + dy : b.y + b.h; l.box = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.max(10, Math.abs(x1 - x0)), h: Math.max(10, Math.abs(y1 - y0)) }; }
      else if (h.k === 'rot') { let q = Math.atan2(g.y - l.y, g.x - l.x) + Math.PI / 2; if (e.shiftKey) q = Math.round(q / (Math.PI / 12)) * Math.PI / 12; if (Math.abs(q) < .03) q = 0; l.rot = q; }
      else if (h.k === 'tail') { const [tx, ty] = unrot(l, g.x, g.y); l.tails[h.i].x = tx; l.tails[h.i].y = ty; }
      else if (h.k === 'bend') { const t = l.tails[h.i], [tx, ty] = unrot(l, g.x, g.y), n = Math.hypot(t.x, t.y) || 1; t.bend = F.clamp((tx * -t.y / n + ty * t.x / n) / (n * .25), -2, 2); }
      else if (h.k === 'size') {
        const bw = f ? w.w * Math.abs(w.sx) : g.b.w, bh = f ? w.h * Math.abs(w.sy) : g.b.h, ax = -h.a * bw / 2, ay = -h.b * bh / 2, [px, py] = unrot(w, g.x, g.y);
        let nw = h.a ? Math.max(8, (px - ax) * h.a) : bw, nh = h.b ? Math.max(8, (py - ay) * h.b) : bh; const prop = (h.a && h.b) && (l.type === 'text' || (l.type === 'image' || f) !== e.shiftKey); if (prop) { const k = Math.max(nw / bw, nh / bh); nw = bw * k; nh = bh * k; }
        const cx = e.ctrlKey ? 0 : ax + h.a * nw / 2, cy = e.ctrlKey ? 0 : ay + h.b * nh / 2, [X, Y] = rotPt(w, h.a ? cx : 0, h.b ? cy : 0); l.x = X; l.y = Y;
        if (f) { l.sx = nw / l.w * Math.sign(w.sx); l.sy = nh / l.h * Math.sign(w.sy); } else if (l.type === 'text') { if (prop) l.style.size = F.clamp(w.style.size * nw / bw, 6, 2000); else { if (h.a) l.sx = w.sx * nw / bw; if (h.b) l.sy = w.sy * nh / bh; } } else { l.w = nw; l.h = nh; }
      }
      ed.redraw(); ed.emit('picked');
    },
    up(ed, g) {
      if (!g.did || !g.l) return; const l = g.l; if (l === ed.float) return;
      if (l.type === 'panel' && g.shift) { const [dx, dy] = g.shift; if (ed.opt.withArt) for (const c of l.children) ed.shiftLayer(c, dx, dy); }
      ed.commit({ move: 'Move', rot: 'Turn', size: 'Resize', tail: 'Move tail', bend: 'Bend tail', joint: 'Pose', turn3: 'Turn figure', size3: 'Resize figure', pt: 'Change panel', side: 'Change panel' }[g.h.k] || 'Change');
    }
  };

  // ---------- over the page ----------
  let phase = 0; setInterval(() => { phase = (phase + 1) % 16; }, 90);
  const ants = x => { x.setLineDash([5, 5]); x.lineDashOffset = 0; x.lineWidth = 1.5; x.strokeStyle = '#000'; x.stroke(); x.lineDashOffset = 5; x.strokeStyle = '#fff'; x.stroke(); x.setLineDash([]); };
  F.overlay = (ed, x) => {
    const v = ed.view, p = ed.page; x.save(); x.lineJoin = 'round';
    const poly = pts => polyOut(ed, x, pts);
    // page edge
    poly(rectPts({ x: 0, y: 0, w: p.w, h: p.h })); x.lineWidth = 1; x.strokeStyle = 'rgba(255,255,255,.22)'; x.stroke();
    if (F.prefs.guides) { const m = p.w * .05; poly(rectPts({ x: m, y: m, w: p.w - m * 2, h: p.h - m * 2 })); x.setLineDash([4, 6]); x.strokeStyle = 'rgba(60,180,255,.6)'; x.stroke(); x.setLineDash([]); }
    if (ed.doc.mode === 'scroll' && F.prefs.folds) { const h = p.w * 19.5 / 9; x.strokeStyle = 'rgba(255,120,60,.65)'; x.setLineDash([8, 8]); for (let y = h; y < p.h; y += h) { const a = v.out(0, y), b = v.out(p.w, y); x.beginPath(); x.moveTo(...a); x.lineTo(...b); x.stroke(); } x.setLineDash([]); }
    if (F.prefs.grid && v.s * p.w > 200) { const n = F.prefs.grid, st = p.w / n; x.strokeStyle = 'rgba(80,120,255,.28)'; x.beginPath(); const top = Math.max(0, v.in(0, 0)[1]), bot = Math.min(p.h, v.in(0, v.H / v.dpr)[1]); for (let i = 1; i < n; i++) { x.moveTo(...v.out(i * st, top)); x.lineTo(...v.out(i * st, bot)); } for (let y = Math.ceil(top / st) * st; y < bot; y += st) { x.moveTo(...v.out(0, y)); x.lineTo(...v.out(p.w, y)); } x.stroke(); }
    if (ed.sel) { x.beginPath(); for (const l of ed.sel.loops) { const st = l.length > 4000 ? Math.ceil(l.length / 4000) : 1; for (let i = 0; i < l.length; i += st) { const q = v.out(...l[i]); i ? x.lineTo(...q) : x.moveTo(...q); } x.closePath(); } x.lineWidth = 1.4; x.setLineDash([5, 5]); x.strokeStyle = '#000'; x.lineDashOffset = -phase; x.stroke(); x.strokeStyle = '#fff'; x.lineDashOffset = 5 - phase; x.stroke(); x.setLineDash([]); }
    if (ed.sym) { const s = ed.sym; x.strokeStyle = 'rgba(255,60,160,.75)'; x.lineWidth = 1.2; x.beginPath(); const big = Math.max(p.w, p.h) * 2, add = (a, b) => { x.moveTo(...v.out(...a)); x.lineTo(...v.out(...b)); }; if (s.type === 'v' || s.type === 'quad') add([s.cx, s.cy - big], [s.cx, s.cy + big]); if (s.type === 'h' || s.type === 'quad') add([s.cx - big, s.cy], [s.cx + big, s.cy]); if (s.type === 'radial') for (let i = 0; i < s.n; i++) { const a = i / s.n * Math.PI * 2; add([s.cx, s.cy], [s.cx + Math.cos(a) * big, s.cy + Math.sin(a) * big]); } x.stroke(); }
    if (ed.ruler) {
      const r = ed.ruler; x.strokeStyle = 'rgba(0,200,255,.8)'; x.lineWidth = 1.2; x.beginPath(); const big = Math.max(p.w, v.H / v.s) * 2, ray = (o, a) => { x.moveTo(...v.out(...o)); x.lineTo(...v.out(o[0] + Math.cos(a) * big, o[1] + Math.sin(a) * big)); };
      if (r.type === 'line') { const [a, b] = r.pts, q = Math.atan2(b[1] - a[1], b[0] - a[0]); ray(a, q); ray(a, q + Math.PI); } else if (r.type === 'parallel') { const [a, b] = r.pts, q = Math.atan2(b[1] - a[1], b[0] - a[0]); for (let i = -4; i <= 4; i++) { const o = [a[0] - Math.sin(q) * i * p.w * .12, a[1] + Math.cos(q) * i * p.w * .12]; ray(o, q); ray(o, q + Math.PI); } } else if (r.type === 'circle') for (let i = 1; i < 8; i++) { const c = v.out(...r.pts[0]), R = i * p.w * .09 * v.s; x.moveTo(c[0] + R, c[1]); x.arc(...c, R, 0, 7); } else for (const o of r.pts) for (let i = 0; i < 24; i++) ray(o, i / 24 * Math.PI * 2);
      x.globalAlpha = .55; x.stroke(); x.globalAlpha = 1; for (const o of r.pts) { const q = v.out(...o); x.beginPath(); x.arc(...q, 9, 0, 7); x.fillStyle = '#00c8ff'; x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 2; x.stroke(); }
    }
    const showH = ed.float || (['move', 'bubble', 'text', 'pose'].includes(ed.tool) && ed.picked), l = ed.float || (showH && F.find(p, ed.picked)?.l);
    if (l) {
      if (l.type === 'panel') { poly(l.pts); x.lineWidth = 2; x.strokeStyle = '#4d9bff'; x.stroke(); } else if (l.type === 'fx' && l.box) { poly(rectPts(l.box)); ants(x); }
      else { const b = ed.float ? { w: l.w * Math.abs(l.sx), h: l.h * Math.abs(l.sy) } : l.type === 'pose' ? null : F.objBox(l); if (b) { poly([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => rotPt(l, a * b.w / 2, c * b.h / 2))); x.lineWidth = 1.6; x.strokeStyle = '#4d9bff'; x.stroke(); } }
      for (const h of F.handles(ed)) { const q = v.out(h.x, h.y); x.beginPath(); const r = h.k === 'joint' ? 6 : h.k === 'bend' ? 5 : 6.5; if (h.k === 'size' || h.k === 'pt' || h.k === 'fxb') x.rect(q[0] - r + 1, q[1] - r + 1, r * 2 - 2, r * 2 - 2); else x.arc(...q, r, 0, 7); x.fillStyle = { rot: '#ffd23e', tail: '#ff5c8a', bend: '#b98cff', joint: '#ff9d3c', turn3: '#39d98a', size3: '#ffffff', fxc: '#ff9d3c', side: '#bcd7ff' }[h.k] || '#ffffff'; x.fill(); x.lineWidth = 1.6; x.strokeStyle = '#123'; x.stroke(); }
    }
    if (ed.gesture?.tool?.over && F.dist(ed.gesture.X, ed.gesture.Y, ed.gesture.X0, ed.gesture.Y0) > 2) ed.gesture.tool.over(ed, ed.gesture, x);
    if (ed.tool === 'cut' && !ed.gesture && ed.hover) { const q = v.in(ed.hover.X, ed.hover.Y), c = ed.panelAt(...q); if (c) { poly(c.pts); x.lineWidth = 2; x.strokeStyle = '#ff466e'; x.stroke(); } }
    if (ed.tool === 'space' && !ed.gesture && ed.hover) { const q = v.in(ed.hover.X, ed.hover.Y)[1]; x.beginPath(); x.moveTo(...v.out(0, q)); x.lineTo(...v.out(p.w, q)); x.strokeStyle = '#3cc88c'; x.lineWidth = 2; x.stroke(); }
    if (ed.hover && !ed.hover.touch && !ed.held && (ed.tool === 'brush' || ed.tool === 'eraser')) { const R = Math.max(1.5, ed.brush().size / 2 * v.s); x.beginPath(); x.arc(ed.hover.X, ed.hover.Y, R, 0, 7); x.lineWidth = 2.2; x.strokeStyle = 'rgba(0,0,0,.55)'; x.stroke(); x.lineWidth = 1; x.strokeStyle = 'rgba(255,255,255,.95)'; x.stroke(); }
    x.restore();
    if (ed.sel && !ed.antT) ed.antT = setTimeout(() => { ed.antT = 0; if (!ed.closed && ed.sel) ed.paintOver(); }, 110);
  };
})();
