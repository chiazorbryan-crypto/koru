// Koru Forge: projects in the cloud. This computer saves first (store.js), as always; this sends what's new to the account and brings
// back what other computers sent. Nothing is ever overwritten: changed in two places means both are kept.
//
// A save in the cloud is a list (the head: the project and where each piece lies) and parts of up to 8 MB that hold the pieces.
// Pieces (drawing tiles, pictures, fonts) never change, so a save only sends the new ones.
'use strict';
(function () {
  const F = window.FORGE, S = F.store, T = F.T, C = F.cloud = {}, PACK = 8e6, PART = /^[a-z2-9]{20}$/, IDLE = 20e3, GAP = 60e3, sleep = ms => new Promise(r => setTimeout(r, ms));
  C.times = { idle: IDLE, gap: GAP };   // tests make these short

  // ---------- what this computer knows about the cloud (its own storage: the projects' storage isn't touched) ----------
  let db = null;
  const open = () => db ||= new Promise((ok, no) => { const r = indexedDB.open('koru-forge-cloud', 1); r.onupgradeneeded = () => { for (const s of ['state', 'owners']) r.result.createObjectStore(s); }; r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = null; }; ok(r.result); }; r.onerror = () => { db = null; no(r.error); }; });
  const ask = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const get = async (s, k) => ask((await open()).transaction(s).objectStore(s).get(k)), put = async (s, k, v) => ask((await open()).transaction(s, 'readwrite').objectStore(s)[v === undefined ? 'delete' : 'put'](...(v === undefined ? [k] : [v, k])));
  const all = async s => { const o = (await open()).transaction(s).objectStore(s), [k, v] = await Promise.all([ask(o.getAllKeys()), ask(o.getAll())]); return new Map(k.map((x, i) => [x, v[i]])); };
  const key = (u, id) => `${ST.server}|${u}|${id}`, state = (u, id) => get('state', key(u, id)), keep = (u, id, v) => put('state', key(u, id), v);

  // ---------- whose ----------
  const WHO = 'koru-studio-who:' + ST.server, tail = () => (ST.token() || '').slice(-12);
  C.me = () => { if (!ST.token()) return 0; if (ST.me?.user?.id) return ST.me.user.id; try { const w = JSON.parse(ST.store.get(WHO)); return w?.t === tail() ? w.id : 0; } catch { return 0; } };   // also without internet
  C.signedIn = () => { if (!ST.me?.user?.id) return; ST.store.set(WHO, JSON.stringify({ id: ST.me.user.id, t: tail() })); C.status = {}; C.rows = null; later(3000); };
  // a project belongs to who made it. One from before this existed belongs to the first account that uses Forge here
  C.claim = async id => { const u = C.me(); if (u && !await get('owners', id)) await put('owners', id, { id: u, server: ST.server }); };
  const foreign = (o, u) => !!o && o.server === ST.server && o.id !== u;
  C.mine = async () => { const u = C.me(), own = await all('owners').catch(() => new Map()), list = await S.list(); return { list: list.filter(p => !foreign(own.get(p.id), u)), hidden: list.filter(p => foreign(own.get(p.id), u)).length }; };
  C.foreign = async id => foreign(await get('owners', id).catch(() => null), C.me());

  // ---------- the server ----------
  C.on = () => K.data.settings.forgeCloud !== false;
  const ready = () => C.on() && !C.pause && !!C.me() && !!ST.me?.profile;
  C.pause = 0;
  async function call(path, { method = 'GET', body, raw, token = ST.token(), ms = 120000 } = {}) {
    let r; try { r = await fetch(ST.server + '/v1/studio/forge' + path, { method, signal: AbortSignal.timeout(ms), headers: { Authorization: 'Bearer ' + token, ...(raw ? { 'Content-Type': 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {}) }, body: raw || (body ? JSON.stringify(body) : undefined) }); } catch { throw Object.assign(new Error('Couldn\'t reach the Koru server.'), { offline: true }); }
    if (r.ok) return r; const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j.error || 'Something went wrong on the server (' + r.status + ').'), { ...j, status: r.status, message: j.error });
  }
  const tell = x => { for (const f of C.listeners) try { f(x); } catch {} }; C.listeners = new Set(); C.status = {};
  const set = (id, s) => { if (C.status[id] === s) return; C.status[id] = s; tell(id); };

  // ---------- what a project is made of ----------
  const needs = (o, fonts) => { const t = new Set(), a = new Set(), w = l => { if (l.tiles) for (const id of Object.values(l.tiles)) t.add(id); if (l.type === 'image' && l.asset) a.add(l.asset); l.children?.forEach(w); }; for (const p of o.pages) p.layers.forEach(w); const js = JSON.stringify(o); return [...[...t].map(x => 't:' + x), ...[...a].map(x => 'a:' + x), ...fonts.filter(n => js.includes(JSON.stringify(n))).map(n => 'f:' + n)]; };
  const blobOf = async k => { const id = k.slice(2); if (k[0] === 't') return S.get('tiles', id); if (k[0] === 'a') return (await S.get('assets', id))?.blob; const f = await S.get('fonts', id); return f && new Blob([f.buf]); };
  // the same drawing gives the same mark, whatever page was open or when it was saved
  const hashOf = async o => { const d = S.plain(S.fromPlain(o)), js = JSON.stringify({ ...d, id: '', updated: 0, cur: 0, pages: d.pages.map(p => ({ ...p, rev: 0, active: null })) }); return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(js)))].map(b => b.toString(16).padStart(2, '0')).join(''); };
  const through = async (blob, s, max = 300e6) => { const r = blob.stream().pipeThrough(s).getReader(), out = []; let n = 0; for (;;) { const x = await r.read(); if (x.done) return new Blob(out); n += x.value.length; if (n > max) { r.cancel(); throw new Error('It\'s too big.'); } out.push(x.value); } };

  // ---------- sending ----------
  async function push(id, u, again = 0) {
    const token = ST.token(), st = await state(u, id) || { rev: 0, where: {}, size: {} }, doc = await S.get('docs', id), row = await S.get('projects', id); if (!doc || !row) return;
    const hash = await hashOf(doc); if (st.rev && st.hash === hash) { set(id, 'ok'); return; }
    set(id, 'busy'); C.progress = null;
    const pend = st.pending && Date.now() - st.pending.at < 20 * 36e5 ? st.pending : { where: {}, size: {} }, old = { ...pend.where, ...st.where }, size = { ...pend.size, ...st.size }, where = {}, fresh = [], live = {};
    const ks = needs(doc, await S.keys('fonts')); for (const k of ks) for (const [p, , n] of old[k] || []) live[p] = (live[p] || 0) + n;
    // parts that are mostly unused, or many little ones, are packed anew
    const small = Object.keys(live).filter(p => size[p] < 1e6), redo = new Set([...Object.keys(live).filter(p => live[p] < size[p] * .5), ...(small.length > 40 ? small : [])]);
    for (const k of ks) if (old[k] && !old[k].some(s => redo.has(s[0]))) where[k] = old[k]; else fresh.push(k);
    let buf = [], n = 0, segs = []; const done = {}, whole = new Set();  const sizes = { ...size };
    const out = async () => { if (!n) return; const r = await (await call('/parts', { method: 'POST', raw: new Blob(buf), token })).json(); for (const s of segs) s[0] = r.id; sizes[r.id] = n; buf = []; n = 0; segs = []; for (const k of Object.keys(done)) if (whole.has(k) && done[k].every(s => s[0])) { pend.where[k] = done[k]; for (const s of done[k]) pend.size[s[0]] = sizes[s[0]]; } await keep(u, id, { ...st, pending: { ...pend, at: Date.now() } }); tell(id); };   // a dropped connection goes on from here
    for (const k of fresh) {
      if (C.me() !== u) return; const b = await blobOf(k);
      if (!b) { const now = await S.get('docs', id); if (now?.updated !== doc.updated && again < 3) return push(id, u, again + 1); if (old[k]) where[k] = old[k]; continue; }   // changed while sending: start over with the newer one
      where[k] = done[k] = []; for (let off = 0; off < b.size;) { const take = Math.min(PACK - n, b.size - off), s = [null, n, take]; where[k].push(s); segs.push(s); buf.push(b.slice(off, off + take)); n += take; off += take; if (n >= PACK) await out(); }
      whole.add(k);   // a piece can lie across two parts: it counts as sent only when all of it was
    }
    await out();
    const meta = {}; for (const k of ks) if (k[0] === 'a') { const a = await S.get('assets', k.slice(2)); if (a) meta[k.slice(2)] = { name: a.name, w: a.w, h: a.h, folder: a.folder, tags: a.tags, type: a.blob.type }; }
    const used = [...new Set(Object.values(where).flat().map(s => s[0]))], sz = Object.fromEntries(used.map(p => [p, sizes[p]])), head = (await (await call('/parts', { method: 'POST', token, raw: await through(new Blob([JSON.stringify({ app: 'koru-forge', v: 1, doc, where, size: sz, assets: meta })]), new CompressionStream('gzip')) })).json()).id;
    if (C.me() !== u) return;
    try {
      const r = await (await call('/projects/' + id, { method: 'POST', token, body: { base: st.rev, head, parts: [...used, head], title: doc.title, mode: doc.mode, w: doc.w, h: doc.h, pages: doc.pages.length, thumb: row.thumb?.length <= 90000 ? row.thumb : undefined, device: device() } })).json();
      await keep(u, id, { rev: r.rev, hash, where, size: sz, at: Date.now(), updated: doc.updated }); lastPush = Date.now(); set(id, 'ok');
      if ((await S.get('projects', id))?.updated !== doc.updated) C.touch(id);   // more was drawn meanwhile
    } catch (e) {
      if (e.status === 410 && again < 2) { await keep(u, id, { rev: st.rev, hash: st.hash, where: {}, size: {} }); return push(id, u, again + 1); }
      if (e.status !== 409) throw e;
      if (e.gone) { await keep(u, id, { ...st, gone: true }); set(id, 'gone'); return; }
      if (again < 3) { await both(id, u); return push(id, u, again + 1); } throw e;
    }
  }
  const device = () => { const k = 'koru-forge-device'; let d = ST.store.get(k); if (!d) ST.store.set(k, d = F.uid(8)); return d; };

  // ---------- bringing back ----------
  // everything of the newest save, checked. Nothing on this computer changes yet
  async function bring(id, on = () => {}) {
    const { project, head } = await (await call('/projects/' + id)).json(), pull = async p => (await call('/parts/' + p)).blob();
    let j; try { j = JSON.parse(await (await through(await pull(head), new DecompressionStream('gzip'))).text()); } catch (e) { if (e.offline || e.status) throw e; throw new Error('This save can\'t be read.'); } if (j?.app !== 'koru-forge') throw new Error('This save can\'t be read.');
    const where = {}; for (const [k, v] of Object.entries(j.where || {})) if (Array.isArray(v) && v.every(s => Array.isArray(s) && PART.test(s[0]) && s[1] >= 0 && s[2] > 0)) where[k] = v;
    const doc = S.fromPlain({ ...j.doc, id }), o = S.plain(doc), have = new Set([...(await S.keys('tiles')).map(x => 't:' + x), ...(await S.keys('assets')).map(x => 'a:' + x), ...(await S.keys('fonts')).map(x => 'f:' + x)]);
    const ks = [...needs(o, []), ...Object.keys(where).filter(k => k[0] === 'f')], miss = ks.filter(k => !have.has(k) && where[k]), parts = [...new Set(miss.flatMap(k => where[k].map(s => s[0])))], got = new Map(); let n = 0;
    for (let i = 0; i < parts.length; i += 3) await Promise.all(parts.slice(i, i + 3).map(async p => { for (let t = 0; ; t++) try { got.set(p, await pull(p)); break; } catch (e) { if (!e.offline || t >= 2) throw e; await sleep(1500); } on(++n / parts.length); }));
    const tiles = [], bad = new Set(); let lost = ks.filter(k => !have.has(k) && !where[k]).length;
    for (const k of miss) {
      const b = new Blob(where[k].map(([p, off, len]) => got.get(p).slice(off, off + len))), idd = k.slice(2);
      try {
        if (k[0] === 't') { const d = new Uint8Array(await b.slice(0, 16).arrayBuffer()); if (F.sniff(d) !== 'image/png') throw 0; const im = await createImageBitmap(b), ok = im.width === T && im.height === T; im.close(); if (!ok) throw 0; tiles.push([idd, new Blob([b], { type: 'image/png' })]); }
        else if (k[0] === 'a') { const m = j.assets?.[idd] || {}, r = await S.addAsset(new File([b], String(m.name || 'Picture')), { folder: String(m.folder || '').slice(0, 40), tags: String(m.tags || '').slice(0, 120) }); if (r.id !== idd) throw 0; }
        else await S.addFont(new File([b], idd + '.ttf'));
      } catch { lost++; bad.add(k); }
    }
    const ok = new Set([...have, ...tiles.map(t => 't:' + t[0])]), clean = l => { if (l.tiles) for (const [x, t] of Object.entries(l.tiles)) if (!ok.has('t:' + t)) delete l.tiles[x]; l.children?.forEach(clean); }; for (const p of o.pages) p.layers.forEach(clean);
    return { o, tiles, lost, project, hash: await hashOf(o), st: { rev: project.rev, where, size: j.size || {}, at: Date.now(), updated: o.updated } };
  }
  async function store(g, id, u, { title, thumb } = {}) {
    const o = { ...g.o, id, ...(title ? { title, link: null } : {}) }; o.updated ||= Date.now(); await S.putDoc(o, g.tiles, thumb || g.project.thumb); if (u) await put('owners', id, { id: u, server: ST.server });
    if (g.lost) K.toast(`Some parts of "${o.title}" couldn't be brought back.`, 'error'); return o;
  }
  // a project that isn't open here is replaced by the newer one; the one it was stays under Versions
  async function pull(id, u, on) {
    const free = await F.takeLock(id); if (!free) return false;
    try {
      const g = await bring(id, on), mine = await S.get('docs', id), st = await state(u, id);
      if (mine) { const h = await hashOf(mine); if (h !== g.hash && st?.hash !== h) return false; if (h !== g.hash) await S.keepVersion(S.fromPlain(mine), 'Before the newer one from the cloud'); }
      if (C.me() !== u) return false; await store(g, id, u); await keep(u, id, { ...g.st, hash: g.hash }); set(id, 'ok'); return true;
    } finally { free(); }
  }
  // changed here and on another computer: theirs is kept as a project of its own, ours goes on
  async function both(id, u) {
    const g = await bring(id), mine = await S.get('docs', id), h = mine && await hashOf(mine);
    if (h !== g.hash && g.project.device !== device()) { const cid = F.uid(), t = new Date(g.project.updated).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), title = `${g.o.title.slice(0, 80)} (other computer, ${t})`; await store(g, cid, u, { title }); await keep(u, cid, { rev: 0, where: g.st.where, size: g.st.size }); C.touch(cid); K.toast(`"${g.o.title}" was also changed on another computer. Both are kept.`, 'error'); tell('list'); }
    await keep(u, id, { ...g.st, hash: h === g.hash ? h : null });
  }
  C.download = async (id, on) => { const u = C.me(); if (!await pull(id, u, on)) throw new Error('It\'s open in another window.'); };
  // opening: a newer one from another computer first, if there is one and it's quick to find out
  C.before = async id => {
    if (!C.on() || !ST.me || navigator.onLine === false) return; const u = C.me(), st = await state(u, id), here = await S.get('projects', id); if (st?.gone) return;
    if (!here) { K.toast('Getting it from the cloud…'); await C.download(id); return; }
    let p; try { p = (await (await call('/projects/' + id, { ms: 2500 })).json()).project; } catch { return; }
    if (st && p.rev > st.rev && st.hash === await hashOf(await S.get('docs', id))) { K.toast('Getting the newest version from the cloud…'); try { await one(() => pull(id, u)); } catch {} }
  };

  // ---------- when ----------
  let timer = null, due = 0, busy = Promise.resolve(), lastPush = 0, fails = 0, quiet = 0; const dirty = new Set();
  const one = fn => { const r = busy.catch(() => {}).then(() => navigator.locks ? navigator.locks.request('koru-forge-cloud', fn) : fn()); busy = r.catch(() => {}); return r; };   // one thing at a time, also across windows
  const later = ms => { const at = Date.now() + ms; if (timer && due <= at) return; clearTimeout(timer); due = at; timer = setTimeout(() => { timer = null; C.run().catch(() => {}); }, ms); };
  C.touch = (id, now) => { dirty.add(id); if (!ready()) return; if (C.status[id] !== 'busy' && C.status[id] !== 'gone') set(id, 'wait'); later(now ? 0 : Math.max(C.times.idle, lastPush + C.times.gap - Date.now())); };
  C.waiting = () => dirty.size > 0;
  const failed = (id, e) => { const full = e.status === 413 || e.status === 507; fails++; quiet = Date.now() + (e.offline ? 0 : full || e.status === 429 ? 600e3 : 0); const s = e.offline ? 'offline' : full ? 'full' : 'fail'; if (full && C.status[id] !== 'full') K.toast('Not in the cloud: ' + e.message + ' It\'s still saved on this PC.', 'error'); set(id, s); C.error = e; };
  async function send(id, u) { dirty.delete(id); try { await push(id, u); fails = 0; } catch (e) { dirty.add(id); failed(id, e); if (e.offline || e.status === 401) throw e; } }
  C.run = () => one(async () => {
    if (!ready()) return; if (Date.now() < quiet) { later(quiet - Date.now() + 1000); return; } const u = C.me();
    try { if (!C.rows || Date.now() - C.looked > 9 * 60e3) await look(u); for (const id of [...dirty]) { if (C.me() !== u) return; await send(id, u); } } catch {}
    if (dirty.size) later(Math.min(300e3, 15e3 * 2 ** Math.min(fails, 5)) * (C.times.idle < 5000 ? .02 : 1)); else later(10 * 60e3);
  });
  // compares this computer with the cloud
  async function look(u) {
    const rows = (await (await call('/projects')).json()).projects; if (C.me() !== u) return; C.rows = rows; C.looked = Date.now(); const by = new Map(rows.map(r => [r.id, r])), { list } = await C.mine(), openId = F.openState()?.id, sts = await all('state'), pre = key(u, '');
    for (const [k, st] of sts) if (k.startsWith(pre) && st.del) { const id = k.slice(pre.length); try { await call(`/projects/${id}/delete`, { method: 'POST' }); } catch (e) { if (e.status !== 404) continue; } await keep(u, id); C.rows = C.rows.filter(r => r.id !== id); }
    for (const p of list) {
      await C.claim(p.id); const c = by.get(p.id), st = sts.get(pre + p.id); if (st?.del) continue;
      if (!st) { if (c) { const free = openId === p.id ? null : await F.takeLock(p.id); free?.(); if (!await same(p.id, u)) { await both(p.id, u); dirty.add(p.id); } } else dirty.add(p.id); continue; }
      if (st.rev && !c) { if (!st.gone) await keep(u, p.id, { ...st, gone: true }); set(p.id, 'gone'); continue; }
      if (st.gone) await keep(u, p.id, { ...st, gone: undefined });
      const changed = !st.rev || p.updated !== st.updated && await hashOf(await S.get('docs', p.id)) !== st.hash;
      if (changed) { dirty.add(p.id); if (openId !== p.id) set(p.id, 'wait'); } else if (c.rev > st.rev && openId !== p.id) { try { await pull(p.id, u); } catch (e) { if (e.offline) throw e; } } else if (c.rev === st.rev) { dirty.delete(p.id); set(p.id, 'ok'); }
    }
    tell('list');
  }
  // in the cloud and here, but this computer doesn't remember: the same drawing needs nothing sent
  async function same(id, u) { const g = await bring(id), h = await hashOf(await S.get('docs', id)); if (h !== g.hash) return false; await keep(u, id, { ...g.st, hash: h, updated: (await S.get('projects', id)).updated }); set(id, 'ok'); return true; }
  C.refresh = async () => { if (!ready()) return; if (C.rows && Date.now() - C.looked < 4e3) return; C.looked = 0; await C.run(); };
  // Studio is closing: what's drawn goes up first (main.js waits a little)
  C.finish = async () => { try { if (F.openState()) await F.flush(); } catch {} const o = F.openState(); if (o && ready() && await changedHere(o.id)) dirty.add(o.id); if (!ready() || !dirty.size || navigator.onLine === false || Date.now() < quiet) return 0; const el = K.el('div.upd-ready.glass.on', { role: 'status' }, K.el('b', { text: 'Saving to the cloud…' }), K.el('small.muted', { text: 'Close again to close now. It\'s saved on this PC.' })); document.body.append(el); try { const u = C.me(); await one(async () => { for (const id of [...dirty]) await send(id, u); }); } catch {} el.remove(); return 0; };
  const changedHere = async id => { const st = await state(C.me(), id), d = await S.get('docs', id); return !!d && !st?.gone && (!st || st.hash !== await hashOf(d)); };
  C.sendNow = async id => { const u = C.me(); if (!ready()) return; await one(() => send(id, u)).catch(() => {}); };
  // ---------- deleting, the bin ----------
  C.knows = async id => { const st = await state(C.me(), id).catch(() => null); return !!st?.rev && !st.gone; };
  C.synced = async id => { const st = await state(C.me(), id); return !!st?.rev && !st.gone && !await changedHere(id); };
  C.remove = async id => { const u = C.me(); dirty.delete(id); await keep(u, id, { del: true, rev: 0, where: {}, size: {} }); if (C.rows) C.rows = C.rows.filter(r => r.id !== id); try { await call(`/projects/${id}/delete`, { method: 'POST' }); await keep(u, id); } catch (e) { if (e.status === 404) await keep(u, id); else if (!e.offline) throw e; else later(30e3); } };
  C.forget = async id => { const u = C.me(); dirty.delete(id); await keep(u, id); delete C.status[id]; };   // only from this PC
  C.bin = async () => (await (await call('/projects?bin=1')).json()).projects;
  C.restore = async id => { await call(`/projects/${id}/restore`, { method: 'POST' }); C.rows = null; await C.run(); };
  C.purge = id => call(`/projects/${id}/purge`, { method: 'POST' });
  C.sendAgain = async id => { const u = C.me(), st = await state(u, id); try { await call(`/projects/${id}/restore`, { method: 'POST' }); await keep(u, id, { ...st, gone: undefined }); } catch (e) { if (e.status !== 404 && e.status !== 409) throw e; if (e.status === 404) await keep(u, id, { rev: 0, where: {}, size: {} }); else await keep(u, id, { ...st, gone: undefined }); } delete C.status[id]; C.rows = null; dirty.add(id); await C.run(); };
  C.row = id => C.rows?.find(r => r.id === id);

  C.text = id => {
    if (!C.on() || !C.me()) return ['Saved on this PC', 'ok'];
    return { ok: ['Saved on this PC and in the cloud', 'ok'], busy: ['Saved on this PC. Sending to the cloud…', 'ok'], wait: ['Saved on this PC. Cloud in a moment', 'ok'], offline: ['Saved on this PC. Cloud when you\'re online', 'ok'], fail: ['Saved on this PC. Cloud: trying again', 'ok'], full: ['Saved on this PC. The cloud is full', 'bad'], gone: ['Saved on this PC only', 'ok'] }[C.status[id]] || ['Saved on this PC', 'ok'];
  };
  addEventListener('online', () => { fails = 0; C.rows = null; if (ready()) later(1000); });
  addEventListener('visibilitychange', () => { if (document.hidden && dirty.size && ready()) later(0); });
  const run = F.lab.run; F.lab.run = async (...a) => { C.pause++; try { return await run(...a); } finally { C.pause--; } };   // the Test Lab's made-up comics stay here
})();
