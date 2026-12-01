// Koru Studio: the server connection, uploads and forms. Plain JavaScript, no build step (like the Reader).
'use strict';
const ST = window.ST = {};
ST.el = K.el;   // the Reader's helpers (reader/js/core.js)
const store = ST.store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
// Koru's server. A different one can be used on this computer, for tests (?api=http://127.0.0.1:..., or the app's --test-api).
ST.LIVE = 'https://koru-api.koru-app.workers.dev'; ST.TEST = 'https://koru-api-dev.koru-app.workers.dev';   // Studio moves to LIVE only when the owner approves the launch
ST.SITE = 'https://koru-reader.github.io/';
const inApp = ST.inApp = location.protocol === 'korustudio:', dev = inApp || /^(localhost|127\.0\.0\.1)$/.test(location.hostname), ask = new URLSearchParams(location.search).get('api');
ST.server = dev && /^http:\/\/127\.0\.0\.1:\d+$/.test(ask || '') ? ask : ST.TEST;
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
  return j;
};
ST.get = p => ST.api('/studio' + p);
ST.post = (p, body = {}) => ST.api('/studio' + p, { method: 'POST', body });
// upload one picture, with progress; a dropped connection is tried again, a refusal isn't
ST.upload = async function (path, file, onProgress = () => {}) {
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
ST.img = function (id, alt = '', from = 'files') {
  const box = ST.el('img', { alt });
  const got = pics.has(id) ? Promise.resolve(pics.get(id)) : fetch(ST.server + '/v1/studio/' + from + '/' + id, { headers: { Authorization: 'Bearer ' + ST.token() } }).then(r => r.ok ? r.blob() : Promise.reject(new Error('no'))).then(b => { const u = URL.createObjectURL(b); pics.set(id, u); return u; });
  got.then(u => { box.src = u; }, () => { box.replaceWith('Couldn\'t load'); });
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
