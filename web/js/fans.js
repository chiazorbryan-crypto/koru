// Likes with a count, creator pages and subscribing.
// The count is how many people like a series in Koru (koru-api/src/fans.js). Koru sends a random code it made on this device and
// keeps here: not your account, not what you read. For series from other sources only a scrambled code of the series is sent.
// With incognito on, nothing is sent or asked.
'use strict';
(function () {
  const { el, icon } = K, S = () => K.data.settings, base = () => K.koruSource.base() + '/v1/catalogue';
  const off = () => !!K.incognito?.();
  function code() {
    if (!/^[0-9a-f]{32}$/.test(S().koruFan || '')) { S().koruFan = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); K.save('settings'); }
    return S().koruFan;
  }
  const ask = async (path, body) => {
    const r = await fetch(base() + path, { ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, reader: code() }) } : {}), cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => { throw new Error('No connection.'); });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'That didn\'t work (' + r.status + ')'), { status: r.status }); return j;
  };
  // what a series is called on the server: Koru's own by their id, others by a code nobody can read back
  const names = new Map();
  async function target(provider, slug) {
    if (provider === 'koru') return slug;
    const k = provider + '|' + slug; if (names.has(k)) return names.get(k);
    if (!crypto.subtle) return null;
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)))].map(b => b.toString(16).padStart(2, '0')).join(''), t = 'x' + h.slice(0, 15); names.set(k, t); return t;
  }
  const short = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(n);
  const people = (n, one, many) => `${short(n)} ${n === 1 ? one : many}`;

  // ---------- the like button on a series ----------
  // the heart of it stays Koru's own Liked list; the server is told afterwards, and again later if that didn't work
  function like(btn, s, key) {
    const out = el('span.likes', { hidden: true }); btn.append(out); let n = null, busy = false, again = false;
    const on = () => !!K.data.liked[key], sent = () => (S().koruLikes ||= {}), paint = () => { out.hidden = !n; out.textContent = n ? short(n) : ''; btn.classList.toggle('icon', !n); btn.title = n ? `Like · ${people(n, 'reader likes', 'readers like')} this` : 'Like'; btn.setAttribute('aria-label', btn.title); btn.setAttribute('aria-pressed', String(on())); };
    const set = total => { n = total; paint(); };
    async function push() {
      if (off()) return; if (busy) { again = true; return; } busy = true;
      try { const t = await target(s.provider, s.slug); do { again = false; if (t && !!sent()[key] !== on()) { const want = on(), r = await ask('/like', { target: t, on: want }); if (want) sent()[key] = 1; else delete sent()[key]; K.save('settings'); set(r.total); } } while (again); }
      catch (e) { if (e.status === 429) K.toast(e.message, 'error'); } finally { busy = false; }
    }
    btn.addEventListener('click', () => setTimeout(() => { if (n != null && !off() && !!sent()[key] !== on()) set(Math.max(0, n + (on() ? 1 : -1))); paint(); push(); }, 0));
    paint();
    if (!off()) (async () => { try { const t = await target(s.provider, s.slug); if (!t) return; set(s.provider === 'koru' ? (await ask('/' + t)).likes || 0 : (await ask('/likes/' + t)).likes); } catch {} push(); })();
  }

  // ---------- reporting a work or a creator's page ----------
  const WRONG = [['stolen', 'Stolen art or story'], ['illegal', 'Illegal content'], ['rating', 'Wrong age rating'], ['abuse', 'Hate or harassment'], ['other', 'Something else']];
  function report(target, title) {
    const kind = el('select.txt', { 'aria-label': 'What\'s wrong' }, WRONG.map(([v, t]) => el('option', { value: v, text: t }))), text = el('textarea.txt', { rows: 4, maxLength: 1000, placeholder: 'Say what\'s wrong, and where you saw it', 'aria-label': 'Say what\'s wrong' }), contact = el('input.txt', { type: 'text', maxLength: 120, placeholder: 'Email, if you own the work (optional)', 'aria-label': 'How the Koru team can reach you' });
    const go = el('button.btn.primary', { type: 'button', onclick: async () => { if (text.value.trim().length < 5) { K.toast('Say what\'s wrong in a few words.', 'error'); return; } go.disabled = true; try { const r = await ask('/report', { target, kind: kind.value, text: text.value.trim(), contact: contact.value.trim() || undefined }); K.toast(r.again ? 'You already reported this. The Koru team has it.' : 'Thanks. The Koru team looks at it.', 'ok'); close(); } catch (e) { K.toast(e.message, 'error'); go.disabled = false; } } }, 'Send');
    const wrap = el('div.tg-editp.rep-box', { onclick: e => { if (e.target === wrap) close(); } }, el('div.tg-editbox.glass.tg-small', { role: 'dialog', 'aria-label': 'Report ' + title }, el('div.tg-edithead', el('h3', { text: 'Report' }), el('button.tg-x', { type: 'button', title: 'Close', onclick: () => close() }, icon('x'))), el('p.muted', { text: title }), el('div.rep-f', kind, text, contact), el('p.muted.rep-n', { text: 'Sent to the Koru team without your account. Your email is only used to answer you, and is deleted when the report is closed.' }), el('div.row', go, el('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'))));
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }; function close() { wrap.remove(); document.removeEventListener('keydown', esc, true); } document.addEventListener('keydown', esc, true); document.body.append(wrap); kind.focus();
  }
  const flag = (target, title) => el('button.linkb.repb', { type: 'button', onclick: () => off() ? K.toast('Turn incognito off to report something.') : report(target, title) }, 'Report');

  // ---------- who made it ----------
  function author(s) { return s.maker ? el('div.muted.makers', el('a.maker', { href: '#/creator/' + s.maker, title: 'See the creator' }, icon('users'), s.makerName || 'Creator'), s.people?.length ? ' · ' + s.people.join(' · ') : '', ' · ', flag(s.slug, s.title)) : null; }

  // ---------- subscribing ----------
  const list = () => (S().koruSubs ||= {}), works = c => Object.fromEntries((c.works || []).map(w => [w.id, w.latest ?? 0]));
  async function subscribe(c, on) {
    const r = await ask('/subscribe', { target: c.id, on });
    if (on) list()[c.id] = { name: c.name, avatar: c.avatar, at: Date.now(), works: works(c), fresh: 0 }; else delete list()[c.id];
    K.save('settings'); return r.total;
  }
  const face = (c, cls = '') => { const f = el('span.cface' + cls, (c.name || '?').trim()[0]?.toUpperCase() || '?'); if (c.avatar) { const i = el('img', { alt: '', src: c.avatar, onload: () => f.classList.add('has'), onerror: () => i.remove() }); f.append(i); } return f; };

  // ---------- the creator's page ----------
  K.views.creator = async function (root, r, alive) {
    const id = r.parts[0]; if (!/^[a-z0-9]{12}$/.test(id || '')) throw new Error('There\'s no such creator.');
    root.append(el('div.spinner'));
    let c; try { c = await ask('/creators/' + id); } catch (e) { if (e.status === 404) { if (alive()) root.replaceChildren(el('button.btn.backb', { onclick: () => K.back() }, icon('back'), 'Back'), el('div.empty', K.fox(), el('h3', { text: 'This creator isn\'t here any more' }), el('p', { text: 'They have no published works right now.' }))); return; } throw e; }
    if (!alive()) return;
    const mine = list()[id]; if (mine) { Object.assign(mine, { name: c.name, avatar: c.avatar, works: works(c), fresh: 0 }); K.save('settings'); }
    let n = c.subscribers; const count = el('span'), btn = el('button.btn', { type: 'button' }), paint = () => { const on = !!list()[id]; count.textContent = people(n, 'subscriber', 'subscribers'); btn.classList.toggle('primary', !on); btn.setAttribute('aria-pressed', String(on)); btn.replaceChildren(icon(on ? 'check' : 'plus'), el('span', { text: on ? 'Subscribed' : 'Subscribe' })); };
    btn.onclick = async () => { const on = !list()[id]; btn.disabled = true; try { n = await subscribe(c, on); K.toast(on ? `Subscribed to ${c.name}. Koru tells you when they add something.` : `Unsubscribed from ${c.name}`, on ? 'ok' : 'info'); } catch (e) { K.toast(e.message, 'error'); } btn.disabled = false; paint(); }; paint();
    const links = (c.links || []).filter(u => /^https:\/\//.test(u)).map(u => { let host = u; try { host = new URL(u).hostname.replace(/^www\./, ''); } catch {} return el('button.chip', { type: 'button', title: u, onclick: () => K.api.post('/k/open-external', { url: u }).catch(() => {}) }, icon('external'), host); });
    root.replaceChildren(el('button.btn.backb', { title: 'Back (Alt+Left)', onclick: () => K.back() }, icon('back'), 'Back'),
      el('div.creator.glass' + (c.banner ? '.wide' : ''), c.banner ? el('div.cbanner', el('img', { alt: '', src: c.banner, onerror: e => e.target.parentNode.remove() })) : null, face(c, '.big'), el('div.cinfo', el('h1', el('span', { text: c.name }), c.verified && K.creators ? K.creators.tick() : null), el('div.muted.cstats', count, el('span', { text: people(c.works.length, 'work', 'works') }), el('span', { text: people(c.likes, 'like', 'likes') })), c.bio ? el('p.cbio', { text: c.bio }) : null, links.length ? el('div.row', links) : null, el('div.row', btn, flag(c.id, c.name)))),
      el('div.section', el('h2', { text: 'Works' })), el('div.grid', c.works.map((w, i) => K.card({ provider: 'koru', slug: w.id, title: w.title, cover: w.cover, status: '', latest: w.latest != null ? 'Chapter ' + w.latest : '' }, i, { sub: [w.latest != null ? 'Chapter ' + w.latest : '', w.likes ? people(w.likes, 'like', 'likes') : ''].filter(Boolean).join(' · ') }))));
  };

  // ---------- Explore: the creators you subscribed to ----------
  let seen = 0;
  function row() {
    if (Date.now() - seen > 10 * 60e3) { seen = Date.now(); setTimeout(check, 300); }   // opening Explore fetches their latest pictures too (at most every 10 minutes)
    const all = Object.entries(list()).sort((a, b) => (b[1].fresh || 0) - (a[1].fresh || 0) || a[1].name.localeCompare(b[1].name)); if (!all.length) return null;
    return el('div.csubs', el('div.muted', { text: 'Subscribed' }), el('div.crow', all.map(([id, c]) => el('a.csub', { href: '#/creator/' + id, title: c.fresh ? c.name + ' added something new' : c.name }, face(c), el('span', { text: c.name }), c.fresh ? el('i.dotb') : null))));
  }
  // new works and chapters from them: looked at after start, then every three hours
  let checking = false;
  async function check() {
    if (checking) return; checking = true; try { await checkNow(); } finally { checking = false; }
  }
  async function checkNow() {
    if (off() || document.visibilityState !== 'visible') return; const news = []; let looks = false;
    for (const [id, c] of Object.entries(list()).slice(0, 80)) {
      try { const d = await ask('/creators/' + id); if (!list()[id]) continue; const now = works(d), old = c.works || {}, fresh = (d.works || []).filter(w => !(w.id in old) || (w.latest ?? 0) > old[w.id]); if (fresh.length) { c.fresh = (c.fresh || 0) + fresh.length; news.push([c.name, fresh[0], !(fresh[0].id in old)]); } c.works = { ...old, ...now }; if (c.name !== d.name || c.avatar !== d.avatar) looks = true; c.name = d.name; c.avatar = d.avatar; }
      catch (e) { if (e.status !== 404) break; }
    }
    if (looks && !news.length) K.save('settings');   // a new picture or name shows without opening their page
    if (looks || news.length) for (const old of document.querySelectorAll('.csubs')) { const fresh = row(); if (fresh) old.replaceWith(fresh); }
    if (news.length) { K.save('settings'); const [name, w, isNew] = news[0]; K.toast(news.length > 1 ? `${news.length} creators you subscribed to added something` : isNew ? `${name} has a new work: ${w.title}` : `${name}: ${w.title}, chapter ${w.latest}`, 'ok'); }
  }
  K.fans = { like, author, row, check, start() { setTimeout(check, 9000); setInterval(check, 3 * 36e5); } };
})();
