// Koru Forge: the editor behind the screen. Holds the project, the tools and what the pointer is doing. The buttons are in ui.js.
'use strict';
(function () {
  const F = window.FORGE, T = F.T;
  const PREF = 'koru-forge-prefs';
  F.prefs = (() => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } })();
  F.savePrefs = () => { try { localStorage.setItem(PREF, JSON.stringify(F.prefs)); } catch {} };

  F.Editor = class {
    constructor(doc, host, cv, over) {
      this.doc = doc; this.subs = new Map(); this.offs = []; this.panes = []; this.main = { host, cv, over, ox: over.getContext('2d'), view: new F.View(cv) }; this.use(this.main);
      this.hist = new F.History(this); this.tool = 'brush'; this.color = F.prefs.color || '#111111'; this.color2 = F.prefs.color2 || '#ffffff'; this.recent = F.prefs.recent || ['#111111', '#ffffff', '#e0446d', '#2b6cff', '#ffd23e', '#39b36b'];
      this.bset = F.prefs.bset || {}; this.brushId = F.prefs.brush || 'gpen'; this.eraserId = F.prefs.eraser || 'eraser'; if (!F.brush(this.brushId)) this.brushId = 'gpen'; if (!F.brush(this.eraserId)) this.eraserId = 'eraser';
      this.opt = { fillTol: 40, fillGap: 8, fillGrow: 2, fillRef: 'all', wandTol: 40, gutter: Math.round(doc.w * .018), border: 6, bubble: 'oval', shape: 'rect', shapeFill: false, fx: 'focus', pose: 0, withArt: true, smooth: null, ...(F.prefs.opt || {}) };
      this.sel = null; this.live = null; this.float = null; this.symmetry = null; this.sym = null; this.ruler = null; this.editing = null; this.ptr = new Map(); this.pen = false; this.hover = null; this.closed = false;
      this.env = { missing: t => { if (!t.loading) F.store.load(t).then(() => this.redraw()); }, missingImage: id => F.store.image(id).then(() => this.redraw()), boxOf: l => { const f = F.find(this.page, l.id); return F.fxBox(l, this.page, f?.parent); } };
      this.hist.reset(); this.ro = new ResizeObserver(() => this.resize()); this.hold(this.main); this.resize(); this.view.fit(this.page);
    }
    // the page can be shown in more than one place. view, over, host and ox belong to the one the pointer is in
    use(p) { if (this.pane === p) return; this.pane = p; this.host = p.host; this.cv = p.cv; this.over = p.over; this.ox = p.ox; this.view = p.view; this.hover = null; }
    hold(p) { this.panes.push(p); this.ro.observe(p.host); this.input(p); }
    addPane(host, cv, over) { const p = { host, cv, over, ox: over.getContext('2d'), view: new F.View(cv) }; this.hold(p); this.resize(); p.view.fit(this.page); return p; }
    dropPane(p) { if (this.editing) this.emit('endtext'); if (this.pane === p) { if (this.stroke) { this.stroke.cancel(); this.stroke = null; } this.gesture = null; this.use(this.main); } this.ro.unobserve(p.host); this.panes = this.panes.filter(x => x !== p); for (const off of p.offs) off(); this.redraw(); }
    get page() { return this.doc.pages[this.doc.cur]; }
    get active() { return F.find(this.page, this.page.active)?.l || null; }
    brush(id = this.tool === 'eraser' ? this.eraserId : this.brushId) { return { ...F.brush(id), ...(this.bset[id] || {}) }; }
    setBrush(patch, id = this.tool === 'eraser' ? this.eraserId : this.brushId) { this.bset[id] = { ...(this.bset[id] || {}), ...patch }; F.prefs.bset = this.bset; F.savePrefs(); this.emit('brush'); this.paintOver(); }
    setOpt(patch) { Object.assign(this.opt, patch); F.prefs.opt = this.opt; F.savePrefs(); this.emit('opt'); }
    on(ev, fn) { if (!this.subs.has(ev)) this.subs.set(ev, new Set()); this.subs.get(ev).add(fn); return () => this.subs.get(ev).delete(fn); }
    emit(ev, x) { for (const fn of this.subs.get(ev) || []) fn(x); for (const fn of this.subs.get('*') || []) fn(ev, x); }
    say(t, kind) { this.emit('say', { t, kind }); }
    close() { this.closed = true; this.ro.disconnect(); for (const off of this.offs) off(); for (const p of this.panes) for (const off of p.offs) off(); cancelAnimationFrame(this.raf); cancelAnimationFrame(this.raf2); clearInterval(this.ants); }

    // ---------- screen ----------
    resize() { for (const p of this.panes) { const r = { width: p.host.clientWidth, height: p.host.clientHeight }; if (r.width < 2) continue; p.view.size(r.width, r.height); const o = p.over, d = p.view.dpr; o.width = p.view.W; o.height = p.view.H; o.style.width = r.width + 'px'; o.style.height = r.height + 'px'; p.ox.setTransform(d, 0, 0, d, 0, 0); } this.redraw(); }
    dirty(x, y, w, h) { if (this.full) return; const b = this.box; if (!b) this.box = { x, y, w, h }; else { const X = Math.min(b.x, x), Y = Math.min(b.y, y); this.box = { x: X, y: Y, w: Math.max(b.x + b.w, x + w) - X, h: Math.max(b.y + b.h, y + h) - Y }; } this.ask(); }
    redraw() { this.full = true; this.ask(); }
    pan() { (this.panned ||= new Set()).add(this.view); this.ask(); clearTimeout(this.still); this.still = setTimeout(() => { if (!this.gesture && !this.closed) this.redraw(); }, 180); }   // only the place changed; drawn fresh once it stops
    ask() { if (!this.raf && !this.closed) this.raf = requestAnimationFrame(() => { this.raf = 0; this.frame(); }); }
    frame() {
      const wasFull = this.full, box = wasFull ? null : this.box; this.full = false; this.box = null; if (this.closed) return;
      const t = performance.now(), env = { ...this.env, live: this.live, float: this.float, editing: this.editing, skip: this.solo ? l => this.solo(l) : null }, bg = F.desk(this.root), slid = this.panned; this.panned = null;
      for (const p of this.panes) { const slide = slid?.has(p.view); if (wasFull || box) p.view.draw(this.page, env, slide ? null : box, bg); else if (slide) p.view.scroll(this.page, env, bg); }
      this.ms = performance.now() - t; this.paintOver(true);
    }
    paintOver(now) {
      if (!now) { if (!this.raf2 && !this.closed) this.raf2 = requestAnimationFrame(() => { this.raf2 = 0; this.paintOver(true); }); return; }
      const { pane, gesture, hover } = this;
      try { for (const p of this.panes) { const mine = p === pane, x = p.ox; x.clearRect(0, 0, p.view.W, p.view.H); this.use(p); this.gesture = mine ? gesture : null; this.hover = mine ? hover : null; F.overlay(this, x); if (p !== this.main) this.where(p, x); } } catch (e) { console.error(e); }
      this.use(pane); this.gesture = gesture; this.hover = hover;
    }
    // in the other views: what the main one is showing
    where(p, x) { const v = this.main.view, W = v.W / v.dpr, H = v.H / v.dpr, q = [[0, 0], [W, 0], [W, H], [0, H]].map(a => p.view.out(...v.in(...a))); x.save(); x.beginPath(); q.forEach((a, i) => i ? x.lineTo(...a) : x.moveTo(...a)); x.closePath(); x.lineWidth = 2.5; x.strokeStyle = 'rgba(0,0,0,.45)'; x.stroke(); x.lineWidth = 1; x.strokeStyle = '#ff9a3d'; x.stroke(); x.restore(); }

    // ---------- changes ----------
    // every change ends here: one undo step, and it's saved soon
    commit(label, merge) { if (this.picked && !F.find(this.page, this.picked)) this.picked = null; this.page.rev++; this.hist.push(label, merge); this.redraw(); this.emit('layers'); this.emit('change', label); }
    docCommit(label) { if (this.picked && !F.find(this.page, this.picked)) this.picked = null; this.hist.push(label); this.redraw(); this.emit('pages'); this.emit('layers'); this.emit('change', label); }
    async undo(d = -1) {
      if (this.stroke) { this.stroke.cancel(); this.stroke = null; this.redraw(); return; }
      if (this.float) { this.endFloat(false); return; }
      const cur = this.page.id, label = this.hist.go(d); if (!label) { this.say(d < 0 ? 'Nothing to undo' : 'Nothing to redo'); return; }
      this.sel = null; this.picked = null; if (this.page.id !== cur) this.emit('pages'); await F.store.loadPage(this.page); this.redraw(); this.emit('pages'); this.emit('layers'); this.emit('sel'); this.emit('change', (d < 0 ? 'Undo: ' : 'Redo: ') + label); this.emit('undone', { d, label });
    }
    async go(i) { i = F.clamp(i, 0, this.doc.pages.length - 1); if (this.float) this.endFloat(true); this.sel = null; this.picked = null; this.doc.cur = i; this.emit('pages'); this.emit('layers'); this.redraw(); await F.store.loadPage(this.page); if (this.closed) return; F.store.trim(this.doc); this.redraw(); }
    setActive(id) { if (this.float) this.endFloat(true); this.page.active = id; this.picked = null; this.emit('layers'); this.paintOver(); }
    locked(l) { if (!l) return true; let x = F.find(this.page, l.id); while (x) { if (x.l.lock) return true; x = x.parent ? F.find(this.page, x.parent.id) : null; } return false; }
    shown(l) { let x = F.find(this.page, l.id); while (x) { if (!x.l.visible) return false; x = x.parent ? F.find(this.page, x.parent.id) : null; } return true; }
    // put a layer above the active one (inside it, when it's a panel or folder)
    addLayer(l, { label = 'New layer', quiet, into } = {}) {
      if (F.count(this.page) >= F.MAX.layers) { this.say(`A page can have ${F.MAX.layers} layers.`, 'error'); return null; }
      const f = F.find(this.page, this.page.active), box = into !== undefined ? into : f?.l.children ? f.l : f?.parent;
      if (into !== undefined) (into ? into.children : this.page.layers).push(l); else if (f?.l.children) f.l.children.push(l); else if (f) f.list.splice(f.i + 1, 0, l); else this.page.layers.push(l);
      this.page.active = l.id; if (!quiet) this.commit(label); return l;
    }
    // the painted layer a brush should use; makes one when the active layer can't be painted on
    paintLayer() {
      let l = this.active; if (l && l.type === 'paint') { if (this.locked(l)) { this.say('This layer is locked.', 'error'); return null; } if (!this.shown(l)) { this.say('This layer is hidden.', 'error'); return null; } return l; }
      if (l?.children && !this.locked(l)) { const c = [...l.children].reverse().find(x => x.type === 'paint' && !x.lock && x.visible); if (c) { this.page.active = c.id; this.emit('layers'); return c; } }
      if (l && this.locked(l)) { this.say('This layer is locked.', 'error'); return null; }
      return this.addLayer(F.layer('paint', { name: 'Layer ' + (F.count(this.page) + 1) }), { quiet: true });
    }
    removeLayer(id = this.page.active) { const f = F.find(this.page, id); if (!f) return; if (this.locked(f.l)) { this.say('This layer is locked.', 'error'); return; } if (this.float) this.endFloat(false); f.list.splice(f.i, 1); if (!this.page.layers.length) this.page.layers.push(F.layer('paint', { name: 'Layer 1' })); this.page.active = f.list[Math.max(0, f.i - 1)]?.id || f.parent?.id || this.page.layers.at(-1).id; this.picked = null; this.commit('Delete layer'); }
    copyLayer(id = this.page.active) { const f = F.find(this.page, id); if (!f || F.count(this.page) >= F.MAX.layers) return; const c = F.cloneLayer(f.l, true); c.name = (f.l.name + ' copy').slice(0, 60); f.list.splice(f.i + 1, 0, c); this.page.active = c.id; this.commit('Duplicate layer'); }
    moveLayer(id, toId, where) {   // where: above, below, in
      if (id === toId) return; const a = F.find(this.page, id); if (!a) return; let inside = false; F.walk([a.l], l => { if (l.id === toId) inside = true; }); if (inside || this.locked(a.l)) return;
      a.list.splice(a.i, 1); const b = toId ? F.find(this.page, toId) : null;
      if (!b) this.page.layers.push(a.l); else if (where === 'in' && b.l.children) b.l.children.push(a.l); else b.list.splice(b.i + (where === 'above' ? 1 : 0), 0, a.l);
      this.page.active = id; this.commit('Move layer');
    }
    setLayer(id, patch, label = 'Layer settings', merge) { const f = F.find(this.page, id); if (!f) return; Object.assign(f.l, patch); this.commit(label, merge ? merge + id : null); }
    mergeDown(id = this.page.active) {
      const f = F.find(this.page, id); if (!f || f.i === 0) { this.say('There\'s nothing below to merge with.'); return; } const b = f.list[f.i - 1]; if (this.locked(f.l) || this.locked(b)) { this.say('One of these layers is locked.', 'error'); return; }
      const name = b.type === 'paint' ? b.name : f.l.name, o = this.flatLayers([b, f.l], name); f.list.splice(f.i - 1, 2, o); this.page.active = o.id; this.commit('Merge layers');
    }
    // these layers as one painted layer
    flatLayers(list, name) {
      const o = F.layer('paint', { name }), p = this.page, env = { ...this.env };
      for (let ty = 0; ty * T < p.h; ty++) for (let tx = 0; tx * T < p.w; tx++) { const c = F.newTileCanvas(); F.drawLayers(F.cx(c), list.map((l, i) => i === 0 ? { ...l, clip: false } : l), { s: 1, ox: -tx * T, oy: -ty * T }, { x: 0, y: 0, w: T, h: T }, env); if (!F.empty(c)) o.tiles.set(F.key(tx, ty), new F.Tile(c)); }
      return o;
    }
    rasterize(id = this.page.active) { const f = F.find(this.page, id); if (!f || f.l.type === 'paint') return; const o = this.flatLayers([{ ...f.l, opacity: 1, blend: 'source-over' }], f.l.name); o.opacity = f.l.opacity; o.blend = f.l.blend; f.list[f.i] = o; this.page.active = o.id; this.picked = null; this.commit('Turn into a painted layer'); }
    clearLayer() { const l = this.active; if (!l || l.type !== 'paint' || this.locked(l)) return; if (this.sel) { const b = this.sel.box; F.paintInto(l, b, x => { x.clip(this.sel.path, 'evenodd'); x.clearRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4); }, { grow: false }); F.tidy(l); } else l.tiles = new Map(); this.commit('Clear'); }

    // ---------- moving a layer's contents ----------
    shiftTiles(l, dx, dy) {
      dx = Math.round(dx); dy = Math.round(dy); if (!dx && !dy) return;
      if (dx % T === 0 && dy % T === 0) { l.tiles = new Map([...l.tiles].map(([k, t]) => { const [x, y] = k.split(',').map(Number); return [F.key(x + dx / T, y + dy / T), t]; })); return; }
      const n = new Map();
      for (const [k, t] of l.tiles) { if (!t.cv) continue; const [x, y] = k.split(',').map(Number), X = x * T + dx, Y = y * T + dy; for (let ty = Math.floor(Y / T); ty <= Math.floor((Y + T - 1) / T); ty++) for (let tx = Math.floor(X / T); tx <= Math.floor((X + T - 1) / T); tx++) { const q = F.key(tx, ty); if (!n.has(q)) n.set(q, F.newTileCanvas()); F.cx(n.get(q)).drawImage(t.cv, X - tx * T, Y - ty * T); } }
      l.tiles = new Map([...n].filter(([, c]) => !F.empty(c)).map(([k, c]) => [k, new F.Tile(c)]));
    }
    shiftLayer(l, dx, dy) {
      if (l.type === 'paint') this.shiftTiles(l, dx, dy); else if (l.children) { if (l.pts) l.pts = l.pts.map(([x, y]) => [x + dx, y + dy]); for (const c of l.children) this.shiftLayer(c, dx, dy); }
      else if (l.type === 'fx') { l.p = { ...l.p, x: l.p.x + dx, y: l.p.y + dy }; if (l.box) l.box = { ...l.box, x: l.box.x + dx, y: l.box.y + dy }; } else if ('x' in l) { l.x += dx; l.y += dy; }
    }
    // scroll comics: add or take away empty space at a height; everything below moves
    space(y, d) {
      const p = this.page; y = Math.round(y); d = Math.round(d); if (d > 0) d = Math.min(d, F.MAX.h - p.h); else d = Math.max(d, 200 - p.h, y - p.h); if (!d) return 0;
      const cut = d < 0 ? -d : 0;
      const tiles = l => {
        const n = new Map(), put = (cv, sy, sh, tx, Y) => { for (let ty = Math.floor(Y / T); ty <= Math.floor((Y + sh - 1) / T); ty++) { const k = F.key(tx, ty); if (!n.has(k)) n.set(k, F.newTileCanvas()); F.cx(n.get(k)).drawImage(cv, 0, sy, T, sh, 0, Y - ty * T, T, sh); } }, same = new Map();
        for (const [k, t] of l.tiles) { const [tx, ty] = k.split(',').map(Number), a = ty * T; if (a + T <= y && Math.floor(y / T) !== ty && Math.floor((y + d) / T) !== ty) { same.set(k, t); continue; } if (!t.cv) continue; const top = F.clamp(y - a, 0, T), from = F.clamp(y + cut - a, 0, T); if (top > 0) put(t.cv, 0, top, tx, a); if (from < T) put(t.cv, from, T - from, tx, a + from + d); }
        l.tiles = new Map(same); for (const [k, c] of n) { const s = same.get(k); if (s) F.cx(c).drawImage(s.cv, 0, 0); if (!F.empty(c)) l.tiles.set(k, new F.Tile(c)); }
      };
      const mid = l => l.type === 'fx' ? (l.box ? l.box.y : l.p.y) : l.y;
      const each = list => { for (const l of list) { if (l.type === 'paint') tiles(l); else if (l.type === 'panel') { if (F.polyBox(l.pts).y >= y - 1) this.shiftLayer(l, 0, d); } else if (l.type === 'group') each(l.children); else if (mid(l) >= y) this.shiftLayer(l, 0, d); } };
      each(p.layers); p.h += d; return d;
    }
    setPageSize(w, h) { const p = this.page; w = F.clamp(Math.round(w), 64, F.MAX.w); h = F.clamp(Math.round(h), 64, this.doc.mode === 'scroll' ? F.MAX.h : F.MAX.pageH); if (w === p.w && h === p.h) return; p.w = w; p.h = h; if (this.doc.pages.length === 1) { this.doc.w = w; this.doc.h = h; } this.commit('Page size'); }

    // ---------- pages ----------
    addPage(at = this.doc.cur + 1, p) { if (this.doc.pages.length >= F.MAX.pages) { this.say(`A project can have ${F.MAX.pages} pages.`, 'error'); return; } const q = p || F.page(this.doc.w, this.doc.h); this.doc.pages.splice(at, 0, q); this.doc.cur = at; this.sel = null; this.picked = null; this.docCommit(p ? 'Duplicate page' : 'Add page'); }
    async copyPage(i = this.doc.cur) { await F.store.loadPage(this.doc.pages[i]); this.addPage(i + 1, F.clonePage(this.doc.pages[i], true)); }
    removePage(i = this.doc.cur) { if (this.doc.pages.length < 2) { this.say('A project needs at least one page.'); return; } this.doc.pages.splice(i, 1); this.doc.cur = F.clamp(this.doc.cur > i ? this.doc.cur - 1 : this.doc.cur, 0, this.doc.pages.length - 1); this.sel = null; this.picked = null; this.docCommit('Delete page'); F.store.loadPage(this.page).then(() => this.redraw()); }
    movePage(a, b) { if (a === b || b < 0 || b >= this.doc.pages.length) return; const [p] = this.doc.pages.splice(a, 1); this.doc.pages.splice(b, 0, p); this.doc.cur = b; this.docCommit('Move page'); }

    // ---------- selection ----------
    setSel(loops, how = 'new') {
      const old = how === 'new' ? [] : this.sel?.loops || [];
      let all; if (how === 'sub') { if (!old.length) return; all = this.combine(old, loops, 'destination-out'); } else if (how === 'add' && old.length) all = this.combine(old, loops, 'source-over'); else all = loops;
      all = all.filter(l => l.length > 2); if (!all.length) { this.sel = null; this.emit('sel'); this.paintOver(); return; }
      const path = new Path2D(); for (const l of all) { l.forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y)); path.closePath(); }
      this.sel = { loops: all, path, box: F.polyBox(all.flat()) }; this.emit('sel'); this.paintOver();
    }
    combine(a, b, op) {
      const box = F.polyBox([...a, ...b].flat()), x0 = Math.floor(box.x) - 1, y0 = Math.floor(box.y) - 1, k = Math.min(1, 4000 / Math.max(box.w, box.h, 1)), w = Math.ceil(box.w * k) + 3, h = Math.ceil(box.h * k) + 3, c = F.canvas(w, h), x = F.cx(c), P = L => { const p = new Path2D(); for (const l of L) { l.forEach(([X, Y], i) => i ? p.lineTo((X - x0) * k, (Y - y0) * k) : p.moveTo((X - x0) * k, (Y - y0) * k)); p.closePath(); } return p; };
      x.fill(P(a), 'evenodd'); x.globalCompositeOperation = op; x.fill(P(b), 'evenodd'); const d = x.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 127 ? 1 : 0;
      return F.trace({ mask: m, w, h }).map(l => l.map(([X, Y]) => [X / k + x0, Y / k + y0]));
    }
    selectAll() { const p = this.page; this.setSel([[[0, 0], [p.w, 0], [p.w, p.h], [0, p.h]]]); }
    invertSel() { if (!this.sel) return this.selectAll(); const p = this.page; this.setSel([[[0, 0], [p.w, 0], [p.w, p.h], [0, p.h]], ...this.sel.loops]); }
    region(x, y) { const p = this.page; if (p.h <= F.MAX.pageH) return { x: 0, y: 0, w: p.w, h: p.h }; const h = 5000, y0 = F.clamp(Math.round(y - h / 2), 0, p.h - h); return { x: 0, y: y0, w: p.w, h }; }
    sample(r, what = this.opt.fillRef) { const l = this.active; let layers = this.page.layers; if (what === 'layer' && l?.type === 'paint') layers = [{ ...l, opacity: 1, blend: 'source-over', clip: false, visible: true }]; else if (what === 'ref') { const refs = []; F.walk(this.page.layers, q => { if (q.ref) refs.push({ ...q, visible: true, clip: false }); }); if (refs.length) layers = refs; } const c = F.canvas(r.w, r.h); const x = F.cx(c); if (layers === this.page.layers && this.page.bg) { x.fillStyle = this.page.bg; x.fillRect(0, 0, r.w, r.h); } F.drawLayers(x, layers, { s: 1, ox: -r.x, oy: -r.y }, { x: 0, y: 0, w: r.w, h: r.h }, { ...this.env, final: true }); return x.getImageData(0, 0, r.w, r.h); }
    fillAt(x, y) {
      const l = this.paintLayer(); if (!l) return false; const p = this.page; if (x < 0 || y < 0 || x >= p.w || y >= p.h) return false; if (this.sel && !this.inSel(x, y)) return false;
      const r = this.region(x, y), img = this.sample(r), f = F.flood(img, x - r.x, y - r.y, { tol: this.opt.fillTol, gap: this.opt.fillGap, expand: this.opt.fillGrow }); if (!f) return false;
      const c = F.maskCanvas(f, this.color); F.paintInto(l, r, X => { if (this.sel) X.clip(this.sel.path, 'evenodd'); if (l.alphaLock) X.globalCompositeOperation = 'source-atop'; X.drawImage(c, r.x, r.y); }); F.tidy(l); this.used(this.color); this.commit('Fill'); return true;
    }
    inSel(x, y) { let n = 0; for (const l of this.sel.loops) if (F.inPoly(l, x, y)) n++; return n % 2 === 1; }
    fillLoops(loops, color = this.color, label = 'Fill') { const l = this.paintLayer(); if (!l) return; const b = F.polyBox(loops.flat()), p = new Path2D(); for (const q of loops) { q.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); } const box = this.clipBox(b); if (!box) return; F.paintInto(l, box, x => { if (this.sel && loops !== this.sel.loops) x.clip(this.sel.path, 'evenodd'); if (l.alphaLock) x.globalCompositeOperation = 'source-atop'; x.fillStyle = color; x.fill(p, 'evenodd'); }); F.tidy(l); this.used(color); this.commit(label); }
    clipBox(b) { const p = this.page, x = Math.max(0, Math.floor(b.x - 2)), y = Math.max(0, Math.floor(b.y - 2)), X = Math.min(p.w, Math.ceil(b.x + b.w + 2)), Y = Math.min(p.h, Math.ceil(b.y + b.h + 2)); return X > x && Y > y ? { x, y, w: X - x, h: Y - y } : null; }
    wandAt(x, y, how) { const p = this.page; if (x < 0 || y < 0 || x >= p.w || y >= p.h) { if (how === 'new') this.setSel([]); return; } const r = this.region(x, y), f = F.flood(this.sample(r), x - r.x, y - r.y, { tol: this.opt.wandTol, gap: 0, expand: 0 }); if (f) this.setSel(F.trace(f, r.x, r.y), how); }
    pick(x, y) { const p = this.page; if (x < 0 || y < 0 || x >= p.w || y >= p.h) return; const d = this.sample({ x: Math.floor(x), y: Math.floor(y), w: 1, h: 1 }, 'all').data; if (d[3] < 8) return; this.setColor(F.rgbHex(d[0], d[1], d[2])); }
    setColor(c) { this.color = c; F.prefs.color = c; F.savePrefs(); this.emit('color'); }
    used(c) { if (this.recent[0] === c) return; this.recent = [c, ...this.recent.filter(x => x !== c)].slice(0, 18); F.prefs.recent = this.recent; F.savePrefs(); this.emit('recent'); }

    // ---------- floating (move, resize, turn) ----------
    startFloat(copy) {
      const l = this.active; if (!l || l.type !== 'paint') { this.say('Pick a painted layer to transform.'); return null; } if (this.locked(l) || !this.shown(l)) { this.say('This layer is locked or hidden.', 'error'); return null; }
      const ink = F.inkBox(l); if (!ink) { this.say('This layer is empty.'); return null; } let b = ink; if (this.sel) { const s = this.sel.box, x = Math.max(ink.x, Math.floor(s.x)), y = Math.max(ink.y, Math.floor(s.y)), X = Math.min(ink.x + ink.w, Math.ceil(s.x + s.w)), Y = Math.min(ink.y + ink.h, Math.ceil(s.y + s.h)); if (X <= x || Y <= y) { this.say('Nothing is painted inside the selection.'); return null; } b = { x, y, w: X - x, h: Y - y }; }
      if (b.w * b.h > 60e6) { this.say('That\'s too big to transform at once. Select a part of it.', 'error'); return null; }
      let img = F.lift(l, b); const before = new Map(l.tiles);
      if (this.sel) { const c = F.canvas(b.w, b.h), x = F.cx(c); x.save(); x.translate(-b.x, -b.y); x.clip(this.sel.path, 'evenodd'); x.drawImage(img, b.x, b.y); x.restore(); img = c; }
      if (!copy) { if (this.sel) { F.paintInto(l, b, x => { x.clip(this.sel.path, 'evenodd'); x.clearRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4); }, { grow: false }); F.tidy(l); } else l.tiles = new Map(); }
      this.setFloat(l, img, b, before); return this.float;
    }
    setFloat(l, img, b, before) { this.float = { layer: l.id, img, w: b.w, h: b.h, x: b.x + b.w / 2, y: b.y + b.h / 2, sx: 1, sy: 1, rot: 0, before, moved: false }; this.sel = null; this.emit('sel'); this.emit('float'); this.redraw(); }
    endFloat(keep) {
      const f = this.float; if (!f) return; this.float = null; const q = F.find(this.page, f.layer); if (!q) { this.emit('float'); return; } const l = q.l;
      if (!keep) l.tiles = f.before;
      else if (!f.moved && !f.paste) l.tiles = f.before;
      else { const c = Math.abs(Math.cos(f.rot)), s = Math.abs(Math.sin(f.rot)), W = f.w * Math.abs(f.sx), H = f.h * Math.abs(f.sy), bw = W * c + H * s, bh = W * s + H * c, p = this.page, lim = { x: -p.w, y: -p.h, X: p.w * 2, Y: p.h * 2 }, x0 = Math.max(lim.x, f.x - bw / 2 - 2), y0 = Math.max(lim.y, f.y - bh / 2 - 2), x1 = Math.min(lim.X, f.x + bw / 2 + 2), y1 = Math.min(lim.Y, f.y + bh / 2 + 2); if (x1 > x0 && y1 > y0) F.paintInto(l, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, x => F.drawFloat(x, f)); F.tidy(l); this.commit(f.paste ? 'Paste' : 'Transform'); }
      this.emit('float'); this.redraw();
    }
    flip(axis) { if (this.float) { const f = this.float; axis === 'x' ? f.sx *= -1 : f.sy *= -1; f.moved = true; this.redraw(); return; } const o = this.picked && F.find(this.page, this.picked)?.l; if (o?.type === 'image') { axis === 'x' ? o.fx = !o.fx : o.fy = !o.fy; this.commit('Flip'); return; } if (this.startFloat()) { this.flip(axis); this.endFloat(true); } }
    // ---------- copy and paste ----------
    async copy(cut) {
      const o = this.picked && F.find(this.page, this.picked)?.l; if (o && o.type !== 'paint') { F.clip = { layer: F.cloneLayer(o) }; if (cut) this.removeLayer(o.id); this.say(cut ? 'Cut' : 'Copied'); return; }
      const l = this.active; if (!l || l.type !== 'paint') return; const ink = F.inkBox(l); if (!ink) return; let b = ink; if (this.sel) { const s = this.sel.box, x = Math.max(ink.x, Math.floor(s.x)), y = Math.max(ink.y, Math.floor(s.y)); b = { x, y, w: Math.min(ink.x + ink.w, Math.ceil(s.x + s.w)) - x, h: Math.min(ink.y + ink.h, Math.ceil(s.y + s.h)) - y }; if (b.w < 1 || b.h < 1) return; }
      const c = F.canvas(b.w, b.h), x = F.cx(c); x.save(); x.translate(-b.x, -b.y); if (this.sel) x.clip(this.sel.path, 'evenodd'); x.drawImage(F.lift(l, b), b.x, b.y); x.restore(); F.clip = { img: c, box: b }; if (cut) this.clearLayer(); this.say(cut ? 'Cut' : 'Copied');
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': F.toBlob(c) })]); } catch {}
    }
    paste() {
      const c = F.clip; if (!c) return false; if (this.float) this.endFloat(true);
      if (c.layer) { const l = F.cloneLayer(c.layer, true); this.addLayer(l, { quiet: true }); this.shiftLayer(l, 30, 30); this.picked = l.id; this.tool = 'move'; this.emit('tool'); this.commit('Paste'); return true; }
      const l = this.addLayer(F.layer('paint', { name: 'Pasted' }), { quiet: true }); if (!l) return true; const [cx, cy] = [this.view.cx, this.view.cy], seen = c.box.x < this.page.w && c.box.y < this.page.h; this.setFloat(l, c.img, seen ? c.box : { x: cx - c.box.w / 2, y: cy - c.box.h / 2, w: c.box.w, h: c.box.h }, new Map()); this.float.paste = true; this.tool = 'move'; this.emit('tool'); return true;
    }
    async place(file, x, y) {   // a picture file onto the page
      const a = await F.store.addAsset(file), p = this.page; let k = Math.min(1, p.w * .8 / a.w, Math.min(p.h, p.w * 2) * .8 / a.h); const f = F.find(this.page, this.page.active), panel = f?.l.type === 'panel' ? f.l : f?.parent?.type === 'panel' ? f.parent : null; let at = [x ?? F.clamp(this.view.cx, 0, p.w), y ?? F.clamp(this.view.cy, 0, p.h)];
      if (panel && x == null) { const b = F.polyBox(panel.pts); k = Math.max(b.w / a.w, b.h / a.h); at = [b.x + b.w / 2, b.y + b.h / 2]; }
      const l = F.layer('image', { name: String(file.name || 'Picture').replace(/\.\w+$/, '').slice(0, 40), asset: a.id, x: at[0], y: at[1], w: a.w * k, h: a.h * k, rot: 0 }); if (!this.addLayer(l, { quiet: true })) return null; this.picked = l.id; this.setTool('move'); this.commit('Place picture'); return l;
    }
    // ---------- panels ----------
    panelAt(x, y) { let r = null; F.walk(this.page.layers, l => { if (l.type === 'panel' && l.visible && F.inPoly(l.pts, x, y)) r = l; }); return r; }
    cutPanels(a, b) {
      const g = this.opt.gutter; let n = 0; const todo = []; F.walk(this.page.layers, (l, list) => { if (l.type === 'panel' && l.visible && !this.locked(l)) todo.push([l, list]); });
      const hit = todo.filter(([l]) => F.inPoly(l.pts, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2) || this.crosses(l.pts, a, b));
      for (const [l, list] of hit) { const r = F.cutPoly(l.pts, a, b, g); if (!r) continue; const [A, B] = F.polyArea(r[0]) >= F.polyArea(r[1]) ? r : [r[1], r[0]]; l.pts = A; const q = F.layer('panel', { pts: B, border: l.border, color: l.color, bg: l.bg, name: 'Panel', children: l.children.filter(c => c.type !== 'paint' && 'x' in c && F.inPoly(B, c.x, c.y)) }); l.children = l.children.filter(c => !q.children.includes(c)); list.splice(list.indexOf(l) + 1, 0, q); n++; }
      if (n) this.commit('Cut panel'); return n;
    }
    crosses(pts, a, b) { const c = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); let n = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; if (c(a, b, p) * c(a, b, q) < 0 && c(p, q, a) * c(p, q, b) < 0) n++; } return n >= 2; }
    applyLayout(panels, label = 'Panel layout', clear) { const p = this.page; if (clear) p.layers = p.layers.filter(l => l.type !== 'panel' || l.children.length); const drawn = p.layers.some(l => l.type === 'paint' && l.tiles.size || l.type === 'image'); panels.forEach((q, i) => { q.name = 'Panel ' + (i + 1); if (drawn) q.bg = null; p.layers.push(q); }); p.active = panels.at(-1)?.id || p.active; this.commit(label); }
    snapPts() { const out = { x: [0, this.page.w, this.page.w * .05, this.page.w * .95, this.page.w / 2], y: [0, this.page.h] }; if (this.doc.mode !== 'scroll') out.y.push(this.page.h / 2, this.page.w * .05, this.page.h - this.page.w * .05); F.walk(this.page.layers, l => { if (l.type === 'panel' && l.id !== this.picked) for (const [x, y] of l.pts) { out.x.push(x, x - this.opt.gutter, x + this.opt.gutter); out.y.push(y, y - this.opt.gutter, y + this.opt.gutter); } }); return out; }
    snapTo(x, y) { const s = this.snapPts(), d = 9 / this.view.s; let bx = x, by = y, dx = d, dy = d; for (const v of s.x) if (Math.abs(v - x) < dx) { dx = Math.abs(v - x); bx = v; } for (const v of s.y) if (Math.abs(v - y) < dy) { dy = Math.abs(v - y); by = v; } return [bx, by]; }
    // ---------- rulers and symmetry ----------
    setSym(type, n = 6) {
      const p = this.page, cx = this.symAt?.[0] ?? p.w / 2, cy = this.symAt?.[1] ?? Math.min(p.h / 2, this.view.cy); this.sym = type ? { type, n, cx, cy } : null;
      const id = m => m, fx = m => ({ ...m, x: 2 * cx - m.x, rot: Math.PI - m.rot }), fy = m => ({ ...m, y: 2 * cy - m.y, rot: -m.rot });
      this.symmetry = !type ? null : type === 'v' ? [id, fx] : type === 'h' ? [id, fy] : type === 'quad' ? [id, fx, fy, m => fx(fy(m))] : Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); return m => { const x = m.x - cx, y = m.y - cy; return { ...m, x: cx + x * c - y * s, y: cy + x * s + y * c, rot: m.rot + a }; }; });
      this.emit('opt'); this.paintOver();
    }
    setRuler(type) { const p = this.page, y = this.doc.mode === 'scroll' ? this.view.cy : p.h / 2, pts = { line: [[p.w * .2, y], [p.w * .8, y]], parallel: [[p.w * .3, y + 100], [p.w * .7, y - 100]], radial: [[p.w / 2, y]], circle: [[p.w / 2, y]], persp1: [[p.w / 2, y]], persp2: [[0, y], [p.w, y]], persp3: [[0, y], [p.w, y], [p.w / 2, y + p.w * 1.2]] }[type]; this.ruler = type && pts ? { type, pts } : null; this.emit('opt'); this.paintOver(); }
    snapper() {
      const r = this.ruler; if (!r) return null; let o = null, dir = null, rad = 0;
      return (x, y) => {
        if (!o) { o = [x, y]; if (r.type === 'circle') rad = F.dist(x, y, ...r.pts[0]); if (r.type === 'line' || r.type === 'parallel') { const [a, b] = r.pts, L = F.dist(...a, ...b) || 1; dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; if (r.type === 'line') { const t = (x - a[0]) * dir[0] + (y - a[1]) * dir[1]; o = [a[0] + dir[0] * t, a[1] + dir[1] * t]; } } return r.type === 'circle' ? [x, y] : o; }
        if (r.type === 'circle') { const [cx, cy] = r.pts[0], d = F.dist(x, y, cx, cy) || 1; return [cx + (x - cx) / d * rad, cy + (y - cy) / d * rad]; }
        if (!dir) { if (F.dist(x, y, ...o) < 7 / this.view.s) return o; const q = [x - o[0], y - o[1]], Lq = Math.hypot(...q); const c = r.pts.map(p => [p[0] - o[0], p[1] - o[1]]); if (r.type === 'persp1') c.push([1, 0], [0, 1]); if (r.type === 'persp2') c.push([0, 1]); let best = -1; for (const v of c) { const L = Math.hypot(...v); if (L < 1) continue; const k = Math.abs(v[0] * q[0] + v[1] * q[1]) / L / Lq; if (k > best) { best = k; dir = [v[0] / L, v[1] / L]; } } if (!dir) return [x, y]; }
        const t = (x - o[0]) * dir[0] + (y - o[1]) * dir[1]; return [o[0] + dir[0] * t, o[1] + dir[1] * t];
      };
    }
    setTool(t) { if (this.float && t !== 'move') this.endFloat(true); if (this.editing) this.emit('endtext'); this.tool = t; if (t !== 'move' && t !== 'pose' && t !== 'bubble' && t !== 'text') this.picked = null; this.gesture = null; this.emit('tool'); this.paintOver(); this.cursor(); }
    cursor() { const t = this.held || this.tool, c = { hand: 'grab', zoom: 'zoom-in', pick: 'crosshair', move: 'default', text: 'text', bubble: 'copy', pose: 'default', space: 'row-resize' }[t] || 'crosshair'; for (const p of this.panes) p.over.style.cursor = c; }

    // ---------- pointer and keys ----------
    input(pane) {
      const o = pane.over, offs = pane.offs = [], on = (el, ev, fn, op) => { el.addEventListener(ev, fn, op); offs.push(() => el.removeEventListener(ev, fn, op)); }, mine = () => { if (!this.gesture && !this.ptr.size) this.use(pane); return this.pane === pane; };
      const at = e => { const r = o.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      on(o, 'pointerdown', e => {
        if (this.editing) { this.emit('endtext'); }
        if (!mine()) return; const [X, Y] = at(e); o.focus({ preventScroll: true }); e.preventDefault();
        if (e.pointerType === 'pen') this.pen = true;
        try { o.setPointerCapture(e.pointerId); } catch {}
        if (e.pointerType === 'touch') {
          this.ptr.set(e.pointerId, { X, Y, X0: X, Y0: Y, t: performance.now() });
          if (this.ptr.size >= 2) { if (this.stroke) { this.stroke.cancel(); this.stroke = null; this.redraw(); } this.gesture = null; this.pinch = null; this.taps = Math.max(this.taps || 0, this.ptr.size); this.tapAt ||= performance.now(); this.tapMoved = false; return; }
          if (this.pen || F.prefs.fingerPan) { this.gesture = { kind: 'pan', X, Y }; return; }   // a pen is used here: fingers only move the page
        }
        if (this.gesture) return;
        const b = e.button, t = b === 1 ? 'hand' : b === 2 ? (e.altKey ? 'resize' : 'pick') : this.held || (e.altKey && ['brush', 'eraser', 'fill', 'lassofill', 'shape'].includes(this.tool) ? 'pick' : this.tool);
        if (b > 2 && b !== 5) return;
        this.down(t, X, Y, e);
      });
      on(o, 'pointermove', e => {
        if (!mine()) return; const [X, Y] = at(e); this.hover = { X, Y, touch: e.pointerType === 'touch' };
        if (e.pointerType === 'touch' && this.ptr.has(e.pointerId)) { const p = this.ptr.get(e.pointerId); p.X = X; p.Y = Y; if (F.dist(p.X0, p.Y0, X, Y) > 14) this.tapMoved = true; if (this.ptr.size >= 2) { this.pinchMove(); return; } }
        if (!this.gesture) { this.paintOver(); return; }
        const ev = e.getCoalescedEvents?.(); this.move(X, Y, e, ev && ev.length ? ev : [e], at);
      });
      const up = e => {
        if (this.pane !== pane) { this.ptr.delete(e.pointerId); return; } const touch = this.ptr.delete(e.pointerId), [X, Y] = at(e);
        if (touch && this.taps) { if (!this.ptr.size) { if (!this.tapMoved && performance.now() - this.tapAt < 320) { if (this.taps === 2) this.undo(-1); else if (this.taps === 3) this.undo(1); } this.taps = 0; this.tapAt = 0; this.pinch = null; } return; }
        if (this.gesture) this.up(X, Y, e);
      };
      on(o, 'pointerup', up);
      on(o, 'pointercancel', e => { this.ptr.delete(e.pointerId); if (!this.ptr.size) { this.taps = 0; this.tapAt = 0; } if (this.stroke) { this.stroke.cancel(); this.stroke = null; this.redraw(); } this.gesture = null; });
      on(o, 'pointerleave', () => { if (this.pane !== pane) return; this.hover = null; if (!this.gesture && !this.ptr.size && !this.editing) this.use(this.main); this.paintOver(); });
      on(o, 'contextmenu', e => e.preventDefault());
      on(o, 'dblclick', e => { if (!mine()) return; const [X, Y] = at(e), [x, y] = this.view.in(X, Y), l = this.objAt(x, y); if (l && (l.type === 'bubble' || l.type === 'text') && !this.locked(l)) { this.picked = l.id; this.page.active = l.id; this.emit('layers'); this.emit('edittext', l); } });
      on(o, 'wheel', e => {
        e.preventDefault(); if (!mine()) return; const [X, Y] = at(e), k = e.deltaMode === 1 ? 24 : 1;
        if (e.ctrlKey || e.metaKey) this.view.zoomAt(X, Y, this.view.s * Math.exp(-e.deltaY * k * (Math.abs(e.deltaY) < 30 && !e.deltaMode ? .01 : .0016)));
        else if (e.shiftKey) this.view.pan(-(e.deltaY || e.deltaX) * k, 0); else this.view.pan(-e.deltaX * k, -e.deltaY * k);
        this.view.keep(this.page); this.emit('view'); e.ctrlKey || e.metaKey ? this.redraw() : this.pan();
      }, { passive: false });
    }
    pinchMove() {
      const [a, b] = [...this.ptr.values()], mx = (a.X + b.X) / 2, my = (a.Y + b.Y) / 2, d = F.dist(a.X, a.Y, b.X, b.Y), q = Math.atan2(b.Y - a.Y, b.X - a.X);
      if (!this.pinch) { this.pinch = { mx, my, d, q, s: this.view.s }; return; } const p = this.pinch; if (!this.tapMoved) return;
      this.view.pan(mx - p.mx, my - p.my); this.view.zoomAt(mx, my, this.view.s * d / (p.d || 1)); if (F.prefs.touchTurn) this.view.rot += q - p.q; this.pinch = { mx, my, d, q }; this.view.keep(this.page); this.emit('view'); this.redraw();
    }
    objAt(x, y) { let r = null; F.walk(this.page.layers, l => { if (l.visible && F.objBox(l) && F.hit(l, x, y) && this.shown(l)) r = l; }); return r; }
    down(t, X, Y, e) { const tool = F.TOOLS[t] || F.TOOLS.brush, [x, y] = this.view.in(X, Y); this.gesture = { kind: t, tool, X, Y, x, y, X0: X, Y0: Y, x0: x, y0: y, e0: e }; try { if (tool.down(this, this.gesture, e) === false) this.gesture = null; } catch (err) { this.gesture = null; console.error(err); this.say('That didn\'t work: ' + err.message, 'error'); } }
    move(X, Y, e, list, at) { const g = this.gesture; if (g.kind === 'pan') { this.view.pan(X - g.X, Y - g.Y); g.X = X; g.Y = Y; this.view.keep(this.page); this.emit('view'); this.pan(); return; } const [x, y] = this.view.in(X, Y); g.dx = x - g.x; g.dy = y - g.y; g.X1 = g.X; g.Y1 = g.Y; g.X = X; g.Y = Y; g.x = x; g.y = y; g.tool.move?.(this, g, e, list, at); this.paintOver(); }
    up(X, Y, e) { const g = this.gesture; this.gesture = null; if (g.kind === 'pan') return; try { g.tool.up?.(this, g, e); } catch (err) { console.error(err); this.say('That didn\'t work: ' + err.message, 'error'); } this.paintOver(); }
  };
  // around the page: the person's own choice, or the interface's grey
  F.desk = root => F.prefs.desk && F.prefs.desk !== '#15162b' ? F.prefs.desk : root?.dataset.look === 'light' ? '#8e8e90' : '#2a2a2b';
  F.drawFloat = (x, f) => { x.save(); x.translate(f.x, f.y); x.rotate(f.rot); x.scale(f.sx, f.sy); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(f.img, -f.w / 2, -f.h / 2); x.restore(); };
})();
