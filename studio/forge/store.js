// Koru Forge: saving on this computer. Every change is kept within a couple of seconds. Finished tiles never change, so a save only writes
// new ones, and old versions share them. "Saved" is shown only after the storage has confirmed it.
'use strict';
(function () {
  const F = window.FORGE, T = F.T, DB = 'koru-forge', V = 1;
  let db = null;
  const open = () => db ||= new Promise((ok, no) => {
    const r = indexedDB.open(DB, V);
    r.onupgradeneeded = () => { const d = r.result; for (const s of ['projects', 'docs', 'versions', 'tiles', 'assets', 'fonts']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = null; }; ok(r.result); }; r.onerror = () => { db = null; no(r.error); }; r.onblocked = () => no(new Error('Forge is open somewhere else.'));
  });
  const done = tx => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error || new Error('The save was stopped.')); tx.onerror = () => no(tx.error); });
  const ask = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const S = F.store = {};
  S.get = async (s, k) => ask((await open()).transaction(s).objectStore(s).get(k));
  S.keys = async s => ask((await open()).transaction(s).objectStore(s).getAllKeys());
  S.all = async s => ask((await open()).transaction(s).objectStore(s).getAll());
  S.put = async (s, k, v) => { const tx = (await open()).transaction(s, 'readwrite'); tx.objectStore(s).put(v, k); return done(tx); };
  S.del = async (s, k) => { const tx = (await open()).transaction(s, 'readwrite'); tx.objectStore(s).delete(k); return done(tx); };
  F.toBlob = (cv, type = 'image/png', q) => new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('The picture couldn\'t be made.')), type, q));

  // ---------- project <-> plain data ----------
  const layerOut = l => { const o = { ...l }; if (l.tiles) o.tiles = Object.fromEntries([...l.tiles].map(([k, t]) => [k, t.id])); if (l.children) o.children = l.children.map(layerOut); return o; };
  S.plain = doc => ({ ...doc, pages: doc.pages.map(p => ({ ...p, layers: p.layers.map(layerOut) })) });
  const TYPES = new Set(['paint', 'panel', 'group', 'bubble', 'text', 'image', 'fx', 'pose', 'fill']), num = (v, d) => Number.isFinite(v) ? v : d;
  // never trust a file: unknown things are dropped, sizes are kept in range
  const layerIn = (o, reg) => {
    if (!o || !TYPES.has(o.type)) return null;
    const l = { ...F.layer(o.type), ...o, id: typeof o.id === 'string' ? o.id : F.uid(), name: String(o.name || '').slice(0, 60), opacity: F.clamp(num(o.opacity, 1), 0, 1) };
    if (!F.BLENDS.some(b => b[0] === l.blend)) l.blend = 'source-over';
    if (o.type === 'paint') { l.tiles = new Map(); for (const [k, id] of Object.entries(o.tiles || {})) if (/^-?\d{1,4},-?\d{1,4}$/.test(k) && /^[a-z0-9]{6,40}$/.test(id)) { let t = reg.get(id); if (!t) { t = new F.Tile(null, id); t.stored = true; reg.set(id, t); } l.tiles.set(k, t); } }
    if (o.type === 'panel' || o.type === 'group') l.children = (Array.isArray(o.children) ? o.children : []).map(c => layerIn(c, reg)).filter(Boolean);
    if (o.type === 'panel') { l.pts = (Array.isArray(o.pts) ? o.pts : []).filter(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)); if (l.pts.length < 3) return null; }
    if (o.type === 'bubble' || o.type === 'text') { l.style = { text: '', ...(o.style || {}) }; l.style.text = String(l.style.text).slice(0, 5000); l.x = num(o.x, 0); l.y = num(o.y, 0); if (o.type === 'bubble') { l.w = F.clamp(num(o.w, 300), 10, 20000); l.h = F.clamp(num(o.h, 200), 10, 20000); l.tails = (Array.isArray(o.tails) ? o.tails : []).filter(t => Number.isFinite(t?.x) && Number.isFinite(t?.y)).slice(0, 8); } }
    if (o.type === 'pose') { l.pose = Object.fromEntries(Object.keys(F.BONES).map(k => { const v = o.pose?.[k]; return [k, Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) ? v : F.POSES[0].pose[k]]; })); l.size = F.clamp(num(o.size, 600), 20, 20000); }
    if (o.type === 'fx') { l.p = { ...F.fxDefaults(F.FX.some(f => f[0] === o.kind) ? o.kind : 'focus', { w: 1600, h: 2400 }).p, ...(o.p || {}) }; l.p.n = F.clamp(num(l.p.n, 100), 1, 600); }
    return l;
  };
  S.fromPlain = (o, reg = new Map()) => {
    if (!o || !Array.isArray(o.pages) || !o.pages.length) throw new Error('This isn\'t a Forge project.');
    const title = String(o.title || 'Untitled').slice(0, 120), mode = o.mode === 'scroll' ? 'scroll' : 'pages';
    const d = { ...F.project({ title, mode, w: num(o.w, 1600), h: num(o.h, 2400) }), ...o, title, mode };
    d.w = F.clamp(num(o.w, 1600), 64, F.MAX.w); d.h = F.clamp(num(o.h, 2400), 64, F.MAX.h); d.fonts = Array.isArray(o.fonts) ? o.fonts : []; d.swatches = (Array.isArray(o.swatches) ? o.swatches : []).filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 60);
    d.pages = o.pages.slice(0, F.MAX.pages).map(p => {
      const q = { id: typeof p.id === 'string' ? p.id : F.uid(), w: F.clamp(num(p.w, d.w), 64, F.MAX.w), h: F.clamp(num(p.h, d.h), 64, F.MAX.h), bg: p.bg === null ? null : /^#[0-9a-f]{6}$/i.test(p.bg) ? p.bg : '#ffffff', name: p.name ? String(p.name).slice(0, 60) : undefined, layers: (p.layers || []).map(l => layerIn(l, reg)).filter(Boolean), rev: 1, active: p.active || null, guides: p.guides };
      if (!q.layers.length) q.layers.push(F.layer('paint', { name: 'Layer 1' })); if (!F.find(q, q.active)) q.active = q.layers.at(-1).id; return q;
    });
    d.cur = F.clamp(num(o.cur, 0) | 0, 0, d.pages.length - 1); return d;
  };
  S.tilesOf = (doc, set = new Set()) => { for (const p of doc.pages) F.walk(p.layers, l => { if (l.tiles) for (const t of l.tiles.values()) set.add(t); }); return set; };
  S.assetsOf = (doc, set = new Set()) => { for (const p of doc.pages) F.walk(p.layers, l => { if (l.type === 'image') set.add(l.asset); }); return set; };

  // ---------- loading pictures back ----------
  S.load = t => {
    if (t.cv) return Promise.resolve(t); if (t.loading) return t.loading;
    return t.loading = (async () => {
      try { const b = t.blob || await S.get('tiles', t.id); if (!b) throw new Error('missing'); const im = await createImageBitmap(b), c = F.newTileCanvas(); F.cx(c).drawImage(im, 0, 0); im.close(); t.cv = c; t.mips = null; }
      catch { t.cv = F.newTileCanvas(); t.lost = true; S.lost = (S.lost || 0) + 1; }
      t.loading = null; return t;
    })();
  };
  S.loadPage = async page => {
    const list = []; F.walk(page.layers, l => { if (l.tiles) for (const t of l.tiles.values()) if (!t.cv) list.push(t); });
    for (let i = 0; i < list.length; i += 24) await Promise.all(list.slice(i, i + 24).map(S.load));
    const im = []; F.walk(page.layers, l => { if (l.type === 'image' && !F.images.has(l.asset)) im.push(l.asset); }); await Promise.all(im.map(S.image));
    return list.length;
  };
  const imgBusy = new Map();
  S.image = id => { if (!id || F.images.has(id)) return Promise.resolve(); if (imgBusy.has(id)) return imgBusy.get(id); const p = (async () => { const a = await S.get('assets', id); if (a?.blob) F.images.set(id, await createImageBitmap(a.blob)); })().catch(() => {}).finally(() => imgBusy.delete(id)); imgBusy.set(id, p); return p; };
  // let go of pictures of pages that aren't shown and are safely stored
  S.trim = (doc, keep = 2) => {
    const near = new Set(); let n = 0; doc.pages.forEach((p, i) => { if (Math.abs(i - doc.cur) <= keep) S.tilesOf({ pages: [p] }, near); });
    doc.pages.forEach((p, i) => { if (Math.abs(i - doc.cur) > keep) for (const t of S.tilesOf({ pages: [p] })) if (t.cv && t.stored && !near.has(t) && !t.lost) { t.cv = null; t.mips = null; n++; } });
    return n;
  };

  // ---------- saving ----------
  // safe against a crash in the middle: tiles and the project go in together, or not at all
  S.save = async (doc, thumb) => {
    const fresh = [...S.tilesOf(doc)].filter(t => !t.stored && (t.cv || t.blob) && !t.lost), blobs = [];
    doc.updated = Date.now(); const d = S.plain(doc);   // what's being saved is fixed here, before any waiting
    for (let i = 0; i < fresh.length; i += 8) blobs.push(...await Promise.all(fresh.slice(i, i + 8).map(t => t.blob || F.toBlob(t.cv))));
    const tx = (await open()).transaction(['tiles', 'docs', 'projects'], 'readwrite', { durability: 'strict' }), ts = tx.objectStore('tiles'), end = done(tx);
    end.catch(() => {}); try { fresh.forEach((t, i) => ts.put(blobs[i], t.id)); tx.objectStore('docs').put(d, d.id); } catch (e) { try { tx.abort(); } catch {} throw e; }
    const pr = tx.objectStore('projects'), rq = pr.get(d.id);
    rq.onsuccess = () => pr.put({ id: d.id, title: d.title, mode: d.mode, w: d.w, h: d.h, pages: d.pages.length, created: d.created, updated: d.updated, link: d.link, thumb: thumb || rq.result?.thumb || null }, d.id);
    await end; for (const t of fresh) { t.stored = true; t.blob = null; } return fresh.length;
  };
  // a project from the cloud, with its tiles: together, or not at all
  S.putDoc = async (o, tiles, thumb) => {
    const tx = (await open()).transaction(['tiles', 'docs', 'projects'], 'readwrite', { durability: 'strict' }), ts = tx.objectStore('tiles'); for (const [id, b] of tiles) ts.put(b, id);
    tx.objectStore('docs').put(o, o.id); tx.objectStore('projects').put({ id: o.id, title: o.title, mode: o.mode, w: o.w, h: o.h, pages: o.pages.length, created: o.created, updated: o.updated, link: o.link, thumb: thumb || null }, o.id); return done(tx);
  };
  S.openDoc = async id => { const o = await S.get('docs', id); if (!o) throw new Error('That project isn\'t on this computer.'); return S.fromPlain(o); };
  S.list = async () => (await S.all('projects')).sort((a, b) => b.updated - a.updated);
  S.remove = async id => {
    const ks = await S.keys('versions'), tx = (await open()).transaction(['docs', 'projects', 'versions'], 'readwrite'); tx.objectStore('docs').delete(id); tx.objectStore('projects').delete(id);
    for (const k of ks) if (String(k).startsWith(id + '|')) tx.objectStore('versions').delete(k); await done(tx); await S.sweep().catch(() => {});
  };
  // ---------- versions ----------
  S.keepVersion = async (doc, label) => {
    await S.put('versions', doc.id + '|' + Date.now(), { at: Date.now(), label, doc: S.plain(doc), pages: doc.pages.length });
    const ks = (await S.keys('versions')).filter(k => String(k).startsWith(doc.id + '|')).sort(); for (const k of ks.slice(0, Math.max(0, ks.length - 40))) await S.del('versions', k);
  };
  S.versions = async id => { const ks = (await S.keys('versions')).filter(k => String(k).startsWith(id + '|')), out = []; for (const k of ks) { const v = await S.get('versions', k); if (v) out.push({ key: k, at: v.at, label: v.label, pages: v.pages }); } return out.sort((a, b) => b.at - a.at); };
  S.version = async key => (await S.get('versions', key))?.doc || null;
  // tiles nothing uses any more. Never while a project is open (its undo steps may still need them).
  S.sweep = async () => {
    if (S.busyDoc) return 0; const used = new Set(), scan = d => { for (const p of d.pages) { const w = l => { if (l.tiles) for (const id of Object.values(l.tiles)) used.add(id); l.children?.forEach(w); }; p.layers.forEach(w); } };
    for (const d of await S.all('docs')) scan(d); for (const v of await S.all('versions')) scan(v.doc);
    const ks = await S.keys('tiles'); if (S.busyDoc) return 0; const tx = (await open()).transaction('tiles', 'readwrite'), st = tx.objectStore('tiles'); let n = 0; for (const k of ks) if (!used.has(k)) { st.delete(k); n++; } await done(tx); return n;
  };
  S.room = async () => { const e = await navigator.storage?.estimate?.().catch(() => null); return e ? { used: e.usage || 0, quota: e.quota || 0 } : null; };

  // ---------- pictures coming in ----------
  F.sniff = b => { const h = [...b.slice(0, 12)].map(v => v.toString(16).padStart(2, '0')).join(''); return h.startsWith('89504e470d0a1a0a') ? 'image/png' : h.startsWith('ffd8ff') ? 'image/jpeg' : h.startsWith('52494646') && h.slice(16) === '57454250' ? 'image/webp' : h.startsWith('47494638') ? 'image/gif' : h.startsWith('504b0304') || h.startsWith('504b0506') ? 'application/zip' : h.startsWith('424d') ? 'image/bmp' : null; };
  S.addAsset = async (file, { folder = '', tags = '' } = {}) => {
    if (file.size > F.MAX.file) throw new Error('it\'s bigger than ' + (F.MAX.file >> 20) + ' MB');
    const buf = new Uint8Array(await file.arrayBuffer()), type = F.sniff(buf); if (!type || type === 'application/zip') throw new Error('it isn\'t a PNG, JPEG, WebP, GIF or BMP picture');
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40), id = 'a' + hash, have = await S.get('assets', id);
    if (have) { await S.image(id); const im = F.images.get(id); return { id, dup: true, w: im?.width || have.w, h: im?.height || have.h }; }
    const blob = new Blob([buf], { type }); let im; try { im = await createImageBitmap(blob); } catch { throw new Error('the picture is damaged'); }
    if (im.width > F.MAX.side * 3 || im.height > F.MAX.side * 3 || im.width * im.height > 180e6) { im.close(); throw new Error('it has too many pixels'); }
    await S.put('assets', id, { blob, name: String(file.name || 'Picture').slice(0, 120), w: im.width, h: im.height, size: buf.length, at: Date.now(), folder, tags }); F.images.set(id, im); return { id, w: im.width, h: im.height };
  };
  S.assets = async () => { const ks = await S.keys('assets'), out = []; for (const k of ks) { const a = await S.get('assets', k); if (a) out.push({ id: k, name: a.name, w: a.w, h: a.h, size: a.size, at: a.at, folder: a.folder || '', tags: a.tags || '', blob: a.blob }); } return out.sort((a, b) => b.at - a.at); };
  S.editAsset = async (id, patch) => { const a = await S.get('assets', id); if (a) await S.put('assets', id, { ...a, ...patch }); };
  S.addFont = async file => {
    if (file.size > 12e6) throw new Error('it\'s too big'); const buf = await file.arrayBuffer(), name = String(file.name).replace(/\.\w+$/, '').replace(/[^\w -]/g, '').slice(0, 40) || 'My font';
    try { const f = new FontFace(name, buf); await f.load(); document.fonts.add(f); } catch { throw new Error('it isn\'t a font that works here'); }
    await S.put('fonts', name, { name, buf }); if (!F.FONTS.some(x => x[0] === name)) F.FONTS.push([name, name]); return name;
  };
  S.loadFonts = async () => { if (S.fontsIn) return; S.fontsIn = true; for (const f of await S.all('fonts').catch(() => [])) { try { const x = new FontFace(f.name, f.buf); await x.load(); document.fonts.add(x); if (!F.FONTS.some(y => y[0] === f.name)) F.FONTS.push([f.name, f.name]); } catch {} } };

  // ---------- ZIP ----------
  const crcT = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  F.crc = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
  F.zip = files => {   // [{ name, data: Uint8Array }], stored as they are (pictures are already packed)
    const parts = [], dir = []; let off = 0; const enc = new TextEncoder();
    for (const f of files) {
      const n = enc.encode(f.name), crc = F.crc(f.data), h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, n.length, true);
      const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
      parts.push(new Uint8Array(h.buffer), n, f.data); dir.push(new Uint8Array(c.buffer), n); off += 30 + n.length + f.data.length;
    }
    const size = dir.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...dir, new Uint8Array(e.buffer)], { type: 'application/zip' });
  };
  const inflate = async (raw, us) => {
    const r = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), c = []; let len = 0;
    for (;;) { const x = await r.read(); if (x.done) break; len += x.value.length; if (len > us + 64) { r.cancel(); throw new Error('bigger than it says it is'); } c.push(x.value); }
    const o = new Uint8Array(len); let k = 0; for (const x of c) { o.set(x, k); k += x.length; } return o;
  };
  F.unzip = async (buf, { max = 900e6, files = 3000 } = {}) => {
    const b = new Uint8Array(buf), bad = () => new Error('This ZIP is damaged.'); if (b.length < 22) throw bad(); const v = new DataView(b.buffer, b.byteOffset, b.length); let e = -1; for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw bad(); const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true), total = 0; const out = []; if (n > files) throw new Error('This ZIP has too many files.');
    for (let i = 0; i < n; i++) {
      if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw bad();
      const how = v.getUint16(p + 10, true), flag = v.getUint16(p + 8, true), cs = v.getUint32(p + 20, true), us = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true), name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      if (name.endsWith('/')) continue; total += us; if (total > max || us > max) throw new Error('This ZIP is too big once opened.'); if (flag & 1) throw new Error('This ZIP has a password.');
      if (lo + 30 > b.length) throw bad(); const st = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), raw = b.subarray(st, st + cs); if (raw.length !== cs) throw bad();
      out.push({ name, size: us, data: async () => { if (how === 0) return raw; if (how !== 8) throw new Error('packed in a way Forge can\'t open'); return inflate(raw, us); } });
    }
    return out;
  };
  // ---------- project backups: one .koruforge file with everything ----------
  S.pack = async doc => {
    const files = [{ name: 'project.json', data: new TextEncoder().encode(JSON.stringify({ app: 'koru-forge', v: 1, doc: S.plain(doc) })) }];
    for (const t of S.tilesOf(doc)) { const b = t.cv ? await F.toBlob(t.cv) : t.blob || await S.get('tiles', t.id); if (b) files.push({ name: 'tiles/' + t.id + '.png', data: new Uint8Array(await b.arrayBuffer()) }); }
    for (const id of S.assetsOf(doc)) { const a = await S.get('assets', id); if (a) files.push({ name: 'assets/' + id, data: new Uint8Array(await a.blob.arrayBuffer()) }); }
    return F.zip(files);
  };
  S.unpack = async buf => {
    const z = await F.unzip(buf), j = z.find(f => f.name === 'project.json'); if (!j || j.size > 60e6) throw new Error('This isn\'t a Forge project.');
    let o; try { o = JSON.parse(new TextDecoder().decode(await j.data())); } catch { throw new Error('This isn\'t a Forge project.'); } if (o.app !== 'koru-forge') throw new Error('This isn\'t a Forge project.');
    const reg = new Map(), good = new Set();
    // new names, so an opened copy can never change the original
    for (const f of z.filter(f => /^tiles\/[a-z0-9]{6,40}\.png$/.test(f.name))) {
      const d = await f.data(); if (F.sniff(d) !== 'image/png') continue; let im; try { im = await createImageBitmap(new Blob([d], { type: 'image/png' })); } catch { continue; }
      if (im.width === T && im.height === T) { const c = F.newTileCanvas(), t = new F.Tile(c); F.cx(c).drawImage(im, 0, 0); reg.set(f.name.slice(6, -4), t); good.add(t); } im.close();
    }
    const doc = S.fromPlain(o.doc, reg); let lost = 0;
    for (const p of doc.pages) F.walk(p.layers, l => { if (l.tiles) for (const [k, t] of l.tiles) if (!good.has(t)) { l.tiles.delete(k); lost++; } });
    for (const f of z.filter(f => /^assets\/a[0-9a-f]{40}$/.test(f.name))) { try { await S.addAsset(new File([await f.data()], 'From backup')); } catch { lost++; } }
    doc.id = F.uid(); doc.link = null; return { doc, lost };
  };
})();
