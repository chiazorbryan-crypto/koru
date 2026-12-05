// Friends: find someone by username, send a request, and chat once they accept (the chat itself is together.js).
// Only where the server has friends (T.dms()).
'use strict';
(function () {
  const { el, icon } = K;
  const T = K.together;
  const order = { online: 0, idle: 1, dnd: 2, offline: 3 };
  let box = null, q = '', found = null, asked = 0, typeT = 0;

  // what's known about a friend right now: from their open chat, or its light connection
  function now(f) {
    const open = T.crew?.id === f.conv, l = T.live.get(f.conv) || {};
    const m = ((open ? T.members : l.members) || []).find(x => x.id === f.id);
    const lastMsg = open ? [...T.msgs].reverse().find(x => x.id && !x.deleted) : l.last;
    return { presence: m?.presence || 'offline', custom: m?.custom ?? f.custom, reading: open ? T.rt[String(f.id)]?.pos || null : l.reading || null, doing: T.doing?.get(f.id) || null, last: lastMsg || null, unread: open ? !T.chatOpen() && T.unread() > 0 : !!l.unread, open };
  }

  async function act(path, method, body) {
    try { const j = await T.api(path, { method, body }); T.takeFriends(j); if (j.user) T.profileChanged(j.user.id); if (found) for (const p of found) if (p.id === j.user?.id) p.state = j.state; await T.refresh().catch(() => {}); paint(); return j; }
    catch (e) { K.toast(e.message, 'error'); T.refresh().catch(() => {}); return null; }
  }
  const add = async p => { const j = await act('/friends/requests', 'POST', { userId: p.id }); if (j) K.toast(j.state === 'friends' ? 'You and ' + p.name + ' are friends now' : 'Request sent to ' + p.name, 'ok'); return j; };
  const accept = async p => { const j = await act(`/friends/requests/${p.id}/accept`, 'POST'); if (j) K.toast('You and ' + p.name + ' are friends now', 'ok'); return j; };
  const decline = p => act(`/friends/requests/${p.id}/decline`, 'POST');
  const cancel = p => act(`/friends/requests/${p.id}`, 'DELETE');
  const stateOf = id => T.friends.some(f => f.id === id) ? 'friends' : T.incoming.some(f => f.id === id) ? 'incoming' : T.outgoing.some(f => f.id === id) ? 'outgoing' : 'none';
  async function chat(p) {
    let conv = T.friends.find(f => f.id === p.id)?.conv;
    if (!conv) { try { conv = (await T.api('/dms', { method: 'POST', body: { userId: p.id } })).id; await T.refresh(); } catch (e) { K.toast(e.message, 'error'); return; } }
    K.go('/chat/' + conv);
  }
  // a button that can't be tapped twice while it's working
  const btn = (cls, ic, label, fn) => { const b = el('button.btn.small' + cls, { type: 'button', onclick: async e => { e.stopPropagation(); b.disabled = true; await fn(); b.disabled = false; } }, icon(ic), label); return b; };
  function buttons(p, done) {
    const after = async x => { const j = await x; if (j) done?.(); };
    switch (stateOf(p.id)) {
      case 'friends': return [btn('.primary', 'chat', 'Message', async () => { done?.(); await chat(p); })];
      case 'incoming': return [btn('.primary', 'check', 'Accept', () => after(accept(p))), btn('', 'x', 'Decline', () => after(decline(p)))];
      case 'outgoing': return [btn('', 'x', 'Cancel request', () => after(cancel(p)))];
      default: return [btn('.primary', 'plus', 'Add friend', () => after(add(p)))];
    }
  }
  // on a profile card
  function actions(p) {
    const row = el('div.row.tg-factions');
    const paintIt = () => row.replaceChildren(...buttons(p, () => { if (stateOf(p.id) === 'friends') { document.querySelector('.tg-prof')?.remove(); } else paintIt(); }),
      el('button.btn.small.icon', { type: 'button', title: 'More', onclick: e => { e.stopPropagation(); menu(p, e.currentTarget); } }, icon('dots')));
    paintIt(); return row;
  }
  function menu(p, anchor, extra = []) {
    const item = (ic, label, fn, cls = '') => el('button.tg-mi' + cls, { onclick: () => { m.remove(); fn(); } }, icon(ic), el('span', { text: label }));
    const r = anchor.getBoundingClientRect();
    const m = el('div.menu.glass.tg-ctx',
      ...extra.map(x => item(...x)), extra.length ? el('hr') : null,
      item('users', 'View Profile', () => T.showProfile(p.id, { getBoundingClientRect: () => r })),
      el('hr'),
      stateOf(p.id) === 'friends' ? item('x', 'Remove Friend', async () => { if (!confirm('Remove ' + p.name + ' from your friends? You can both still read the chat, but not write in it.')) return; document.querySelector('.tg-prof')?.remove(); if (await act(`/friends/${p.id}`, 'DELETE')) { K.toast(p.name + ' removed'); T.route(); } }, '.danger') : null,
      item('chat', 'Report', () => { const why = el('textarea.txt', { rows: 4, maxLength: 500, placeholder: 'Say what ' + p.name + ' did' }), box = modal('Report ' + p.name, el('p.muted', { text: 'The Koru team reads this. ' + p.name + ' isn\'t told who sent it.' }), why, el('div.row', { style: { marginTop: '12px' } }, el('button.btn.primary', { onclick: async () => { if (why.value.trim().length < 5) { K.toast('Say what happened in a few words.', 'error'); return; } try { await T.api('/reports', { method: 'POST', body: { userId: p.id, reason: why.value.trim() } }); K.toast('Thanks. The Koru team looks at it.', 'ok'); box.close(); } catch (e) { K.toast(e.message, 'error'); } } }, 'Send'), el('button.btn', { onclick: () => box.close() }, 'Cancel'))); }),
      item('lock', 'Block', async () => { if (!confirm('Block ' + p.name + '? They can\'t find you, send you requests or message you, and you stop being friends.')) return; document.querySelector('.tg-prof')?.remove(); try { await T.api(`/users/${p.id}/block`, { method: 'POST' }); K.toast(p.name + ' blocked'); found = found?.filter(x => x.id !== p.id) || null; await T.refresh(); paint(); T.route(); } catch (e) { K.toast(e.message, 'error'); } }, '.danger'));
    T.placeMenu(m, r.right - 220, r.bottom + 6);
  }
  function modal(title, ...body) {
    const wrap = el('div.tg-editp', { onclick: e => { if (e.target === wrap) close(); } }, el('div.tg-editbox.glass.tg-small', el('div.tg-edithead', el('h3', { text: title }), el('button.tg-x', { title: 'Close', onclick: () => close() }, icon('x'))), ...body));
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    function close() { wrap.remove(); document.removeEventListener('keydown', esc, true); wrap.onend?.(); }
    document.addEventListener('keydown', esc, true); document.body.append(wrap); wrap.close = close; return wrap;
  }
  async function blocked() {
    const list = el('div.tg-flist', el('small.muted', { text: 'Loading…' })); modal('Blocked people', list);
    const load = async () => {
      try { const j = await T.api('/me/blocks'); list.replaceChildren(...(j.blocks.length ? j.blocks.map(p => el('div.tg-frow', T.face({ ...p, presence: 'offline' }), el('div.tg-mtext', el('b', { text: p.name }), el('small', { text: '@' + p.login })), btn('', 'check', 'Unblock', async () => { try { await T.api(`/users/${p.id}/block`, { method: 'DELETE' }); await load(); } catch (e) { K.toast(e.message, 'error'); } }))) : [el('small.muted', { text: 'You haven\'t blocked anyone.' })])); }
      catch (e) { list.replaceChildren(el('small.muted', { text: e.message })); }
    };
    load();
  }
  // choose friends; answers the ones picked, or null
  function pick(title, { many, last, go } = {}) {
    return new Promise(res => {
      let old = []; try { old = last ? JSON.parse(localStorage.getItem(last) || '[]') : []; } catch {}
      const list = T.friends.filter(f => f.conv).map(f => ({ f, n: now(f) })).sort((a, b) => order[a.n.presence] - order[b.n.presence] || a.f.name.localeCompare(b.f.name));
      const sel = new Set(old.filter(id => list.some(x => x.f.id === id)));
      const ok = el('button.btn.primary', { onclick: () => { const out = list.filter(x => sel.has(x.f.id)).map(x => x.f); try { if (last) localStorage.setItem(last, JSON.stringify([...sel])); } catch {} answer = out; w.close(); } }, icon('check'), go || 'OK');
      const paintOk = () => { ok.disabled = !sel.size; };
      let answer = null;
      const w = modal(title, el('div.tg-flist', ...list.map(({ f, n }) => { const c = el('input', { type: many ? 'checkbox' : 'radio', name: 'tgpick', checked: sel.has(f.id), onchange: () => { if (!many) sel.clear(); if (c.checked) sel.add(f.id); else sel.delete(f.id); paintOk(); } }); return el('label.tg-frow', c, T.face({ ...f, presence: n.presence }, '', true), el('div.tg-mtext', el('b', { text: f.name }), el('small', { text: T.PRESENCE[n.presence] }))); })), el('div.row', { style: { marginTop: '12px' } }, ok));
      w.onend = () => res(answer); paintOk();
    });
  }

  // ---------- the list on the left ----------
  function row(p, sub, ...tail) { return el('div.tg-frow', { onclick: e => T.showProfile(p.id, e.currentTarget) }, T.face({ ...p, presence: 'offline' }), el('div.tg-mtext', el('b', { text: p.name }), el('small', { text: sub })), el('div.tg-fbtns', ...tail)); }
  function friendRow({ f, n }) {
    const sub = n.reading ? '📖 ' + n.reading.title : n.doing ? '📖 ' + n.doing.title + (n.doing.chapterName ? ' · ' + n.doing.chapterName : '') : n.last ? (n.last.user === T.meId() ? 'You: ' : '') + String(T.preview(n.last) || '').slice(0, 60) : n.custom || (n.presence === 'offline' ? '@' + f.login : T.PRESENCE[n.presence]);
    return el('div.tg-frow.tg-friend' + (n.open && document.querySelector('.tg-dm.open') ? '.cur' : '') + (n.unread ? '.new' : ''), { role: 'button', tabIndex: 0, dataset: { id: f.id }, onclick: () => chat(f), onkeydown: e => { if (e.key === 'Enter') chat(f); } },
      T.face({ ...f, presence: n.presence }, '', true), el('div.tg-mtext', el('b', { text: f.name }), el('small', { text: sub })), n.doing && !n.reading && n.presence !== 'offline' && T.askBtn ? T.askBtn(f, true) : null, n.unread ? el('i.tg-newdot', { title: 'New message' }) : null);
  }
  const head = (t, n) => el('small.tg-mhead', { text: t + (n ? ' — ' + n : '') });
  function list(side) {
    const input = el('input', { type: 'text', value: q, placeholder: 'Search a username', maxLength: 40, spellcheck: false, autocomplete: 'off', 'aria-label': 'Search a username', oninput: () => { q = input.value; clearTimeout(typeT); typeT = setTimeout(search, 350); if (q.trim().length < 2) { found = null; paint(); } }, onkeydown: e => { if (e.key === 'Enter') { clearTimeout(typeT); search(); } if (e.key === 'Escape') { input.value = q = ''; found = null; paint(); } } });
    const body = el('div.tg-flist');
    side.append(el('label.tg-fsearch', icon('search'), input), body);
    box = body; paint();
  }
  async function search() {
    const s = q.trim().replace(/^@/, ''); if (s.length < 2) { found = null; paint(); return; }
    const my = ++asked;
    try { const j = await T.api('/people?q=' + encodeURIComponent(s)); if (my !== asked || q.trim().replace(/^@/, '') !== s) return; found = j.people; }
    catch (e) { if (my === asked) K.toast(e.message, 'error'); return; }
    paint();
  }
  let soon = 0;
  function paint() { if (!soon) soon = requestAnimationFrame(() => { soon = 0; draw(); }); if (document.hidden) { cancelAnimationFrame(soon); soon = 0; draw(); } }
  function draw() {
    if (!box?.isConnected || !T.dms()) return;
    const out = [];
    if (found) {
      out.push(head('People', found.length));
      out.push(...(found.length ? found.map(p => row(p, '@' + p.login, ...buttons(p))) : [el('small.muted.tg-fnote', { text: 'Nobody in Koru has that username. Ask them to sign in to Koru first, then search again.' })]));
    } else {
      if (T.incoming.length) out.push(head('Friend requests', T.incoming.length), ...T.incoming.map(p => row(p, '@' + p.login, ...buttons(p))));
      if (T.outgoing.length) out.push(head('Waiting for them', T.outgoing.length), ...T.outgoing.map(p => row(p, '@' + p.login, ...buttons(p))));
      const fr = T.friends.map(f => ({ f, n: now(f) })).sort((a, b) => (b.n.last?.at || b.f.since || 0) - (a.n.last?.at || a.f.since || 0));
      out.push(head('Friends', fr.length), ...(fr.length ? fr.map(friendRow) : [el('small.muted.tg-fnote', { text: 'No friends yet. Search their username above.' })]));
      const groups = (T.crews || []).filter(c => c.kind === 'crew');
      if (groups.length) out.push(head('Groups', groups.length), ...groups.map(c => el('div.tg-frow.tg-friend' + (T.crew?.id === c.id && document.querySelector('.tg-dm.open') ? '.cur' : ''), { role: 'button', tabIndex: 0, onclick: () => K.go('/chat/' + c.id), onkeydown: e => { if (e.key === 'Enter') K.go('/chat/' + c.id); } }, el('span.tg-face', icon('users')), el('div.tg-mtext', el('b', { text: c.name }), el('small', { text: (c.members?.length || 0) + ' people' })))));
      out.push(el('div.tg-fnote', el('small.muted', { text: 'Your username' }), el('div.row', { style: { alignItems: 'center' } }, el('code.tg-login', { text: T.me()?.login || '' }), el('button.btn.small', { onclick: () => navigator.clipboard?.writeText(T.me()?.login || '').then(() => K.toast('Copied', 'ok'), () => {}) }, icon('copy'), 'Copy'))));
    }
    const top = box.scrollTop; box.replaceChildren(...out); box.scrollTop = top;
  }

  K.friends = { list, paint, actions, menu, pick, blocked };
})();
