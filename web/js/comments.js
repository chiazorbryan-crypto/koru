// Comments on a chapter of Koru's own works (koru-api/src/comments.js). In the reader: key C opens them in a side panel; with the
// Next chapter button style they show by themselves under the end of the chapter; otherwise "Comments (N)" at the end opens the panel, with
// the newest first. Anyone can read them; writing needs a Koru account with a name. You can reply, edit yours for 15 minutes,
// delete yours, and report or block someone. The work's creator and the Koru team can remove any comment on it.
'use strict';
(function () {
  const { el, icon } = K, T = () => K.together, base = () => K.koruSource.base() + '/v1';
  const signedIn = () => !!T()?.signedIn?.();
  const WORK = 'work';   // the series' own comments (koru-api/src/comments.js), not a chapter's
  async function call(path, { method = 'GET', body } = {}) {
    if (signedIn() && method !== 'GET') return T().api(path, { method, body });   // the same sign-in as Chat
    const tok = signedIn() ? T().cfg().token : null;
    const r = await fetch(base() + path, { method, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined, credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => null);
    if (!r) throw new Error('Couldn\'t reach Koru. Check your connection.');
    const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'That didn\'t work (' + r.status + ')'), { status: r.status }); return j;
  }
  const ago = t => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min' : s < 86400 ? Math.round(s / 3600) + ' h' : s < 30 * 86400 ? Math.round(s / 86400) + ' d' : new Date(t).toLocaleDateString(); };
  const face = u => { const f = el('span.cm-face', (u.name || '?').trim()[0]?.toUpperCase() || '?'); if (u.avatar) { const i = el('img', { alt: '', src: u.avatar, referrerPolicy: 'no-referrer', onload: () => f.classList.add('has'), onerror: () => i.remove() }); f.append(i); } return f; };

  // the button at the end of a chapter; its number comes in by itself
  function button(work, chapter) {
    const n = el('span'), b = el('button.btn.cm-open', { type: 'button', onclick: () => panel(work, chapter, x => { n.textContent = x ? ` (${x})` : ''; }, true) }, icon('chat'), 'Comments', n);
    call(`/comments/${work}/${chapter}`).then(j => { n.textContent = j.total ? ` (${j.total})` : ''; }).catch(() => {});
    return b;
  }

  // the side panel (the button at the end, or key C in the reader). both: a switch between this chapter's comments and the series'
  function panel(work, chapter, onCount, both) {
    document.querySelector('.cm-veil')?.remove();
    const side = el('aside.cm-panel.glass', { role: 'dialog', 'aria-label': 'Comments' });
    const veil = el('div.cm-veil', { onclick: e => { if (e.target === veil) close(); } }, side);
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    function close() { veil.remove(); document.removeEventListener('keydown', esc, true); }
    document.addEventListener('keydown', esc, true); document.body.append(veil);
    const show = ch => {
      side.replaceChildren();
      const seg = both && chapter !== WORK ? el('div.seg.cm-seg', el('button' + (ch === chapter ? '.on' : ''), { type: 'button', onclick: () => ch !== chapter && show(chapter) }, 'This chapter'),
        el('button' + (ch === WORK ? '.on' : ''), { type: 'button', onclick: () => ch !== WORK && show(WORK) }, 'Whole series')) : null;
      fill(side, work, ch, ch === chapter ? onCount : null, close, seg);
    };
    show(chapter);
  }
  // right under the end of a chapter (the reader's Next chapter button style)
  function inline(work, chapter) {
    const sec = el('section.cm-inline', { 'aria-label': 'Comments' });
    fill(sec, work, chapter, null, null);
    return sec;
  }
  function fill(host, work, chapter, onCount, close, extra) {
    const list = el('div.cm-list', el('div.spinner')), more = el('div.cm-more'), compose = el('div.cm-compose'), head = el('h3', { text: 'Comments' });
    host.append(el('div.cm-head', head, close ? el('button.btn.icon.small', { type: 'button', title: 'Close', 'aria-label': 'Close', onclick: () => close() }, icon('x')) : null), extra || '', compose, list, more);
    let total = 0, replyTo = null, oldest = 0;
    const setTotal = x => { total = x; head.textContent = x ? `Comments (${x})` : 'Comments'; onCount?.(x); };

    function drawCompose() {
      if (!signedIn()) { compose.replaceChildren(el('p.muted', { text: 'Sign in to write a comment. Reading them is open to everyone.' }), el('button.btn.small', { type: 'button', onclick: () => { close?.(); K.closeReader?.(); location.hash = '#/settings'; } }, icon('users'), 'Sign in')); return; }
      const box = el('textarea.txt', { rows: 3, maxLength: 1000, placeholder: replyTo ? `Reply to ${replyTo.user.name}…` : chapter === WORK ? 'Say something about this series…' : 'Say something about this chapter…', 'aria-label': 'Your comment' }), msg = el('small.muted', { role: 'status' });
      const send = el('button.btn.primary.small', { type: 'button' }, icon('send'), 'Post');
      send.onclick = async () => {
        if (send.disabled) return; const t = box.value.trim(); if (!t) { box.focus(); return; }
        send.disabled = true; msg.textContent = '';
        try { const j = await call('/comments', { method: 'POST', body: { work, chapter, body: t, replyTo: replyTo?.id } }); replyTo = null; drawCompose(); list.prepend(item(j.comment)); list.querySelector('.cm-none')?.remove(); setTotal(total + 1); }
        catch (e) { msg.textContent = e.message; }
        send.disabled = false;
      };
      box.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send.click(); e.stopPropagation(); });   // the reader's keys don't fire while typing
      compose.replaceChildren(...(replyTo ? [el('div.cm-replying', el('small.muted', { text: 'Replying to ' + replyTo.user.name }), el('button.btn.small', { type: 'button', onclick: () => { replyTo = null; drawCompose(); } }, 'Cancel'))] : []), box, el('div.cm-row', msg, send));
      if (replyTo) box.focus();
    }
    const byId = new Map();
    function item(c) {
      byId.set(c.id, c);
      const body = el('div.cm-body', { text: c.body }), parent = c.replyTo ? byId.get(c.replyTo) : null;
      const acts = el('div.cm-acts',
        signedIn() && !c.mine ? el('button.cm-act', { type: 'button', onclick: () => { replyTo = c; drawCompose(); } }, 'Reply') : null,
        c.canEdit ? el('button.cm-act', { type: 'button', onclick: () => edit(c, body) }, 'Edit') : null,
        c.canRemove ? el('button.cm-act', { type: 'button', onclick: async () => { if (!confirm(c.mine ? 'Delete your comment?' : 'Remove this comment? It\'s gone for everyone.')) return; try { await call('/comments/' + c.id, { method: 'DELETE' }); row.remove(); setTotal(Math.max(0, total - 1)); } catch (e) { K.toast(e.message, 'error'); } } }, c.mine ? 'Delete' : 'Remove') : null,
        signedIn() && !c.mine ? el('button.cm-act', { type: 'button', onclick: () => report(c, row) }, 'Report') : null,
        signedIn() && !c.mine && !c.creator ? el('button.cm-act', { type: 'button', onclick: async () => { if (!confirm(`Block ${c.user.name}? You won't see each other's comments or messages, and you stop being friends.`)) return; try { await T().api(`/users/${c.user.id}/block`, { method: 'POST' }); list.querySelectorAll(`[data-u="${c.user.id}"]`).forEach(x => x.remove()); K.toast(c.user.name + ' blocked'); } catch (e) { K.toast(e.message, 'error'); } } }, 'Block') : null);
      const row = el('div.cm-item', { 'data-u': String(c.user.id) }, face(c.user), el('div.cm-main',
        el('div.cm-meta', el('b', { text: c.user.name }), c.creator ? el('span.cm-tag', { text: 'Creator' }) : null, K.koinLook?.earned?.(c.user, 2) || null, el('small.muted', { text: ago(c.at) + (c.edited ? ' · edited' : '') })),
        parent ? el('small.muted.cm-re', { text: '↪ ' + parent.user.name + ': ' + parent.body.slice(0, 80) }) : null, body, acts));
      return row;
    }
    function edit(c, body) {
      const box = el('textarea.txt', { rows: 3, maxLength: 1000, value: c.body }), save = el('button.btn.small.primary', { type: 'button' }, 'Save'), keep = body.cloneNode(true);
      box.addEventListener('keydown', e => e.stopPropagation());
      save.onclick = async () => { try { const j = await call(`/comments/${c.id}/edit`, { method: 'POST', body: { body: box.value } }); c.body = j.body; keep.textContent = j.body; wrap.replaceWith(keep); } catch (e) { K.toast(e.message, 'error'); } };
      const wrap = el('div.cm-edit', box, el('div.cm-row', el('button.btn.small', { type: 'button', onclick: () => wrap.replaceWith(keep) }, 'Cancel'), save));
      body.replaceWith(wrap); box.focus();
    }
    function report(c, row) {
      const why = prompt(`Report ${c.user.name}'s comment to the Koru team. What's wrong with it?`); if (why == null) return;
      call(`/comments/${c.id}/report`, { method: 'POST', body: { reason: why.trim() } }).then(() => { K.toast('Thanks. The Koru team looks at it.', 'ok'); row.classList.add('cm-reported'); }, e => K.toast(e.message, 'error'));
    }
    async function load(first) {
      try {
        const j = await call(`/comments/${work}/${chapter}${oldest ? '?before=' + oldest : ''}`);
        if (first) { list.replaceChildren(); setTotal(j.total); }
        for (const c of [...j.comments].reverse()) byId.set(c.id, c);
        list.append(...j.comments.map(item)); oldest = j.comments.at(-1)?.id || oldest;
        if (first && !j.comments.length) list.replaceChildren(el('p.muted.cm-none', { text: 'No comments yet. Be the first.' }));
        more.replaceChildren(...(j.more ? [el('button.btn.small', { type: 'button', onclick: () => load(false) }, 'Older comments')] : []));
      } catch (e) { list.replaceChildren(el('p.muted', { text: e.message })); }
    }
    drawCompose(); load(true);
  }
  K.comments = { button, panel, inline, WORK };
})();
