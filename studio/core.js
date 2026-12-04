// Koru Studio: the server connection, uploads and forms. Plain JavaScript, no build step (like the Reader).
'use strict';
const ST = window.ST = {};
ST.el = K.el;   // the Reader's helpers (reader/js/core.js)
const store = ST.store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
// Koru's server. A different one can be used on this computer, for tests (?api=http://127.0.0.1:..., or the app's --test-api).
ST.LIVE = 'https://koru-api.koru-app.workers.dev'; ST.TEST = 'https://koru-api-dev.koru-app.workers.dev';   // live since the launch on 2 December 2026
ST.SITE = 'https://koru-reader.github.io/';
const inApp = ST.inApp = location.protocol === 'korustudio:', dev = inApp || /^(localhost|127\.0\.0\.1)$/.test(location.hostname), ask = new URLSearchParams(location.search).get('api');
ST.server = dev && /^http:\/\/127\.0\.0\.1:\d+$/.test(ask || '') ? ask : ST.LIVE;
const TK = 'koru-studio-token:' + ST.server;
ST.token = () => store.get(TK);
ST.setToken = t => store.set(TK, t);
ST.api = async function (path, { method = 'GET', body } = {}) {
  const used = ST.token(); let r;
  try { r = await fetch(ST.server + '/v1' + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(used ? { Authorization: 'Bearer ' + used } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
  catch { throw new Error('Couldn\'t reach the Koru server. Check your connection and try again.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && used && used === ST.token()) {   // an older request can't end a newer sign-in
    // the sign-in ended: keep what's typed on screen, so it isn't lost
    const e = new Error(inApp ? 'You\'ve been signed out. Copy anything you haven\'t saved, then press F5 and sign in again.' : 'You\'ve been signed out. Open Koru Studio in another tab and sign in, then save again.'); e.status = 401;
    if (!ST.dirty) { ST.setToken(null); ST.me = null; ST.render?.(); e.message = 'You\'ve been signed out. Sign in again.'; }
    throw e;
  }
  if (r.status === 403 && path.startsWith('/studio/staff')) setTimeout(() => ST.checkAccess?.(), 0);
  if (!r.ok) { const e = new Error(j.error || 'Something went wrong on the server (' + r.status + ').'); e.status = r.status; throw e; }
  if (j.twofa && j.challenge && path.startsWith('/auth/') && path !== '/auth/2fa' && K.twofa) return K.twofa.ask(j);   // two-step sign-in: the code first (reader/js/twofa.js)
  return j;
};
// two-step sign-in uses Studio's server calls; whether it's on comes with the account (account.js)
K.twofaApi = (p, o) => ST.api(p, o);
K.twofaState = () => ST.twofa;
K.twofaSet = v => { ST.twofa = v; };
ST.get = p => ST.api('/studio' + p);
ST.post = (p, body = {}) => ST.api('/studio' + p, { method: 'POST', body });
// upload one picture, with progress; a dropped connection is tried again, a refusal isn't
// Covers and pages are made lighter before they go up, so readers don't wait for a 2 MB cover: a cover is at most 1000 px
// wide, a page 1600 px, saved as a high-quality WebP. Moving pictures, very tall strips and ones already small stay as they are.
ST.lighter = async function (file, role) {
  try {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size < 350e3) return file;
    const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer()); let t = ''; for (const x of head) t += String.fromCharCode(x);
    if (t.includes('acTL') || t.includes('ANIM')) return file;   // moving
    const bmp = await createImageBitmap(file), max = role === 'cover' ? 1000 : 1600, k = Math.min(1, max / bmp.width), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    if (h > 16000 || w * h > 40e6) { bmp.close(); return file; }
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, w, h); bmp.close();
    const out = await new Promise(r => c.toBlob(r, 'image/webp', .9));
    if (!out || out.size >= file.size * .9) return file;
    return new File([out], file.name.replace(/\.[a-z0-9]+$/i, '') + '.webp', { type: 'image/webp' });
  } catch { return file; }
};
ST.upload = async function (path, file, onProgress = () => {}) {
  const role = (path.match(/[?&]role=(cover|page)(?![a-z])/) || [])[1];
  if (role && file instanceof File) file = await ST.lighter(file, role);   // a picture you picked; Forge sends its own, already sized
  for (let i = 0; ; i++) {
    try {
      return await new Promise((res, rej) => {
        const x = new XMLHttpRequest();
        x.open('POST', ST.server + '/v1/studio' + path);
        x.setRequestHeader('Authorization', 'Bearer ' + ST.token());
        x.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
        x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {} x.status < 300 ? res(j) : rej(Object.assign(new Error(j.error || 'Upload failed (' + x.status + ').'), { status: x.status })); };
        x.onerror = () => rej(new Error('The connection dropped.'));
        x.send(file);
      });
    } catch (e) { if (e.status || i >= 2) throw e; await new Promise(r => setTimeout(r, 1000 * (i + 1))); }
  }
};
// private pictures need the sign-in, so they're fetched and shown from memory
const pics = new Map();
// Pictures from the server. Every picture keeps its id for life (a new upload gets a new id), so they're
// also kept on this computer: a big banner or GIF loads once, then shows at once. Nothing is shown until it's there,
// so the words in alt never flash up like a broken picture.
const PIC_CACHE = 'koru-studio-pics-1';
const keptPic = async (from, id) => { if (!self.caches) return null; try { const r = await (await caches.open(PIC_CACHE)).match('/' + id); return r ? r.blob() : null; } catch { return null; } };
const keepPic = async (from, id, b) => {
  if (!self.caches || b.size > 15e6) return;
  try { const c = await caches.open(PIC_CACHE); await c.put('/' + id, new Response(b, { headers: { 'Content-Type': b.type || 'application/octet-stream' } }));
    const all = await c.keys(); for (const k of all.slice(0, Math.max(0, all.length - 400))) await c.delete(k); } catch {}   // the newest 400 stay
};
ST.forgetPics = () => { pics.clear(); try { self.caches?.delete(PIC_CACHE); } catch {} };   // on sign out
ST.img = function (id, alt = '', from = 'files') {
  const box = ST.el('img', { decoding: 'async' });
  const got = pics.has(id) ? Promise.resolve(pics.get(id)) : (async () => {
    let b = await keptPic(from, id);
    if (!b) { const r = await fetch(ST.server + '/v1/studio/' + from + '/' + id, { headers: { Authorization: 'Bearer ' + ST.token() } }); if (!r.ok) throw new Error('no'); b = await r.blob(); keepPic(from, id, b); }
    const u = URL.createObjectURL(b); pics.set(id, u); return u;
  })();
  got.then(u => { box.alt = alt; box.src = u; }, () => { box.replaceWith('Couldn\'t load'); });
  return box;
};
ST.toast = (t, kind) => K.toast(t, kind);
ST.when = t => t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
ST.STATUS = { submitted: ['Submitted', 'acc'], in_review: ['Under review', 'acc'], changes: ['Changes requested', 'warn'], accepted: ['Approved', 'ok'], declined: ['Rejected', 'bad'], withdrawn: ['Withdrawn', ''] };
ST.PUB = { published: ['Published', 'ok'], scheduled: ['Scheduled', 'acc'], updated: ['Updated', 'ok'], paused: ['Paused', 'warn'], removed: ['Removed', 'bad'] };
ST.RSTATE = { claimed: ['Claimed, not checked', 'warn'], documented: ['Checked', 'ok'], disputed: ['Disputed', 'bad'], revoked: ['Withdrawn', ''], expired: ['Expired', 'bad'] };
ST.tag = (pair, fallback) => ST.el('span.tag' + (pair?.[1] ? '.' + pair[1] : ''), { text: pair?.[0] || fallback });
ST.field = (label, input, help) => ST.el('label.f', ST.el('span', { text: label }), input, help ? ST.el('small', { text: help }) : null);
// a button that shows what's happening, and only says it worked when the server answered
ST.act = function (label, fn, cls = '') {
  const b = ST.el('button.btn' + cls, { type: 'button' }, label);
  b.onclick = async () => { if (b.disabled) return; b.disabled = true; b.textContent = 'Working…'; try { await fn(b); } catch (e) { ST.toast(e.message, 'error'); } b.disabled = false; b.textContent = label; };
  return b;
};
// a form with a save line; warns before leaving with unsaved changes
ST.dirty = false;
window.addEventListener('beforeunload', e => { if (ST.dirty) { e.preventDefault(); e.returnValue = ''; } });
ST.form = function (fields, save, label = 'Save') {
  const line = ST.el('p.save', { role: 'status' }), btn = ST.el('button.btn.primary', { type: 'submit' }, label);
  return ST.el('form', { noValidate: true, oninput: () => { ST.dirty = true; line.className = 'save'; line.textContent = 'Not saved yet'; }, onsubmit: async e => {
    e.preventDefault(); if (btn.disabled) return;
    btn.disabled = true; line.className = 'save'; line.textContent = 'Saving…';
    try { const m = await save(); ST.dirty = false; line.textContent = m || 'Saved'; }
    catch (x) { line.className = 'err'; line.textContent = (label.startsWith('Sign in') ? '' : 'Not saved: ') + x.message; }
    btn.disabled = false;
  } }, fields, ST.el('div.row', btn, line));
};
