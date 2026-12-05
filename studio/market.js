// Koru Studio: Koru Market. Creators make themes, name effects, frames, badges and stickers; the team checks each one; they're sold
// for Koins in the Koin Shop (Reader and Studio). The creator gets 90% of every sale. The server checks everything again.
'use strict';
(function () {
  const { el, get, post, act, field, tag, when, toast } = ST, { head, link, val, area, select, sure } = ST.ui;
  const KINDS = { theme: 'Theme', name: 'Name effect', frame: 'Frame', badge: 'Badge', sticker: 'Sticker' };
  const ABOUT = {
    theme: 'A whole new look for Koru: every colour, the glass, glows, fonts, motion and a moving background. Make it something people want to pay for.',
    name: 'Your colours on someone\'s name in chat and on their profile.',
    frame: 'A picture around someone\'s profile picture. Use a square PNG with a see-through middle.',
    badge: 'A small picture next to someone\'s name in chat and on their profile. Use a square PNG.',
    sticker: 'A picture people send in chat. Use a square PNG, WebP or GIF (it can move).'
  };
  const STATUS = { draft: ['Draft', ''], review: ['With the team', 'warn'], listed: ['In the shop', 'ok'], rejected: ['Needs changes', 'bad'], removed: ['Removed', 'bad'] };
  const DEF = { name: { colors: ['#ff6fb1', '#8a5cff'], move: false } };   // a new theme starts from one of the theme studio's moods
  const fmt = n => Number(n || 0).toLocaleString();
  const me = () => ST.me?.user || {};

  // how an item looks, drawn with the Reader's own code (reader/js/koins.js), so it matches the shop and chat
  function preview(it, big) {
    const u = me(), d = it.data || {}, pv = it.preview || {};
    const colors = d.colors || pv.colors, look = { name: u.name, look: it.kind === 'frame' ? { frame: it.id || 'frame.mk-preview000', frameImg: it.pic } : it.kind === 'name' ? { name: it.id || 'name.mk-preview000', nameColors: colors, nameMove: d.move ?? pv.move } : it.kind === 'badge' ? { badge: it.id, badgeImg: it.pic } : {} };
    const box = el('div.k-pv.mk-pv' + (big === 'huge' ? '.huge' : big ? '.big' : ''));
    if (it.kind === 'theme' && d.v === 2) box.append(ST.themeStudio.thumb(d));   // a full theme: a little Koru in it (themestudio.js)
    else if (it.kind === 'theme') { const c = d.colors || {}; box.classList.add('theme'); box.append(el('i', { dataset: { fx: d.fx ?? pv.fx ?? '' }, style: { '--bg': c.bg || pv.bg || '#111', '--a': c.accent || pv.accent || '#888', '--b': c.accent2 || pv.accent2 || '#ccc' } })); }
    else if (it.kind === 'frame') box.append(it.pic ? el('span.k-face' + K.koinLook.face(look), { style: K.koinLook.vars(look) }, u.avatar ? el('img', { src: u.avatar, alt: '', referrerpolicy: 'no-referrer' }) : el('b', { text: (u.name || '?').charAt(0).toUpperCase() })) : el('span.muted', { text: 'Add the picture' }));
    else if (it.kind === 'name') box.append(el('b.k-nameprev' + K.koinLook.name(look), { style: K.koinLook.nameVars(look), text: u.name || 'Your name' }));
    else if (it.kind === 'sticker') box.append(it.pic ? el('img.k-sticker-big', { src: it.pic, alt: '' }) : el('span.muted', { text: 'Add the picture' }));
    else box.append(it.pic ? el('b.k-nameprev', { text: u.name || 'Your name' }, K.koinLook.badge(look)) : el('span.muted', { text: 'Add the picture' }), it.pic ? el('img.k-badge-big', { src: it.pic, alt: '' }) : null);
    return box;
  }

  // ---------- the creator's page ----------
  ST.pages.market = async (sub) => {
    const j = await get('/market');
    if (!j.creator) return [head('Market'), el('div.panel.glass.empty', el('h2', { text: 'Make your creator profile first' }), el('p.muted', { text: 'Market items are sold under your creator name.' }), link('#/profile', 'Creator profile', '.btn.primary'))];
    if (sub === 'new') return editor(null, j.rules);
    if (sub) { const it = j.items.find(x => x.id === sub); return it ? editor(it, j.rules) : [head('Market'), el('div.panel.glass.empty', el('p.muted', { text: 'That item isn\'t yours or was deleted.' }), link('#/market', 'Back to Market'))]; }
    const listed = j.items.filter(i => i.status === 'listed').length;
    return [head('Market', 'Make themes, name effects, frames, badges and stickers. The Koru team checks each one, then it\'s sold in the Koin Shop.'),
      el('div.panels',
        el('div.panel.glass.s3', el('p.muted', { text: 'In the shop' }), el('div.num', { text: String(listed) })),
        el('div.panel.glass.s3', el('p.muted', { text: 'Sales' }), el('div.num', { text: fmt(j.totals.sales) })),
        el('div.panel.glass.s6', el('p.muted', { text: 'Koins you got' }), el('div.num', { text: fmt(j.totals.koins) }), el('p.muted.fine', { text: `You get ${100 - j.rules.fee * 100}% of each price (Koru keeps ${j.rules.fee * 100}%). Koins a buyer paid for reach you as earned Koins (${fmt(j.totals.earned)} so far); free Koins reach you as free Koins. They're in your Koru Wallet, in Studio and the Reader.` })),
        el('div.panel.glass', el('div.row.mk-top', el('h2', { text: 'Your items' }), link('#/market/new', 'Make something', '.btn.primary')), j.items.length ? el('div.mk-list', j.items.map(card)) : el('p.muted', { text: 'Nothing yet. Make a theme, a name effect, a frame or a badge.' })),
        j.sales.length ? el('div.panel.glass', el('h2', { text: 'Latest sales' }), el('ul.list', j.sales.map(r => el('li', el('span.grow', { text: r.note || 'Sale' }), el('b', { text: '+' + fmt(r.amount) }), el('span.muted.fine', { text: when(r.at) }))))) : null)];
  };
  const card = it => el('a.mk-card.glass', { href: '#/market/' + it.id }, preview(it), el('div.mk-card-t', el('b', { text: it.name }), el('small.muted', { text: `${KINDS[it.kind]} · ${fmt(it.price)} Koins` + (it.sales ? ` · ${fmt(it.sales)} sold` : '') }), tag(STATUS[it.status]), it.note && ['rejected', 'removed'].includes(it.status) ? el('small.mk-note', { text: 'Team: ' + it.note }) : null));

  let pendingPic = null;   // a picture made in the badge or frame maker before the item was first saved
  function editor(it, rules) {
    if (pendingPic && it && pendingPic.kind === it.kind && !it.pic) {
      const p = pendingPic; pendingPic = null;
      ST.upload(`/market/${it.id}/pic`, p.file).then(() => { toast('Picture saved', 'ok'); ST.render(); }, er => toast(er.message, 'error'));
    }
    const fresh = !it, kindSel = select(Object.entries(KINDS), it?.kind || 'theme', { disabled: !fresh });
    const locked = it && ['review', 'removed'].includes(it.status), listedNow = it?.status === 'listed';
    const name = val(it?.name, { maxLength: 40, disabled: locked || listedNow }), about = area(it?.about, { maxLength: 160, rows: 2, disabled: locked });
    const price = el('input.txt', { type: 'number', min: rules.min, max: rules.max, step: 1, value: it?.price || 20, disabled: locked });
    let data = structuredClone(it?.data && Object.keys(it.data).length ? it.data : DEF[it?.kind || 'theme'] || {});
    const kind = () => kindSel.value, look = el('div.mk-look'), pvBox = el('div.mk-pvbox'), earn = el('small.muted'), mkEdit = el('div.mk-edit', look, pvBox);
    const draw = () => { if (kind() !== 'theme') pvBox.replaceChildren(preview({ ...(it || {}), kind: kind(), data, pic: it?.pic }, true)); const p = Number(price.value) || 0; earn.textContent = p ? `You get ${fmt(p - Math.round(p * rules.fee))} Koins per sale.` : ''; };
    const colour = (v, set) => el('input.mk-col', { type: 'color', value: v, disabled: locked || listedNow, oninput: e => { set(e.target.value); draw(); } });
    function paintLook() {
      const k = kind(); if (fresh && !data.colors && DEF[k]) data = structuredClone(DEF[k]); if (fresh && !DEF[k]) data = {};
      mkEdit.classList.toggle('theme', k === 'theme'); mkEdit.classList.toggle('maker', k === 'badge' || k === 'frame');
      if (k === 'theme') {   // the theme studio (themestudio.js); an older, simple theme opens as a full one
        if (data.v !== 2) data = data.colors ? ST.themeStudio.fromV1(data) : ST.themeStudio.fresh();
        const ts = ST.themeStudio(data, { locked: locked || listedNow, onChange: d => { data = d; ST.dirty = true; } });
        data = ts.data(); look.replaceChildren(ts.el);
      } else if (k === 'name') {
        const row = el('div.mk-cols'), paint = () => row.replaceChildren(...data.colors.map((c, i) => el('label.mk-c', colour(c, v => data.colors[i] = v), el('span', { text: 'Colour ' + (i + 1) }))),
          data.colors.length < 3 && !locked && !listedNow ? el('button.btn.small', { type: 'button', onclick: () => { data.colors.push('#ffffff'); paint(); draw(); } }, '+ Colour') : null,
          data.colors.length > 2 && !locked && !listedNow ? el('button.btn.small', { type: 'button', onclick: () => { data.colors.pop(); paint(); draw(); } }, '− Colour') : null);
        paint();
        look.replaceChildren(row, el('label.chk', el('input', { type: 'checkbox', checked: !!data.move, disabled: locked || listedNow, onchange: e => { data.move = e.target.checked; draw(); } }), el('span', { text: 'Colours move slowly' })));
      } else {
        const file = el('input', { type: 'file', accept: 'image/png,image/webp,image/gif', hidden: true, onchange: async e => {
          const f = e.target.files[0]; e.target.value = ''; if (!f) return;
          try { const r = await ST.upload(`/market/${it.id}/pic`, f); it = r.item; toast('Picture saved', 'ok'); draw(); } catch (er) { toast(er.message, 'error'); }
        } });
        // badges and frames can be made right here (makers.js); a new item is saved first, then the picture goes up
        const canPic = fresh || ['draft', 'rejected'].includes(it.status);
        const mk = (k === 'badge' || k === 'frame') && canPic ? ST.picMaker(k, { use: async f => {
          if (fresh) {
            if (!name.value.trim()) return toast('Give it a name first, then press Use this picture again.', 'error');
            pendingPic = { kind: k, file: f }; await save(); return;
          }
          const r = await ST.upload(`/market/${it.id}/pic`, f); it = r.item; ST.dirty = false; toast('Picture saved', 'ok'); draw();
        } }) : null;
        look.replaceChildren(mk ? mk.el : null, fresh ? (mk ? null : el('p.muted', { text: 'Save the draft first, then add the picture.' }))
          : el('div.row', file, el('button.btn', { type: 'button', disabled: !canPic, onclick: () => file.click() }, mk ? 'Or upload your own' : it.pic ? 'Change picture' : 'Add picture'),
            el('small.muted', { text: `Square, 32 to 1024 pixels, PNG, WebP or GIF, up to ${rules.pic[k] / 1024} KB.` + (k === 'frame' ? ' The middle should be see-through: the picture sits around the profile picture, a little bigger than it.' : '') })));
      }
      draw();
    }
    kindSel.onchange = () => { data = {}; paintLook(); hint.textContent = ABOUT[kind()]; };
    price.oninput = draw;
    const hint = el('p.muted', { text: ABOUT[it?.kind || 'theme'] });
    const save = async () => {
      const body = { about: about.value, price: Number(price.value) };
      if (!listedNow) Object.assign(body, { name: name.value, data });
      if (fresh) { const r = await post('/market', { kind: kind(), ...body }); ST.dirty = false; location.hash = '#/market/' + r.item.id; return 'Saved'; }
      it = (await post('/market/' + it.id, body)).item; ST.dirty = false; draw(); return 'Saved';
    };
    const step = (what, label, cls = '') => act(label, async () => { if (what !== 'delete' && !locked && it.status !== 'listed') await save(); const r = await post(`/market/${it.id}/${what}`); if (r.deleted) { location.hash = '#/market'; return; } toast({ submit: 'Sent to the Koru team', back: 'Back with you', unlist: 'Out of the shop. Buyers keep it.' }[what], 'ok'); ST.render(); }, cls);
    const actions = fresh ? [] : [
      ['draft', 'rejected'].includes(it.status) ? step('submit', 'Send to the team', '.primary') : null,
      it.status === 'review' ? step('back', 'Take it back') : null,
      it.status === 'listed' ? sure('Take out of the shop', async () => { await post(`/market/${it.id}/unlist`); toast('Out of the shop. Buyers keep it.', 'ok'); ST.render(); }) : null,
      ['draft', 'rejected'].includes(it.status) && !it.sales ? sure('Delete', async () => { await post(`/market/${it.id}/delete`); location.hash = '#/market'; }) : null
    ].filter(Boolean);
    paintLook();
    const form = ST.form([
      field('What it is', kindSel), hint,
      field('Name', name, listedNow ? 'A listed item keeps its name and look. Take it out of the shop to change them (the team checks it again).' : 'Up to 40 letters.'),
      field('About it', about, 'One line for the shop.'),
      field(`Price in Koins (${rules.min} to ${rules.max})`, price), earn,
      mkEdit
    ], save, fresh ? 'Save draft' : 'Save');
    if (locked) form.querySelector('button[type=submit]').disabled = true;
    return [head(fresh ? 'Make something' : it.name, fresh ? 'It stays a draft until you send it to the team.' : `${KINDS[it.kind]} · ${STATUS[it.status][0]}` + (it.sales ? ` · ${fmt(it.sales)} sold, ${fmt(it.earned)} Koins to you` : ''), link('#/market', 'Back')),
      it?.note && ['rejected', 'removed'].includes(it.status) ? el('div.panel.glass.mk-teamnote', el('b', { text: it.status === 'removed' ? 'The team removed it' : 'The team asked for changes' }), el('p', { text: it.note })) : null,
      it?.status === 'review' ? el('p.note', { text: 'The Koru team is checking it. Take it back to change anything.' }) : null,
      el('div.panel.glass', form, actions.length ? el('div.row.mk-acts', ...actions) : null)];
  }

  // ---------- the team: check items before they're sold ----------
  ST.teamMarket = async (status = 'review') => {
    const tabs = [['review', 'Waiting'], ['listed', 'In the shop'], ['rejected', 'Sent back'], ['removed', 'Removed']];
    const { items } = await get('/staff/market?status=' + status);
    const row = it => {
      const note = val('', { placeholder: 'Note for the creator (needed to send back or remove)', maxLength: 300 });
      const go = action => act({ approve: 'Approve', reject: 'Send back', remove: 'Remove' }[action], async () => { await post('/staff/market/' + it.id, { action, note: note.value }); toast({ approve: 'In the shop', reject: 'Sent back to the creator', remove: 'Removed from the shop and from profiles' }[action], 'ok'); ST.render(); }, action === 'approve' ? '.primary' : action === 'remove' ? '.bad' : '');
      return el('div.mk-rev.glass', preview(it, it.kind === 'theme' && it.data?.v === 2 ? 'huge' : true), el('div.mk-card-t', el('b', { text: it.name }), el('small.muted', { text: `${KINDS[it.kind]} by ${it.by.name} · ${fmt(it.price)} Koins` + (it.sales ? ` · ${fmt(it.sales)} sold` : '') }), it.about ? el('small', { text: it.about }) : null,
        it.pic ? el('a.fine', { href: it.pic, target: '_blank', rel: 'noopener' }, 'Open the picture') : null, it.note ? el('small.mk-note', { text: 'Note: ' + it.note }) : null,
        it.mineToo ? el('small.mk-note', { text: 'This is your own item.' }) : null,
        status === 'review' ? el('div.row', note) : status === 'listed' ? el('div.row', note) : null,
        el('div.row', status === 'review' ? [go('approve'), go('reject')] : null, status === 'listed' ? go('remove') : null)));
    };
    return el('div.panels',
      el('div.panel.glass', el('p.muted', { text: 'Check each item before it\'s sold: no copied or stolen art, no other brands, nothing that isn\'t fine for everyone. Removing a listed item takes it off everyone who shows it.' }),
        el('div.row', tabs.map(([k, t]) => el('a.btn.small' + (k === status ? '.on' : ''), { href: '#/staff/market/' + k }, t)))),
      el('div.panel.glass', items.length ? el('div.mk-list.rev', items.map(row)) : el('p.muted', { text: status === 'review' ? 'Nothing waiting.' : 'Nothing here.' })));
  };
})();
