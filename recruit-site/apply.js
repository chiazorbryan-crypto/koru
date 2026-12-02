// The application form. It shows itself only while the server says applications are open.
'use strict';
(() => {
  const $ = s => document.querySelector(s), ask = new URLSearchParams(location.search).get('api');
  // a server on this computer can be used for tests
  const API = /^(127\.0\.0\.1|localhost)$/.test(location.hostname) && /^http:\/\/127\.0\.0\.1:\d+$/.test(ask || '') ? ask : 'https://koru-api.koru-app.workers.dev';
  const LABEL = { submitted: 'Submitted', under_review: 'Under review', assessment: 'Assessment requested', interview: 'Interview requested', accepted: 'Accepted', waitlisted: 'Waitlisted', rejected: 'Not this time', withdrawn: 'Withdrawn' };
  const KIND = { question: 'We asked', assessment: 'A task for you', answer: 'You answered' };
  let terms = '';
  async function call(p, body) {
    let r; try { r = await fetch(API + '/v1/recruit' + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); } catch { throw new Error('Couldn\'t reach the server. Check your connection and try again.'); }
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again later.'); return j;
  }
  const el = (t, text, cls) => { const n = document.createElement(t); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
  const busy = async (form, fn) => { const b = form.querySelector('[type=submit]'), say = form.querySelector('.say'); if (b.disabled) return; b.disabled = true; say.textContent = ''; try { await fn(); } catch (e) { say.textContent = e.message; } b.disabled = false; };

  call('').then(d => {
    terms = d.terms; $('#state').textContent = d.open ? 'Applications are open.' : 'Applications aren\'t open right now.'; $('#form').hidden = !d.open; $('#check').hidden = !d.open;
    const sel = $('#form').position; sel.append(new Option('Pick one', '')); for (const [k, v] of Object.entries(d.positions)) sel.append(new Option(v, k));
  }, () => { $('#state').textContent = 'Applications aren\'t open right now.'; $('#check').hidden = true; });

  $('#form').addEventListener('submit', e => { e.preventDefault(); const f = e.target; busy(f, async () => {
    const b = { terms }; for (const i of f.elements) if (i.name) b[i.name] = i.type === 'checkbox' ? i.checked : i.value.trim();
    b.hours = Number(b.hours); const r = await call('/apply', b);
    $('#r-id').textContent = r.id; $('#r-code').textContent = r.code; f.hidden = true; $('#done').hidden = false; $('#look').id.value = ''; $('#done').scrollIntoView({ block: 'center' }); f.reset();
  }); });

  let key = null;
  function show(d) {
    const box = $('#mine'); box.hidden = false; box.replaceChildren(el('h3', LABEL[d.status] || d.status), el('p', d.status === 'accepted' && d.given ? 'For: ' + d.given + '. Someone from the team will send you a Team ID privately.' : 'You applied for: ' + d.position, 'mu'));
    if (d.status === 'accepted') { const g = el('ol', null, 'steps'); for (const t of ['Download Koru Studio from the Studio page of this site.', 'Open it and choose Sign in with Team ID.', 'Paste the Team ID you were sent, within 7 days. After that it stops working and you would have to ask for a new one.']) g.append(el('li', t)); box.append(el('b', 'When you get your Team ID'), g); }
    const list = el('ol', null, 'events'); for (const x of d.events) { const li = el('li'); li.append(el('b', x.kind === 'status' ? LABEL[x.text] || x.text : KIND[x.kind] || ''), el('small', new Date(x.at).toLocaleDateString())); if (x.kind !== 'status') li.append(el('p', x.text)); list.append(li); } box.append(list);
    const open = ['submitted', 'under_review', 'assessment', 'interview', 'waitlisted'].includes(d.status), say = el('p', '', 'say'); say.setAttribute('role', 'alert');
    if (open && d.events.some(x => x.kind === 'question' || x.kind === 'assessment')) { const t = el('textarea'); t.rows = 4; t.maxLength = 3000; t.setAttribute('aria-label', 'Your answer'); const b = el('button', 'Send answer', 'btn'); b.onclick = async () => { b.disabled = true; try { show(await call('/answer', { ...key, text: t.value })); } catch (e) { say.textContent = e.message; b.disabled = false; } }; box.append(t, b); }
    if (open || d.status === 'accepted') { const b = el('button', 'Withdraw my application', 'btn'); let sure = false; b.onclick = async () => { if (!sure) { sure = true; b.textContent = 'Really withdraw? It can\'t be undone'; return; } b.disabled = true; try { show(await call('/withdraw', key)); } catch (e) { say.textContent = e.message; b.disabled = false; } }; box.append(b); }
    box.append(say);
  }
  $('#look').addEventListener('submit', e => { e.preventDefault(); const f = e.target; busy(f, async () => { key = { id: f.elements.id.value.trim(), code: f.elements.code.value.trim() }; show(await call('/status', key)); }); });
})();
