// Koru Forge, the engine: projects, pages, layers, tiles, drawing them on screen, undo.
// - Painted layers are sparse 512 px tiles. A tile is never changed once it's part of a layer: a stroke makes new ones. So undo, versions
//   and autosave only have to remember which tiles there were, and a 40,000 px scroll costs only what's painted on it.
// - Tiles live in normal memory, not on the graphics card, so a graphics driver restart can't wipe a drawing.
'use strict';
(function () {
  const T = 512;
  const F = window.FORGE = { T, MAX: { w: 4096, h: 60000, pageH: 6000, layers: 120, pages: 500, file: 60 * 1024 * 1024, side: 12000 } };
  F.uid = (n = 12) => { const a = 'abcdefghijkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint8Array(n)); let s = ''; for (const b of r) s += a[b & 31]; return s; };
  F.canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; };
  F.cx = c => c._cx || (c._cx = c.getContext('2d', { willReadFrequently: true }));
  F.clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  F.lerp = (a, b, t) => a + (b - a) * t;
  F.dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
  F.rng = seed => { let s = (seed >>> 0) || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  F.hexRgb = h => { const n = parseInt(String(h).slice(1), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  F.rgbHex = (r, g, b) => '#' + [r, g, b].map(v => F.clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

  // ---------- tiles ----------
  // id: its name in storage. cv: the picture, or null when it's only in storage. stored: the picture is safely in storage.
  F.Tile = class { constructor(cv = null, id = F.uid(16)) { this.id = id; this.cv = cv; this.blob = null; this.stored = false; this.mips = null; this.loading = null; } };
  F.newTileCanvas = from => { const c = F.canvas(T, T); if (from) F.cx(c).drawImage(from, 0, 0); return c; };
  // smaller copies for zoomed-out views
  F.mip = (tile, lvl) => {
    if (!lvl || !tile.cv) return tile.cv;
    const m = tile.mips ||= [];
    if (!m[lvl]) { const src = F.mip(tile, lvl - 1), n = T >> lvl, c = F.canvas(n, n), x = F.cx(c); x.imageSmoothingQuality = 'medium'; x.drawImage(src, 0, 0, n, n); m[lvl] = c; }
    return m[lvl];
  };
  F.key = (tx, ty) => tx + ',' + ty;

  // ---------- layers ----------
  const BASE = { visible: true, opacity: 1, blend: 'source-over', lock: false, alphaLock: false, clip: false, draft: false, ref: false };
  F.BLENDS = [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['lighter', 'Add (glow)'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Colour dodge'], ['color-burn', 'Colour burn'], ['hard-light', 'Hard light'], ['soft-light', 'Soft light'], ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Colour'], ['luminosity', 'Luminosity']];
  F.layer = (type, more = {}) => ({ id: F.uid(), type, name: { paint: 'Layer', panel: 'Panel', group: 'Folder', bubble: 'Bubble', text: 'Text', image: 'Picture', fx: 'Effect', pose: 'Pose', fill: 'Fill' }[type] || type, ...BASE, ...(type === 'paint' ? { tiles: new Map() } : {}), ...(type === 'panel' || type === 'group' ? { children: [] } : {}), ...more });
  const DEEP = ['pts', 'tails', 'style', 'pose', 'box', 'p'];
  F.cloneLayer = (l, fresh) => {
    const c = { ...l };
    if (l.tiles) c.tiles = new Map(l.tiles);
    if (l.children) c.children = l.children.map(x => F.cloneLayer(x, fresh));
    for (const k of DEEP) if (l[k]) c[k] = structuredClone(l[k]);
    if (fresh) c.id = F.uid();
    return c;
  };
  F.page = (w, h, more = {}) => { const p = { id: F.uid(), w, h, bg: '#ffffff', layers: [F.layer('paint', { name: 'Layer 1' })], rev: 1, active: null, ...more }; p.active ||= p.layers.at(-1)?.id || null; return p; };
  F.clonePage = (p, fresh) => {
    const c = { ...p, layers: p.layers.map(l => F.cloneLayer(l, fresh)) };
    if (fresh) { c.id = F.uid(); const i = []; F.walk(p.layers, l => i.push(l.id)); const j = []; F.walk(c.layers, l => j.push(l.id)); c.active = j[i.indexOf(p.active)] || j.at(-1) || null; }
    return c;
  };
  F.walk = (list, fn, parent = null) => { for (let i = 0; i < list.length; i++) { const l = list[i]; if (fn(l, list, i, parent) === false) return false; if (l.children && F.walk(l.children, fn, l) === false) return false; } };
  F.find = (page, id) => { let r = null; F.walk(page.layers, (l, list, i, parent) => { if (l.id === id) { r = { l, list, i, parent }; return false; } }); return r; };
  F.count = page => { let n = 0; F.walk(page.layers, () => { n++; }); return n; };

  F.MODES = { pages: [1600, 2400], scroll: [1600, 9600] };
  F.project = ({ title = 'Untitled', mode = 'pages', w, h, rtl = false, pages = 1 } = {}) => {
    const [dw, dh] = F.MODES[mode] || F.MODES.pages; w = F.clamp(Math.round(w || dw), 64, F.MAX.w); h = F.clamp(Math.round(h || dh), 64, mode === 'scroll' ? F.MAX.h : F.MAX.pageH);
    const t = Date.now(); return { v: 1, id: F.uid(), title, mode, w, h, rtl, pages: Array.from({ length: mode === 'scroll' ? 1 : pages }, () => F.page(w, h)), cur: 0, swatches: [], fonts: [], link: null, created: t, updated: t };
  };

  // ---------- drawing a page into any picture ----------
  // m: { s, ox, oy } page px -> target px. clip: the part of the target to draw.
  const pool = [];
  const tmp = (w, h) => { let c = pool.pop(); if (!c) c = F.canvas(w, h); if (c.width < w || c.height < h) { c.width = Math.max(c.width, w); c.height = Math.max(c.height, h); } const x = F.cx(c); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, w, h); return c; };
  const give = c => { if (pool.length < 5 && c.width * c.height < 2.5e7) pool.push(c); };

  function drawTiles(ctx, l, m, clip, env) {
    const s = m.s, live = env.live && env.live.layer === l.id ? env.live.tiles : null;
    const x0 = Math.floor((clip.x - m.ox) / s / T), x1 = Math.floor((clip.x + clip.w - m.ox - 1e-6) / s / T), y0 = Math.floor((clip.y - m.oy) / s / T), y1 = Math.floor((clip.y + clip.h - m.oy - 1e-6) / s / T);
    const lvl = s >= .75 ? 0 : Math.min(3, Math.floor(Math.log2(1 / s) + .4));
    ctx.imageSmoothingEnabled = s < 3; ctx.imageSmoothingQuality = 'low';
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const k = F.key(tx, ty), lv = live && live.get(k), t = lv ? null : l.tiles.get(k);
      if (!lv && !t) continue;
      const cv = lv ? lv.merged : t.cv ? F.mip(t, lvl) : null;
      if (!cv) { env.missing?.(t); continue; }
      const px = Math.round(tx * T * s + m.ox), py = Math.round(ty * T * s + m.oy), qx = Math.round((tx + 1) * T * s + m.ox), qy = Math.round((ty + 1) * T * s + m.oy);
      ctx.drawImage(cv, px, py, qx - px, qy - py);
    }
  }
  const plain = l => l.opacity === 1 && l.blend === 'source-over';
  function drawOne(ctx, l, m, clip, env) {   // without its own opacity and blend
    if (l.type === 'paint') { drawTiles(ctx, l, m, clip, env); if (env.float && env.float.layer === l.id) { ctx.save(); ctx.setTransform(m.s, 0, 0, m.s, m.ox, m.oy); F.drawFloat(ctx, env.float); ctx.restore(); } return; }
    if (l.type === 'group') return drawLayers(ctx, l.children, m, clip, env);
    ctx.save();
    ctx.setTransform(m.s, 0, 0, m.s, m.ox, m.oy);
    if (l.type === 'panel') {
      const path = F.polyPath(l.pts);
      ctx.save(); ctx.clip(path);
      if (l.bg) { ctx.fillStyle = l.bg; ctx.fill(path); }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      drawLayers(ctx, l.children, m, clip, env);
      ctx.restore();
      if (l.border > 0) { ctx.lineWidth = l.border; ctx.strokeStyle = l.color || '#111111'; ctx.lineJoin = 'miter'; ctx.stroke(path); }
    } else F.drawObject?.(ctx, l, env, m);
    ctx.restore();
  }
  // a layer whose own opacity or blend needs it drawn apart first
  function apart(ctx, l, m, clip, env, fn) {
    const c = tmp(clip.w, clip.h), x = F.cx(c), m2 = { s: m.s, ox: m.ox - clip.x, oy: m.oy - clip.y }, c2 = { x: 0, y: 0, w: clip.w, h: clip.h };
    x.save(); x.beginPath(); x.rect(0, 0, clip.w, clip.h); x.clip(); fn(x, m2, c2, c); x.restore();
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = l.opacity; ctx.globalCompositeOperation = l.blend; ctx.drawImage(c, 0, 0, clip.w, clip.h, clip.x, clip.y, clip.w, clip.h); ctx.restore();
    give(c);
  }
  // outside what's being drawn: not worth drawing
  const off = (l, m, c) => {
    let x, y, r, q; if (l.type === 'panel') { const b = F.polyBox(l.pts); x = b.x + b.w / 2; y = b.y + b.h / 2; r = b.w / 2 + l.border; q = b.h / 2 + l.border; if (l.border) { r += l.border * 8; q += l.border * 8; } }
    else if (l.type === 'bubble' || l.type === 'text' || l.type === 'image') { const b = F.objBox(l); if (!b) return false; x = l.x; y = l.y; r = Math.hypot(b.w, b.h) * .75 + 80; for (const t of l.tails || []) r = Math.max(r, Math.hypot(t.x, t.y) + 80); q = r; } else return false;
    const X = x * m.s + m.ox, Y = y * m.s + m.oy; return X + r * m.s < c.x || X - r * m.s > c.x + c.w || Y + q * m.s < c.y || Y - q * m.s > c.y + c.h;
  };
  function drawLayers(ctx, list, m, clip, env) {
    if (clip.w < 1 || clip.h < 1) return;
    const show = l => l.visible && !(env.final && (l.draft || l.type === 'pose')) && !(env.skip && env.skip(l));
    for (let i = 0; i < list.length; i++) {
      const l = list[i]; let j = i; while (j + 1 < list.length && list[j + 1].clip) j++;
      const clipped = list.slice(i + 1, j + 1).filter(show); i = j;
      if (!show(l) || !(l.type === 'bubble' && (l.join || list[i + 1]?.join)) && off(l, m, clip)) continue;
      if (l.type === 'bubble' && !clipped.length && plain(l) && list[i + 1]?.type === 'bubble' && list[i + 1].join) {   // joined bubbles look like one
        const run = [l]; while (list[i + 1]?.type === 'bubble' && list[i + 1].join) { i++; if (show(list[i])) run.push(list[i]); }
        ctx.save(); ctx.setTransform(m.s, 0, 0, m.s, m.ox, m.oy); F.drawBubbles(ctx, run, env); ctx.restore(); continue;
      }
      if (clipped.length) {
        apart(ctx, l, m, clip, env, (x, m2, c2) => {
          drawOne(x, l, m2, c2, env);
          for (const k of clipped) {
            const c = tmp(c2.w, c2.h), y = F.cx(c); y.save(); y.beginPath(); y.rect(0, 0, c2.w, c2.h); y.clip(); drawOne(y, k, m2, c2, env); y.restore();
            x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = k.opacity;
            if (k.blend === 'source-over') x.globalCompositeOperation = 'source-atop';
            else { y.save(); y.globalCompositeOperation = 'destination-in'; y.drawImage(x.canvas, 0, 0, c2.w, c2.h, 0, 0, c2.w, c2.h); y.restore(); x.globalCompositeOperation = k.blend; }
            x.drawImage(c, 0, 0, c2.w, c2.h, 0, 0, c2.w, c2.h); x.restore(); give(c);
          }
        });
      } else if (plain(l)) drawOne(ctx, l, m, clip, env);
      else if (l.type === 'paint') { ctx.save(); ctx.globalAlpha *= l.opacity; ctx.globalCompositeOperation = l.blend; drawOne(ctx, l, m, clip, env); ctx.restore(); }   // tiles don't overlap, so straight onto the page is right
      else apart(ctx, l, m, clip, env, (x, m2, c2) => drawOne(x, l, m2, c2, env));
    }
  }
  F.drawLayers = drawLayers;
  F.polyPath = pts => { const p = new Path2D(); pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); return p; };
  F.drawPage = (ctx, page, m, clip, env = {}) => {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    const x0 = Math.round(m.ox), y0 = Math.round(m.oy), x1 = Math.round(page.w * m.s + m.ox), y1 = Math.round(page.h * m.s + m.oy);
    ctx.beginPath(); ctx.rect(clip.x, clip.y, clip.w, clip.h); ctx.clip(); ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
    const c = { x: Math.max(clip.x, x0), y: Math.max(clip.y, y0) }; c.w = Math.min(clip.x + clip.w, x1) - c.x; c.h = Math.min(clip.y + clip.h, y1) - c.y;
    if (c.w > 0 && c.h > 0) { if (page.bg && !env.noBg) { ctx.fillStyle = page.bg; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); } drawLayers(ctx, page.layers, m, c, env); }
    ctx.restore();
  };
  // a finished picture of a page, or of a part of it. Rough layers and poses are left out.
  F.flatten = (page, { s = 1, x = 0, y = 0, w = page.w, h = page.h, final = true, ...env } = {}) => {
    const c = F.canvas(Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)));
    F.drawPage(F.cx(c), page, { s, ox: -x * s, oy: -y * s }, { x: 0, y: 0, w: c.width, h: c.height }, { final, ...env });
    return c;
  };

  // ---------- tile helpers ----------
  F.bounds = l => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const k of l.tiles.keys()) { const [x, y] = k.split(',').map(Number); a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x + 1); d = Math.max(d, y + 1); } return c < a ? null : { x: a * T, y: b * T, w: (c - a) * T, h: (d - b) * T }; };
  // change part of a painted layer: fn draws in page coordinates on fresh copies of every tile in the box
  F.paintInto = (l, box, fn, { grow = true } = {}) => {
    const x0 = Math.floor(box.x / T), y0 = Math.floor(box.y / T), x1 = Math.floor((box.x + box.w - 1e-6) / T), y1 = Math.floor((box.y + box.h - 1e-6) / T);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const k = F.key(tx, ty), old = l.tiles.get(k);
      if (!old && !grow) continue;
      const cv = F.newTileCanvas(old?.cv), x = F.cx(cv); x.save(); x.translate(-tx * T, -ty * T); fn(x, tx, ty); x.restore();
      l.tiles.set(k, new F.Tile(cv));
    }
  };
  F.empty = cv => { const d = new Uint32Array(F.cx(cv).getImageData(0, 0, cv.width, cv.height).data.buffer); for (let i = 0; i < d.length; i++) if (d[i] >>> 24) return false; return true; };
  // drop tiles with nothing on them
  F.tidy = l => { for (const [k, t] of l.tiles) if (t.cv && F.empty(t.cv)) l.tiles.delete(k); };
  // the exact box of what's painted
  F.inkBox = l => {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (const [k, t] of l.tiles) {
      if (!t.cv) continue; const [tx, ty] = k.split(',').map(Number), px = new Uint32Array(F.cx(t.cv).getImageData(0, 0, T, T).data.buffer);
      for (let y = 0; y < T; y++) for (let x = 0, o = y * T; x < T; x++) if (px[o + x] >>> 24) { const X = tx * T + x, Y = ty * T + y; if (X < a) a = X; if (X > c) c = X; if (Y < b) b = Y; if (Y > d) d = Y; }
    }
    return c < a ? null : { x: a, y: b, w: c - a + 1, h: d - b + 1 };
  };
  // a layer's picture as one canvas (for moving, copying...)
  F.lift = (l, box) => { const c = F.canvas(box.w, box.h); drawTiles(F.cx(c), l, { s: 1, ox: -box.x, oy: -box.y }, { x: 0, y: 0, w: c.width, h: c.height }, {}); return c; };
  F.bytes = l => { let n = 0; F.walk([l], x => { if (x.tiles) n += x.tiles.size; }); return n * T * T * 4; };

  // ---------- undo: every step remembers the pages as they were; unchanged pages and tiles are shared ----------
  F.History = class {
    constructor(ed, limit = 120, mem = 700e6) { this.ed = ed; this.limit = limit; this.mem = mem; this.list = []; this.at = -1; this.snaps = new WeakMap(); }
    snap(p) { const s = this.snaps.get(p); if (s && s.rev === p.rev) return s.copy; const copy = F.clonePage(p); this.snaps.set(p, { rev: p.rev, copy }); return copy; }
    state(label) { const d = this.ed.doc; return { label, pages: d.pages.map(p => this.snap(p)), cur: d.cur, title: d.title, rtl: d.rtl }; }
    reset() { this.list = [this.state('Opened')]; this.at = 0; this.merge = null; }
    push(label, merge = null) {
      const now = performance.now();
      if (merge && this.merge === merge && now - this.mergeAt < 1200 && this.at === this.list.length - 1 && this.at > 0) { this.list[this.at] = this.state(label); this.mergeAt = now; return; }
      this.list.length = this.at + 1; this.list.push(this.state(label)); this.at++; this.merge = merge; this.mergeAt = now;
      while (this.list.length > this.limit || (this.list.length > 8 && this.weight() > this.mem)) { this.list.shift(); this.at--; }
    }
    // memory held only by old steps
    weight() {
      if (this.list.length % 6 && this.w0) return this.w0;
      const seen = new Set(); let n = 0;
      for (const p of this.ed.doc.pages) F.walk(p.layers, l => { if (l.tiles) for (const t of l.tiles.values()) seen.add(t); });
      for (const s of this.list) for (const p of s.pages) F.walk(p.layers, l => { if (l.tiles) for (const t of l.tiles.values()) if (!seen.has(t)) { seen.add(t); if (t.cv) n += T * T * 4; } });
      return this.w0 = n;
    }
    can(d) { return d < 0 ? this.at > 0 : this.at < this.list.length - 1; }
    go(d) {
      if (!this.can(d)) return null;
      const from = this.list[this.at]; this.at += d; this.merge = null; const s = this.list[this.at], doc = this.ed.doc;
      const before = new Map(doc.pages.map(p => [p.id, p]));
      doc.pages = s.pages.map(c => { const p = before.get(c.id); if (p && this.snap(p) === c) return p; const n = F.clonePage(c); n.rev = (p?.rev || c.rev) + 1; this.snaps.set(n, { rev: n.rev, copy: c }); return n; });
      doc.title = s.title; doc.rtl = s.rtl; doc.cur = F.clamp(d < 0 ? Math.min(from.cur, doc.pages.length - 1) : s.cur, 0, doc.pages.length - 1);
      // show the page that changed
      const i = doc.pages.findIndex(p => before.get(p.id) !== p); if (i >= 0) doc.cur = i;
      return d < 0 ? from.label : s.label;
    }
  };

  // ---------- the view: where you're looking ----------
  F.View = class {
    constructor(cv) { this.cv = cv; this.x = cv.getContext('2d', { alpha: false }); this.s = 1; this.cx = 0; this.cy = 0; this.rot = 0; this.flip = false; this.dpr = 1; this.W = this.H = 1; this.scene = null; }
    size(w, h) { this.dpr = Math.min(2, window.devicePixelRatio || 1); this.W = Math.max(1, Math.round(w * this.dpr)); this.H = Math.max(1, Math.round(h * this.dpr)); if (this.cv.width !== this.W || this.cv.height !== this.H) { this.cv.width = this.W; this.cv.height = this.H; } this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px'; }
    get k() { return this.s * this.dpr; }
    // page -> css px in the view, and back
    out(x, y) { let a = (x - this.cx) * this.s, b = (y - this.cy) * this.s; if (this.flip) a = -a; const c = Math.cos(this.rot), n = Math.sin(this.rot); return [a * c - b * n + this.W / this.dpr / 2, a * n + b * c + this.H / this.dpr / 2]; }
    in(X, Y) { let a = X - this.W / this.dpr / 2, b = Y - this.H / this.dpr / 2; const c = Math.cos(-this.rot), n = Math.sin(-this.rot); let x = a * c - b * n, y = a * n + b * c; if (this.flip) x = -x; return [x / this.s + this.cx, y / this.s + this.cy]; }
    zoomAt(X, Y, s) { const [px, py] = this.in(X, Y); this.s = F.clamp(s, .02, 40); const [qx, qy] = this.in(X, Y); this.cx += px - qx; this.cy += py - qy; }
    pan(dx, dy) { const c = Math.cos(-this.rot), n = Math.sin(-this.rot); let x = dx * c - dy * n, y = dx * n + dy * c; if (this.flip) x = -x; this.cx -= x / this.s; this.cy -= y / this.s; }
    fit(page, how = 'page') { const w = this.W / this.dpr, h = this.H / this.dpr, pad = 32; this.rot = 0; this.s = F.clamp(how === 'width' || page.h > page.w * 3 ? Math.min(1, (w - pad * 2) / page.w) : Math.min((w - pad * 2) / page.w, (h - pad * 2) / page.h), .02, 8); this.cx = page.w / 2; this.cy = page.h * this.s > h ? (h / 2 - pad) / this.s : page.h / 2; }
    keep(page) { this.cx = F.clamp(this.cx, -page.w * .5, page.w * 1.5); const m = this.H / this.dpr / this.s * .6; this.cy = F.clamp(this.cy, -m, page.h + m); }
    get turned() { return this.rot !== 0 || this.flip; }
    sceneMap() { const D = this.turned ? Math.ceil(Math.hypot(this.W, this.H)) : 0, w = D || this.W, h = D || this.H; const ox = w / 2 - this.cx * this.k, oy = h / 2 - this.cy * this.k; return { w, h, m: D ? { s: this.k, ox, oy } : { s: this.k, ox: Math.round(ox), oy: Math.round(oy) } }; }
    scroll(page, env, bg) {
      const l = this.was, { w, h, m } = this.sceneMap(); if (this.turned || !l || l.s !== m.s || l.w !== w || l.h !== h || l.page !== page) return this.draw(page, env, null, bg);
      const dx = m.ox - l.ox, dy = m.oy - l.oy; if (!dx && !dy) return; if (Math.abs(dx) > w * .7 || Math.abs(dy) > h * .7) return this.draw(page, env, null, bg);
      const x = this.x; x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'copy'; x.drawImage(this.cv, dx, dy); x.globalCompositeOperation = 'source-over';
      if (dy) this.draw(page, env, null, bg, dy > 0 ? { x: 0, y: 0, w, h: dy } : { x: 0, y: h + dy, w, h: -dy }); if (dx) this.draw(page, env, null, bg, dx > 0 ? { x: 0, y: 0, w: dx, h } : { x: w + dx, y: 0, w: -dx, h });
    }
    // draw all of it, or only the changed box (page coordinates)
    draw(page, env, box, bg = '#15162b', part) {
      const { w, h, m } = this.sceneMap(); let c = part || { x: 0, y: 0, w, h }; this.was = { s: m.s, ox: m.ox, oy: m.oy, w, h, page };
      if (box) { const x0 = Math.floor(box.x * m.s + m.ox) - 2, y0 = Math.floor(box.y * m.s + m.oy) - 2, x1 = Math.ceil((box.x + box.w) * m.s + m.ox) + 2, y1 = Math.ceil((box.y + box.h) * m.s + m.oy) + 2; c = { x: Math.max(0, x0), y: Math.max(0, y0) }; c.w = Math.min(w, x1) - c.x; c.h = Math.min(h, y1) - c.y; if (c.w <= 0 || c.h <= 0) return; }
      let x = this.x;
      if (this.turned) { if (!this.scene || this.scene.width !== w || this.scene.height !== h) { this.scene = F.canvas(w, h); this.scene._cx = this.scene.getContext('2d', { alpha: false }); } x = this.scene._cx; } else this.scene = null;
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.fillStyle = bg; x.fillRect(c.x, c.y, c.w, c.h);
      if (!page.bg) this.checks(x, page, m, c);
      F.drawPage(x, page, m, c, env);
      if (this.turned) { const o = this.x; o.setTransform(1, 0, 0, 1, 0, 0); o.fillStyle = bg; o.fillRect(0, 0, this.W, this.H); o.translate(this.W / 2, this.H / 2); o.rotate(this.rot); if (this.flip) o.scale(-1, 1); o.imageSmoothingEnabled = true; o.drawImage(this.scene, -w / 2, -h / 2); o.setTransform(1, 0, 0, 1, 0, 0); }
    }
    checks(x, page, m, c) {
      if (!this.chk) { const t = F.canvas(32, 32), g = t.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#d6d7e4'; g.fillRect(0, 0, 16, 16); g.fillRect(16, 16, 16, 16); this.chk = x.createPattern(t, 'repeat'); }
      x.save(); x.beginPath(); x.rect(c.x, c.y, c.w, c.h); x.clip(); this.chk.setTransform(new DOMMatrix([1, 0, 0, 1, m.ox, m.oy])); x.fillStyle = this.chk; x.fillRect(Math.round(m.ox), Math.round(m.oy), Math.round(page.w * m.s), Math.round(page.h * m.s)); x.restore();
    }
  };
})();
