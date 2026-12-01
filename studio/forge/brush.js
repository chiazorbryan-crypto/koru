// Koru Forge: brushes and strokes. A stroke is drawn into its own buffer, so its see-through amount doesn't build up where it crosses itself,
// and becomes part of the layer only when the pen lifts.
'use strict';
(function () {
  const F = window.FORGE, T = F.T;
  // kind: ink (clean edges), stamp (a tip pressed along the line), blend (smears what's there)
  const B = (id, name, group, o) => ({ id, name, group, kind: 'ink', size: 12, min: .15, opacity: 1, flow: 1, smooth: .45, taper: 0, pSize: 1, pFlow: 0, spacing: .12, tip: 'round', hard: .9, jitter: 0, scatter: 0, grain: null, depth: .6, turn: 'none', ...o });
  F.BRUSHES = [
    B('gpen', 'G-pen', 'Ink', { size: 14, min: .06, taper: 1, smooth: .55 }),
    B('fine', 'Fine liner', 'Ink', { size: 6, min: .85, pSize: .15, taper: 0 }),
    B('brushpen', 'Brush pen', 'Ink', { size: 34, min: .03, taper: 1.4, smooth: .6 }),
    B('marker', 'Bold marker', 'Ink', { size: 40, min: 1, pSize: 0 }),
    B('callig', 'Calligraphy', 'Ink', { kind: 'stamp', tip: 'flat', size: 30, min: .9, pSize: .2, spacing: .03, hard: 1, turn: 'fixed', angle: -.7 }),
    B('pencil', 'Pencil', 'Sketch', { kind: 'stamp', tip: 'round', size: 9, min: .45, hard: .55, flow: .5, pFlow: .8, spacing: .14, grain: 'paper', depth: .75, smooth: .25 }),
    B('soft', 'Soft pencil', 'Sketch', { kind: 'stamp', tip: 'round', size: 26, min: .5, hard: .3, flow: .32, pFlow: .9, spacing: .1, grain: 'paper', depth: .85, smooth: .2 }),
    B('blue', 'Rough sketch', 'Sketch', { kind: 'stamp', tip: 'round', size: 11, min: .5, hard: .6, flow: .4, pFlow: .7, grain: 'paper', depth: .5, smooth: .2 }),
    B('charcoal', 'Charcoal', 'Sketch', { kind: 'stamp', tip: 'chalk', size: 46, min: .5, flow: .6, pFlow: .5, spacing: .08, turn: 'random', grain: 'rough', depth: .8 }),
    B('paint', 'Paint', 'Paint', { kind: 'stamp', tip: 'round', size: 60, min: .35, hard: .75, flow: .7, pFlow: .5, spacing: .06 }),
    B('air', 'Airbrush', 'Paint', { kind: 'stamp', tip: 'round', size: 160, min: 1, hard: 0, flow: .09, pFlow: 1, pSize: 0, spacing: .07, smooth: .2 }),
    B('water', 'Watercolour', 'Paint', { kind: 'stamp', tip: 'wet', size: 90, min: .5, flow: .16, opacity: .7, spacing: .1, turn: 'random', jitter: .08, grain: 'paper', depth: .35 }),
    B('gouache', 'Dry brush', 'Paint', { kind: 'stamp', tip: 'bristle', size: 70, min: .6, flow: .75, spacing: .035, turn: 'follow', grain: 'rough', depth: .35 }),
    B('blend', 'Blend', 'Paint', { kind: 'blend', tip: 'round', size: 60, min: .6, hard: .35, flow: .62, spacing: .08, smooth: .2 }),
    B('tone1', 'Screentone, light', 'Comic', { kind: 'ink', size: 110, min: 1, pSize: 0, grain: 'tone20', depth: 1 }),
    B('tone2', 'Screentone, dark', 'Comic', { kind: 'ink', size: 110, min: 1, pSize: 0, grain: 'tone50', depth: 1 }),
    B('lines', 'Line tone', 'Comic', { kind: 'ink', size: 110, min: 1, pSize: 0, grain: 'lines', depth: 1 }),
    B('hatch', 'Cross-hatch', 'Comic', { kind: 'ink', size: 90, min: 1, pSize: 0, grain: 'hatch', depth: 1 }),
    B('spatter', 'Splatter', 'Comic', { kind: 'stamp', tip: 'spatter', size: 130, min: .7, flow: 1, spacing: .5, turn: 'random', jitter: .5, scatter: .5 }),
    B('sparkle', 'Sparkles', 'Comic', { kind: 'stamp', tip: 'star', size: 60, min: .6, flow: 1, spacing: 1.1, turn: 'random', jitter: .6, scatter: .9 }),
    B('leaf', 'Leaves', 'Comic', { kind: 'stamp', tip: 'leaf', size: 54, min: .7, flow: 1, spacing: .45, turn: 'random', jitter: .4, scatter: .7 }),
    B('cloud', 'Clouds', 'Comic', { kind: 'stamp', tip: 'cloud', size: 150, min: .7, flow: .5, spacing: .2, turn: 'random', jitter: .35, scatter: .25 }),
    B('eraser', 'Eraser', 'Eraser', { size: 40, min: .4, erase: true }),
    B('esoft', 'Soft eraser', 'Eraser', { kind: 'stamp', tip: 'round', size: 120, hard: 0, min: 1, pSize: 0, flow: .15, spacing: .07, erase: true })
  ];
  F.brush = id => F.BRUSHES.find(b => b.id === id);

  // ---------- tips: white-free alpha shapes made in code ----------
  const tips = new Map();
  function tip(name, hard) {
    const k = name + '|' + Math.round(hard * 20); if (tips.has(k)) return tips.get(k);
    const n = 256, c = F.canvas(n, n), x = F.cx(c), r = F.rng(name.length * 977 + 5), R = n / 2 - 2;
    const dot = (px, py, pr, a = 1) => { x.globalAlpha = a; x.beginPath(); x.arc(px, py, pr, 0, 7); x.fill(); };
    x.fillStyle = '#000';
    if (name === 'round') { const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, R); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(F.clamp(hard, 0, .985), 'rgba(0,0,0,1)'); if (hard < .6) { const h = hard, at = t => h + (1 - h) * t; g.addColorStop(at(.35), 'rgba(0,0,0,.72)'); g.addColorStop(at(.6), 'rgba(0,0,0,.32)'); g.addColorStop(at(.82), 'rgba(0,0,0,.08)'); } g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, n, n); }
    else if (name === 'flat') { x.save(); x.translate(n / 2, n / 2); x.scale(1, .22); x.beginPath(); x.arc(0, 0, R, 0, 7); x.fill(); x.restore(); }
    else if (name === 'chalk') for (let i = 0; i < 900; i++) { const a = r() * 7, d = Math.sqrt(r()) * R; dot(n / 2 + Math.cos(a) * d, n / 2 + Math.sin(a) * d, 1 + r() * 5, .25 + r() * .6); }
    else if (name === 'wet') { const g = x.createRadialGradient(n / 2, n / 2, R * .2, n / 2, n / 2, R * .96); g.addColorStop(0, 'rgba(0,0,0,.45)'); g.addColorStop(.75, 'rgba(0,0,0,.6)'); g.addColorStop(.92, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.beginPath(); for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 2, d = R * (.88 + .1 * Math.sin(a * 3 + 1) * Math.cos(a * 5)); x.lineTo(n / 2 + Math.cos(a) * d, n / 2 + Math.sin(a) * d); } x.fill(); }
    else if (name === 'bristle') for (let i = 0; i < 46; i++) { const py = n / 2 + (r() * 2 - 1) * R * .95; x.globalAlpha = .35 + r() * .65; x.fillRect(n / 2 - 10 - r() * 14, py, 20 + r() * 24, 1.5 + r() * 5); }
    else if (name === 'spatter') for (let i = 0; i < 60; i++) { const a = r() * 7, d = r() * R * .95; dot(n / 2 + Math.cos(a) * d, n / 2 + Math.sin(a) * d, r() < .12 ? 8 + r() * 14 : 1 + r() * 4); }
    else if (name === 'star') { x.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, d = i % 2 ? R * .13 : R; x.lineTo(n / 2 + Math.cos(a) * d, n / 2 + Math.sin(a) * d); } x.fill(); }
    else if (name === 'leaf') { x.beginPath(); x.moveTo(n / 2, 6); x.bezierCurveTo(n * .86, n * .28, n * .82, n * .74, n / 2, n - 6); x.bezierCurveTo(n * .18, n * .74, n * .14, n * .28, n / 2, 6); x.fill(); x.globalCompositeOperation = 'destination-out'; x.fillRect(n / 2 - 2, n * .2, 4, n * .7); }
    else if (name === 'cloud') for (let i = 0; i < 9; i++) { const a = i / 9 * 7, g = x.createRadialGradient(n / 2 + Math.cos(a) * R * .4, n / 2 + Math.sin(a) * R * .35, 0, n / 2 + Math.cos(a) * R * .4, n / 2 + Math.sin(a) * R * .35, R * .55); g.addColorStop(0, 'rgba(0,0,0,.6)'); g.addColorStop(.7, 'rgba(0,0,0,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, n, n); }
    tips.set(k, c); return c;
  }
  // the same tip in a colour and about the size it's needed (kept, so a stroke doesn't rebuild it)
  const tinted = new Map();
  function tint(b, color, d) {
    const n = d > 160 ? 256 : d > 80 ? 160 : d > 40 ? 80 : d > 20 ? 40 : 20, k = b.tip + '|' + Math.round(b.hard * 20) + '|' + color + '|' + n;
    let c = tinted.get(k); if (c) return c;
    c = F.canvas(n, n); const x = F.cx(c); x.imageSmoothingQuality = 'high'; x.drawImage(tip(b.tip, b.hard), 0, 0, n, n); x.globalCompositeOperation = 'source-in'; x.fillStyle = color; x.fillRect(0, 0, n, n);
    if (tinted.size > 60) tinted.delete(tinted.keys().next().value);
    tinted.set(k, c); return c;
  }
  // ---------- paper and tones: patterns that repeat every 512 px, so they line up across tiles ----------
  const pats = new Map();
  F.grain = name => {
    if (pats.has(name)) return pats.get(name);
    const c = F.canvas(T, T), x = F.cx(c), r = F.rng(name.length * 31 + 7);
    if (/^tone/.test(name)) {
      const p = 16, cov = Number(name.slice(4)) / 100, rad = Math.sqrt(cov * p * p / 2 / Math.PI); x.fillStyle = '#000';
      for (let j = 0; j < T / p + 1; j++) for (let i = 0; i < T / p + 1; i++) for (const [ox, oy] of [[0, 0], [p / 2, p / 2]]) { x.beginPath(); x.arc(i * p + ox, j * p + oy, rad, 0, 7); x.fill(); }
    } else if (name === 'lines') { x.fillStyle = '#000'; for (let i = 0; i < T; i += 8) x.fillRect(0, i, T, 2.4); }
    else if (name === 'hatch') { x.strokeStyle = '#000'; x.lineWidth = 1.8; for (let i = -T; i < T * 2; i += 16) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + T, T); x.moveTo(i + T, 0); x.lineTo(i, T); x.stroke(); } }
    else {   // paper: smooth noise that wraps around
      const n = name === 'rough' ? 64 : 128, v = new Float32Array(n * n), im = x.createImageData(T, T); for (let i = 0; i < v.length; i++) v[i] = r();
      const at = (a, b) => v[((b + n) % n) * n + (a + n) % n], q = T / n;
      for (let yy = 0; yy < T; yy++) for (let xx = 0; xx < T; xx++) { const fx = xx / q, fy = yy / q, a = fx | 0, b = fy | 0, u = fx - a, w = fy - b; let z = (at(a, b) * (1 - u) + at(a + 1, b) * u) * (1 - w) + (at(a, b + 1) * (1 - u) + at(a + 1, b + 1) * u) * w; z = F.clamp((z * .75 + r() * .25 - .28) * 2.1, 0, 1); im.data[(yy * T + xx) * 4 + 3] = z * 255; }
      x.putImageData(im, 0, 0);
    }
    pats.set(name, c); return c;
  };

  // ---------- a stroke ----------
  F.Stroke = class {
    constructor(ed, layer, brush, color, o = {}) {
      this.ed = ed; this.layer = layer; this.b = brush; this.color = color; this.o = o; this.pts = []; this.raw = []; this.sm = null; this.len = 0; this.left = 0; this.r = F.rng(o.seed || (Math.random() * 1e9)); this.box = null; this.fake = 0;
      this.live = { layer: layer.id, tiles: new Map() };
      this.op = brush.erase ? 'destination-out' : layer.alphaLock ? 'source-atop' : o.mode || 'source-over';
      const pg = ed.page; this.lim = { x0: 0, y0: 0, x1: Math.floor((pg.w - 1) / T), y1: Math.floor((pg.h - 1) / T) };
      ed.live = this.live;
    }
    // pressure: a pen's own, or made from speed for a mouse
    press(p, x, y, t, pen) {
      if (pen) return F.clamp(Math.pow(p, this.o.curve || 1), .01, 1);
      const l = this.raw.at(-1); if (!l) { this.fake = .55; return this.fake; }
      const v = F.dist(l.x, l.y, x, y) / Math.max(1, t - l.t) * (this.ed.view?.s || 1); this.fake += (F.clamp(1.02 - v * .24, .38, 1) - this.fake) * .18; return this.fake;
    }
    add(x, y, p, t, pen) {
      if (!isFinite(x) || !isFinite(y)) return;
      const pr = this.press(p, x, y, t, pen); this.raw.push({ x, y, t });
      if (this.o.snap) [x, y] = this.o.snap(x, y, this);
      if (!this.sm) { this.sm = { x, y, p: pr }; this.point(x, y, pr); return; }
      const k = 1 - F.clamp(this.o.smooth ?? this.b.smooth, 0, .97); this.sm.x += (x - this.sm.x) * k; this.sm.y += (y - this.sm.y) * k; this.sm.p += (pr - this.sm.p) * .4; this.last = { x, y };
      this.point(this.sm.x, this.sm.y, this.sm.p);
    }
    point(x, y, p) {
      const a = this.pts, q = a.at(-1); if (q && F.dist(q.x, q.y, x, y) < .3) { q.p = Math.max(q.p, p); return; }
      a.push({ x, y, p }); const n = a.length;
      if (n === 1) return;
      if (n === 2) return;
      this.curve(a[n - 3], a[n - 2], a[n - 1], n === 3);
    }
    // from the middle of a-b to the middle of b-c, bending at b
    curve(a, b, c, first, lastPart) {
      const s = first ? a : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, p: (a.p + b.p) / 2 }, e = lastPart ? c : { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2, p: (b.p + c.p) / 2 };
      const L = F.dist(s.x, s.y, b.x, b.y) + F.dist(b.x, b.y, e.x, e.y), n = Math.max(2, Math.ceil(L / 3)), out = []; let px = s.x, py = s.y, pp = s.p;
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t, x = u * u * s.x + 2 * u * t * b.x + t * t * e.x, y = u * u * s.y + 2 * u * t * b.y + t * t * e.y, p = F.lerp(s.p, e.p, t);
        this.march(px, py, pp, x, y, p, out); px = x; py = y; pp = p;
      }
      this.put(out);
    }
    radius(p, at) {
      const b = this.b, f = F.lerp(1, F.lerp(b.min, 1, p), b.pSize || 0); let r = (this.o.size ?? b.size) / 2 * f;
      if (b.taper && !this.o.noTaper) { const tl = (this.o.size ?? b.size) * 3.2 * b.taper, k = Math.min(1, at / tl); r *= .12 + .88 * Math.sin(k * Math.PI / 2); if (this.total != null) { const e = Math.min(1, (this.total - at) / (tl * 1.15)); r *= .06 + .94 * Math.sin(Math.max(0, e) * Math.PI / 2); } }
      return Math.max(.3, r);
    }
    step(r) { const b = this.b; return b.kind === 'ink' ? F.clamp(Math.sqrt(r) * .95, .35, 14) : Math.max(.7, r * 2 * b.spacing); }
    march(x0, y0, p0, x1, y1, p1, out) {
      const d = F.dist(x0, y0, x1, y1); if (!d) return; let at = this.left;
      while (at <= d) { const k = at / d, x = x0 + (x1 - x0) * k, y = y0 + (y1 - y0) * k, p = p0 + (p1 - p0) * k, r = this.radius(p, this.len + at); out.push(this.mark(x, y, r, p, Math.atan2(y1 - y0, x1 - x0))); at += this.step(r); if (out.length > 60000) break; }
      this.left = at - d; this.len += d;
    }
    mark(x, y, r, p, dir) {
      const b = this.b, R = this.r; let a = b.kind === 'ink' ? 1 : b.flow * (b.pFlow ? F.lerp(1, p, b.pFlow) : 1);
      if (b.jitter) r *= 1 - b.jitter * R();
      if (b.scatter) { const q = R() * 7, s = R() * r * 2 * b.scatter; x += Math.cos(q) * s; y += Math.sin(q) * s; }
      return { x, y, r, a, rot: b.turn === 'random' ? R() * 7 : b.turn === 'follow' ? dir : b.turn === 'fixed' ? b.angle || 0 : 0 };
    }
    put(marks) {
      if (!marks.length) return; const sym = this.ed.symmetry; let all = marks;
      if (sym) { all = []; for (const f of sym) for (const m of marks) all.push(f(m)); }
      this.b.kind === 'blend' ? this.smear(all) : this.stamp(all);
    }
    tile(tx, ty) {
      if (tx < this.lim.x0 || ty < this.lim.y0 || tx > this.lim.x1 || ty > this.lim.y1) return null;
      const k = F.key(tx, ty); let t = this.live.tiles.get(k);
      if (!t) { const base = this.layer.tiles.get(k); t = { tx, ty, base: base?.cv || null, stamp: F.canvas(T, T), merged: F.newTileCanvas(base?.cv), d: null }; this.live.tiles.set(k, t); }
      return t;
    }
    stamp(marks) {
      let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const by = new Map();
      for (const m of marks) {
        const q = this.b.kind === 'ink' ? m.r + 1.5 : m.r * 1.42 + 1.5; const x0 = m.x - q, y0 = m.y - q, x1 = m.x + q, y1 = m.y + q; if (x0 < a) a = x0; if (y0 < b) b = y0; if (x1 > c) c = x1; if (y1 > d) d = y1;
        for (let ty = Math.floor(y0 / T); ty <= Math.floor(y1 / T); ty++) for (let tx = Math.floor(x0 / T); tx <= Math.floor(x1 / T); tx++) { const t = this.tile(tx, ty); if (!t) continue; let l = by.get(t); if (!l) by.set(t, l = { m: [], a: 1e9, b: 1e9, c: -1e9, d: -1e9 }); l.m.push(m); l.a = Math.min(l.a, x0); l.b = Math.min(l.b, y0); l.c = Math.max(l.c, x1); l.d = Math.max(l.d, y1); }
      }
      const color = this.b.erase ? '#000000' : this.color;
      for (const [t, l] of by) {
        const x = F.cx(t.stamp); x.save(); x.translate(-t.tx * T, -t.ty * T);
        if (this.ed.sel) x.clip(this.ed.sel.path, 'evenodd');
        if (this.b.kind === 'ink') { x.fillStyle = color; x.globalAlpha = 1; x.beginPath(); for (const m of l.m) { x.moveTo(m.x + m.r, m.y); x.arc(m.x, m.y, m.r, 0, Math.PI * 2); } x.fill(); }
        else for (const m of l.m) { const im = tint(this.b, color, m.r * 2); x.globalAlpha = m.a; if (m.rot) { x.save(); x.translate(m.x, m.y); x.rotate(m.rot); x.drawImage(im, -m.r, -m.r, m.r * 2, m.r * 2); x.restore(); } else x.drawImage(im, m.x - m.r, m.y - m.r, m.r * 2, m.r * 2); }
        x.restore(); this.merge(t, l.a - t.tx * T, l.b - t.ty * T, l.c - t.tx * T, l.d - t.ty * T);
      }
      if (c > a) this.mark2(a, b, c - a, d - b);
    }
    // the tile as it looks with the stroke on it, in the box that changed
    merge(t, x0, y0, x1, y1) {
      x0 = F.clamp(Math.floor(x0), 0, T); y0 = F.clamp(Math.floor(y0), 0, T); x1 = F.clamp(Math.ceil(x1), 0, T); y1 = F.clamp(Math.ceil(y1), 0, T); const w = x1 - x0, h = y1 - y0; if (w < 1 || h < 1) return;
      let src = t.stamp;
      if (this.b.grain) {
        const g = this.gr ||= F.canvas(T, T), x = F.cx(g); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.clearRect(x0, y0, w, h); x.drawImage(t.stamp, x0, y0, w, h, x0, y0, w, h);
        if (this.b.depth >= 1) { x.globalCompositeOperation = 'destination-in'; x.save(); x.beginPath(); x.rect(x0, y0, w, h); x.clip(); x.drawImage(F.grain(this.b.grain), 0, 0); x.restore(); }
        else { x.globalCompositeOperation = 'destination-out'; x.globalAlpha = this.b.depth; x.drawImage(F.grain(this.b.grain), x0, y0, w, h, x0, y0, w, h); }
        src = g;
      }
      const m = F.cx(t.merged); m.save(); m.globalCompositeOperation = 'copy'; m.beginPath(); m.rect(x0, y0, w, h); m.clip();
      if (t.base) m.drawImage(t.base, 0, 0); else m.clearRect(x0, y0, w, h);
      m.globalCompositeOperation = this.op; m.globalAlpha = this.o.opacity ?? this.b.opacity; m.drawImage(src, x0, y0, w, h, x0, y0, w, h); m.restore();
    }
    // smear: carry a little of what's under the brush along
    smear(marks) {
      for (const m of marks) {
        const n = Math.max(4, Math.ceil(m.r * 2)); const x0 = Math.round(m.x - n / 2), y0 = Math.round(m.y - n / 2);
        const grab = F.canvas(n, n), g = F.cx(grab);
        for (let ty = Math.floor(y0 / T); ty <= Math.floor((y0 + n) / T); ty++) for (let tx = Math.floor(x0 / T); tx <= Math.floor((x0 + n) / T); tx++) { const t = this.live.tiles.get(F.key(tx, ty)), b = t ? t.merged : this.layer.tiles.get(F.key(tx, ty))?.cv; if (b) g.drawImage(b, tx * T - x0, ty * T - y0); }
        if (this.carry && this.carry.width === n) {
          const c = F.cx(this.carry); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1 - m.a; c.drawImage(grab, 0, 0); c.globalAlpha = 1;
          const st = F.canvas(n, n), s = F.cx(st); s.drawImage(this.carry, 0, 0); s.globalCompositeOperation = 'destination-in'; s.drawImage(tip(this.b.tip, this.b.hard), 0, 0, n, n);
          for (let ty = Math.floor(y0 / T); ty <= Math.floor((y0 + n) / T); ty++) for (let tx = Math.floor(x0 / T); tx <= Math.floor((x0 + n) / T); tx++) {
            const t = this.tile(tx, ty); if (!t) continue; const x = F.cx(t.merged); x.save(); x.translate(-tx * T, -ty * T); if (this.ed.sel) x.clip(this.ed.sel.path, 'evenodd');
            x.globalCompositeOperation = this.layer.alphaLock ? 'source-atop' : 'source-over'; x.globalAlpha = this.o.opacity ?? this.b.opacity; x.drawImage(st, x0, y0); x.restore();
          }
          this.mark2(x0, y0, n, n);
        } else this.carry = grab;
      }
    }
    mark2(x, y, w, h) { this.ed.dirty(x, y, w, h); const b = this.box; if (!b) this.box = { x, y, w, h }; else { const X = Math.min(b.x, x), Y = Math.min(b.y, y); this.box = { x: X, y: Y, w: Math.max(b.x + b.w, x + w) - X, h: Math.max(b.y + b.h, y + h) - Y }; } }
    // redraw the whole line from these points (end taper, snapped shapes)
    redo(pts) {
      for (const t of this.live.tiles.values()) { F.cx(t.stamp).clearRect(0, 0, T, T); this.merge(t, 0, 0, T, T); }
      if (this.box) this.ed.dirty(this.box.x, this.box.y, this.box.w, this.box.h);
      this.len = 0; this.left = 0; this.pts = []; let L = 0; for (let i = 1; i < pts.length; i++) L += F.dist(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y); this.total = L;
      if (pts.length === 1) { this.dot(pts[0]); return; }
      if (pts.length === 2) { const o = []; this.march(pts[0].x, pts[0].y, pts[0].p, pts[1].x, pts[1].y, pts[1].p, o); this.put(o); this.pts = pts; return; }
      for (const p of pts) { this.pts.push(p); const n = this.pts.length; if (n > 2) this.curve(this.pts[n - 3], this.pts[n - 2], this.pts[n - 1], n === 3, n === pts.length); }
    }
    dot(p) { const r = Math.max(.5, (this.o.size ?? this.b.size) / 2 * F.lerp(1, F.lerp(this.b.min, 1, p.p), this.b.pSize || 0)); this.put([this.mark(p.x, p.y, r, p.p, 0)]); if (this.b.kind === 'blend') this.carry = null; }
    end() {
      const a = this.pts;
      if (!a.length) { this.cancel(); return false; }
      if (!this.shaped) {
        // catch up with the pen, then finish the last bit
        if (this.last && this.sm && F.dist(this.sm.x, this.sm.y, this.last.x, this.last.y) > 1) { const n = 4, sx = this.sm.x, sy = this.sm.y; for (let i = 1; i <= n; i++) this.point(F.lerp(sx, this.last.x, i / n), F.lerp(sy, this.last.y, i / n), this.sm.p * (1 - i / n * .2)); }
        const n = a.length;
        if (n === 1) this.dot(a[0]);
        else if (this.b.taper && !this.o.noTaper && this.b.kind === 'ink') this.redo(a.slice());
        else { const o = [], p = n > 2 ? { x: (a[n - 2].x + a[n - 1].x) / 2, y: (a[n - 2].y + a[n - 1].y) / 2, p: (a[n - 2].p + a[n - 1].p) / 2 } : a[0]; this.march(p.x, p.y, p.p, a[n - 1].x, a[n - 1].y, a[n - 1].p, o); this.put(o); }
      }
      this.commit(); return true;
    }
    commit() {
      const l = this.layer;
      for (const [k, t] of this.live.tiles) { if (!t.base && F.empty(t.merged)) continue; l.tiles.set(k, new F.Tile(t.merged)); }
      if (this.ed.live === this.live) this.ed.live = null;
    }
    cancel() { if (this.ed.live === this.live) this.ed.live = null; if (this.box) this.ed.dirty(this.box.x, this.box.y, this.box.w, this.box.h); }
  };

  // ---------- hold still at the end of a line: it becomes a clean shape ----------
  F.shape = pts => {
    if (pts.length < 4) return null;
    const a = pts[0], z = pts.at(-1); let L = 0; for (let i = 1; i < pts.length; i++) L += F.dist(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
    const gap = F.dist(a.x, a.y, z.x, z.y); if (L < 20) return null;
    const off = (p, q, r) => Math.abs((r.y - q.y) * p.x - (r.x - q.x) * p.y + r.x * q.y - r.y * q.x) / (F.dist(q.x, q.y, r.x, r.y) || 1);
    const line = (A, B, p = .75) => Array.from({ length: 9 }, (_, i) => ({ x: F.lerp(A.x, B.x, i / 8), y: F.lerp(A.y, B.y, i / 8), p }));
    let worst = 0; for (const p of pts) worst = Math.max(worst, off(p, a, z));
    if (gap > L * .9 && worst < gap * .09) {
      let { x, y } = z; const q = Math.atan2(y - a.y, x - a.x), near = Math.round(q / (Math.PI / 12)) * Math.PI / 12; if (Math.abs(q - near) < .06) { x = a.x + Math.cos(near) * gap; y = a.y + Math.sin(near) * gap; }
      return { kind: 'line', pts: line(a, { x, y }) };
    }
    if (gap < L * .22) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
      let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2, er = 0, rr = 0;
      if (rx < 4 || ry < 4) return null;
      if (Math.abs(rx - ry) < Math.max(rx, ry) * .14) rx = ry = (rx + ry) / 2;
      for (const p of pts) er += Math.abs(Math.hypot((p.x - cx) / rx, (p.y - cy) / ry) - 1); er /= pts.length;
      for (const p of pts) rr += Math.min(Math.abs(p.x - x0), Math.abs(p.x - x1), Math.abs(p.y - y0), Math.abs(p.y - y1)) / Math.max(rx, ry); rr /= pts.length;
      const poly = c => { const o = []; for (let i = 0; i < c.length; i++) o.push(...line(c[i], c[(i + 1) % c.length])); return o; };
      const corners = F.corners([...pts, pts[0]], Math.max(rx, ry) * .2);
      if (corners.length === 3 && er > .1) return { kind: 'triangle', pts: poly(corners), poly: corners };
      if (rr < er * .75 && rr < .1) return { kind: 'rectangle', pts: poly([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]), poly: 1 };
      if (er < .2) return { kind: 'ellipse', pts: Array.from({ length: 65 }, (_, i) => { const q = i / 64 * Math.PI * 2; return { x: cx + Math.cos(q) * rx, y: cy + Math.sin(q) * ry, p: .75 }; }) };
      if (corners.length >= 3 && corners.length <= 8) return { kind: 'polygon', pts: poly(corners), poly: corners };
    }
    // an open curve: the same curve, smoother
    const n = pts.length, pick = i => pts[F.clamp(Math.round(i), 0, n - 1)], m = 5, o = []; const c = Array.from({ length: m }, (_, i) => pick(i / (m - 1) * (n - 1)));
    for (let i = 0; i <= 40; i++) { const t = i / 40 * (m - 1), j = Math.min(m - 2, t | 0), u = t - j, p0 = c[Math.max(0, j - 1)], p1 = c[j], p2 = c[j + 1], p3 = c[Math.min(m - 1, j + 2)], f = k => .5 * (2 * p1[k] + (p2[k] - p0[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * u * u * u); o.push({ x: f('x'), y: f('y'), p: .75 }); }
    return { kind: 'curve', pts: o };
  };
  // the corners of a rough closed outline
  F.corners = (pts, eps) => {
    const rdp = (a, b) => { let w = 0, k = -1; const A = pts[a], B = pts[b], d = F.dist(A.x, A.y, B.x, B.y); for (let i = a + 1; i < b; i++) { const p = pts[i], e = d < 1 ? F.dist(p.x, p.y, A.x, A.y) : Math.abs((B.y - A.y) * p.x - (B.x - A.x) * p.y + B.x * A.y - B.y * A.x) / d; if (e > w) { w = e; k = i; } } return w > eps ? [...rdp(a, k), ...rdp(k, b).slice(1)] : [a, b]; };
    const c = rdp(0, pts.length - 1).map(i => pts[i]); c.pop(); return c.filter((p, i) => { const q = c[(i + 1) % c.length]; return c.length < 4 || F.dist(p.x, p.y, q.x, q.y) > eps * .8; });
  };

  // ---------- fill ----------
  // img: ImageData of what to look at. Gives a Uint8Array of what to fill. gap: how wide a hole in the lines is still treated as closed.
  F.flood = (img, sx, sy, { tol = 32, gap = 0, expand = 1 } = {}) => {
    const w = img.width, h = img.height, d = img.data, n = w * h; sx |= 0; sy |= 0; if (sx < 0 || sy < 0 || sx >= w || sy >= h) return null;
    const o = (sy * w + sx) * 4, R = d[o], G = d[o + 1], Bc = d[o + 2], A = d[o + 3], wall = new Uint8Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) { const a = d[j + 3]; let e; if (A < 8 && a < 8) e = 0; else e = Math.max(Math.abs(d[j] - R), Math.abs(d[j + 1] - G), Math.abs(d[j + 2] - Bc), Math.abs(a - A)); if (e > tol) wall[i] = 1; }
    const grow = (src, r) => {   // a square brush, one direction at a time
      const t = new Uint8Array(n), u = new Uint8Array(n);
      for (let y = 0; y < h; y++) { let c = -1e9; const b = y * w; for (let x = 0; x < w; x++) { if (src[b + x]) c = x; if (x - c <= r) t[b + x] = 1; } c = 1e9; for (let x = w - 1; x >= 0; x--) { if (src[b + x]) c = x; if (c - x <= r) t[b + x] = 1; } }
      const near = new Int32Array(w).fill(-1e9); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { if (t[i]) near[x] = y; if (y - near[x] <= r) u[i] = 1; } near.fill(1e9); for (let y = h - 1; y >= 0; y--) for (let x = w - 1, i = y * w + w - 1; x >= 0; x--, i--) { if (t[i]) near[x] = y; if (near[x] - y <= r) u[i] = 1; }
      return u;
    };
    let g = Math.round(gap / 2), block = wall; for (; g > 0; g = g > 2 ? g >> 1 : 0) { block = grow(wall, g); if (!block[sy * w + sx]) break; block = wall; }
    if (block === wall) g = 0;
    const m = new Uint8Array(n), st = [sy * w + sx]; let cnt = 0;
    while (st.length) {
      const i = st.pop(); if (m[i] || block[i]) continue;
      const y = (i / w) | 0, row = y * w; let a = i, b = i; while (a > row && !block[a - 1] && !m[a - 1]) a--; while (b < row + w - 1 && !block[b + 1] && !m[b + 1]) b++;
      for (let k = a, up = true, dn = true; k <= b; k++) { m[k] = 1; cnt++; if (y > 0) { const q = k - w; if (!block[q] && !m[q]) { if (up) { st.push(q); up = false; } } else up = true; } if (y < h - 1) { const q = k + w; if (!block[q] && !m[q]) { if (dn) { st.push(q); dn = false; } } else dn = true; } }
    }
    if (!cnt) return null;
    // grow back to the lines (never through them), then a little under them
    if (g) { let edge = []; for (let i = 0; i < n; i++) if (m[i]) edge.push(i); for (let k = 0; k < g && edge.length; k++) { const nx = []; for (const i of edge) { const x = i % w; if (x > 0 && !m[i - 1] && !wall[i - 1]) { m[i - 1] = 1; nx.push(i - 1); } if (x < w - 1 && !m[i + 1] && !wall[i + 1]) { m[i + 1] = 1; nx.push(i + 1); } if (i >= w && !m[i - w] && !wall[i - w]) { m[i - w] = 1; nx.push(i - w); } if (i < n - w && !m[i + w] && !wall[i + w]) { m[i + w] = 1; nx.push(i + w); } } edge = nx; } }
    return { mask: expand > 0 ? grow(m, Math.round(expand)) : m, w, h };
  };
  // a mask as a coloured picture
  F.maskCanvas = ({ mask, w, h }, color) => { const c = F.canvas(w, h), x = F.cx(c), im = x.createImageData(w, h), d = new Uint32Array(im.data.buffer), [r, g, b] = F.hexRgb(color), v = (255 << 24 | b << 16 | g << 8 | r) >>> 0; for (let i = 0; i < mask.length; i++) if (mask[i]) d[i] = v; x.putImageData(im, 0, 0); return c; };
  // a mask's outline as closed loops of points
  F.trace = ({ mask, w, h }, ox = 0, oy = 0) => {
    const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] ? 1 : 0, next = new Map(), id = (x, y) => y * (w + 1) + x, add = (a, b) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y)) { if (!at(x, y - 1)) add(id(x, y), id(x + 1, y)); if (!at(x + 1, y)) add(id(x + 1, y), id(x + 1, y + 1)); if (!at(x, y + 1)) add(id(x + 1, y + 1), id(x, y + 1)); if (!at(x - 1, y)) add(id(x, y + 1), id(x, y)); }
    const loops = [], P = v => [v % (w + 1), (v / (w + 1)) | 0];
    for (const [s] of next) while (next.get(s)?.length) {
      const loop = []; let c = s, dir = null;
      for (;;) { const l = next.get(c); if (!l || !l.length) break; const n = l.pop(), [x, y] = P(c), [X, Y] = P(n), d = (X - x) + ',' + (Y - y); if (d !== dir) loop.push([x + ox, y + oy]); dir = d; c = n; if (c === s) break; }
      if (loop.length > 2) loops.push(loop);
    }
    return loops;
  };
})();
