// The creator's page as readers will see it: picture, banner, and following the chat profile.
'use strict';
(function () {
  const { el } = K, { get, post, act, toast } = ST, MAX = 14 * 1024 * 1024, KINDS = 'image/png,image/jpeg,image/webp,image/gif', SIZE = { avatar: [512, 512], banner: [1920, 640] };

  // ---------- pictures ----------
  // GIFs, and WebP or PNG pictures that move
  async function moves(f) {
    if (f.type === 'image/gif') return true; if (f.type !== 'image/webp' && f.type !== 'image/png') return false;
    const b = new Uint8Array(await f.slice(0, 4096).arrayBuffer()), want = f.type === 'image/webp' ? 'ANIM' : 'acTL'; let s = ''; for (const x of b) s += String.fromCharCode(x); return s.includes(want);
  }
  // a still picture is made as small as it needs to be; a moving one is kept as it is
  ST.fitPicture = async function (f, what) {
    if (!KINDS.split(',').includes(f.type)) throw new Error('Use a PNG, JPG, WebP or GIF picture.');
    if (await moves(f)) { if (f.size > MAX) throw new Error(`That moving picture is ${(f.size / 1048576).toFixed(1)} MB. It can be 14 MB.`); return f; }
    let bmp; try { bmp = await createImageBitmap(f); } catch { throw new Error('That picture can\'t be opened.'); }
    const [W, H] = SIZE[what], k = Math.min(1, Math.max(W / bmp.width, H / bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    // very long or wide ones are cut to their middle, so they stay small
    const cw = Math.min(w, W * 2), ch = Math.min(h, H * 2), c = document.createElement('canvas'); c.width = cw; c.height = ch; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, (cw - w) / 2, (ch - h) / 2, w, h); bmp.close();
    const out = await new Promise(r => c.toBlob(r, 'image/webp', .92)); if (!out) throw new Error('That picture can\'t be used.');
    return k === 1 && cw === w && ch === h && f.size <= out.size && f.size <= MAX ? f : out;
  };
  const again = r => { ST.me.profile = r.profile; ST.render(); };
  function picker(what, label) {
    const i = el('input', { type: 'file', accept: KINDS, hidden: true, onchange: async () => { const f = i.files[0]; i.value = ''; if (!f) return; b.disabled = true; b.textContent = 'Uploading…'; try { again(await ST.upload('/profile/' + what, await ST.fitPicture(f, what))); toast('Saved', 'ok'); } catch (e) { toast(e.message, 'error'); } b.disabled = false; b.textContent = label; } });
    const b = el('button.btn', { type: 'button', onclick: () => i.click() }, label); return [i, b];
  }

  // ---------- following the chat profile ----------
  const chat = ST.chat = { other: null };
  const pcCard = async () => { if (!ST.inApp) return null; try { const r = await fetch('/k/chat-profile'); return r.ok ? (await r.json()).card : null; } catch { return null; } };
  const own = c => c && (c.bio || c.banner || (c.avatar && !/^https:\/\/avatars\.githubusercontent\.com\//.test(c.avatar))) ? { ...c, server: ST.server } : null;   // only once something was set there
  // where it can come from: Koru Reader on this computer, or the same Koru account
  chat.find = async () => { const pc = await pcCard(); if (pc) return { card: pc, pc: true }; const c = own(ST.me?.card); return c ? { card: c, pc: false } : null; };
  async function picture(url, what) {
    let blob; if (ST.inApp) { const r = await fetch('/k/chat-picture', { method: 'POST', body: JSON.stringify({ url }) }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The picture from your chat profile didn\'t load.'); blob = await r.blob(); }
    else { const r = await fetch(url); if (!r.ok) throw new Error('The picture from your chat profile didn\'t load.'); blob = await r.blob(); }
    return ST.upload('/profile/' + what, await ST.fitPicture(blob, what));
  }
  // brings over what's different. Pictures first, so a dropped connection is simply tried again next time
  async function bring(card) {
    const p = ST.me.profile, was = p.chat?.id === card.id && p.chat.server === card.server ? p.chat : null, got = { avatar: was?.avatar || null, banner: was?.banner || null }; let failed = null, changed = !was;
    for (const k of ['avatar', 'banner']) {
      const want = card[k] || null; if (was && want === got[k] && !(want && !ST.me.profile[k])) continue;
      try { if (want) { await picture(want, k); changed = true; } else if (was ? got[k] : false) { await post(`/profile/${k}/remove`); changed = true; } got[k] = want; } catch (e) { failed = e; }
    }
    if (changed || card.name !== p.pen_name || card.bio !== p.bio) { const r = await post('/profile/chat', { on: true, from: { id: card.id, login: card.login, server: card.server }, name: card.name, bio: card.bio, ...got }); ST.me.profile = r.profile; changed = true; }
    if (failed) throw failed; return changed;
  }
  let busy = false, at = 0;
  chat.sync = async (now = false) => {
    const link = ST.me?.profile?.chat; if (!link || busy || (!now && Date.now() - at < 20000)) return; busy = true; at = Date.now();
    try {
      let card = await pcCard(); if (!card && link.server === ST.server) { const m = await get('/me'); ST.me.card = m.card; card = own(m.card); }
      chat.other = card && (card.id !== link.id || card.server !== link.server) ? card : null;
      if (!card || chat.other) return;
      if (await bring(card) && location.hash === '#/profile' && !ST.dirty) ST.render();
    } catch (e) { console.warn('chat profile:', e.message); } finally { busy = false; }
  };
  addEventListener('focus', () => chat.sync());

  // ---------- the panel on Profile ----------
  const SHOWN = { no: ['Not shown', ''], waiting: ['Waiting for the team', 'warn'], shown: ['Shown to readers', 'ok'], changed: ['Changes not shown yet', 'warn'] };
  ST.banner = (id, alt) => el('div.cbanner', ST.img(id, alt, 'avatars'));
  ST.shownPanel = async function (p) {
    const on = !!p.chat, src = on ? null : await chat.find(), who = c => c.name + (c.login && !/^google\./.test(c.login) ? ` (@${c.login})` : '');
    const follow = on
      ? el('div.cfollow', el('div.grow', el('b', { text: 'Follows your chat profile' }), el('p.muted', { text: chat.other ? `Koru Reader on this computer is signed in as ${who(chat.other)} now, so nothing is taken from it.` : 'Your name, picture, banner and bio come from Koru chat. Change them in Koru Reader, in Chat.' })), act('Update now', async () => { const before = ST.me.profile.updated; await chat.sync(true); toast(ST.me.profile.updated !== before ? 'Updated' : 'Nothing new', 'ok'); ST.render(); }), act('Stop following', async () => again(await post('/profile/chat', { on: false }))))
      : el('div.cfollow', el('div.grow', el('b', { text: 'Use my chat profile' }), el('p.muted', { text: src ? `Takes the name, picture, banner and bio of ${who(src.card)} from ${src.pc ? 'Koru Reader on this computer' : 'your Koru account'}, and keeps them the same.` : 'Open Koru Reader 1.8.1 or newer on this computer and sign in to Chat first.' })), src ? act('Use it', async () => { await bring(src.card); ST.render(); toast('It follows your chat profile now', 'ok'); }) : null);
    return [p.banner ? ST.banner(p.banner, 'Your banner') : null,
      el('div.acc-me', el('span.avatar.big', p.avatar ? ST.img(p.avatar, 'Your picture', 'avatars') : (p.pen_name || '?')[0].toUpperCase()), el('div.grow', el('h2', { text: 'Your creator page' }), el('p.muted', { text: 'Readers open it from your works: your pen name, picture, banner, bio, links and published works. The team looks at it before it shows, and again when you change it. It needs at least one published work.' })), ST.tag(SHOWN[p.shown])),
      follow,
      el('div.row', on ? null : [picker('avatar', p.avatar ? 'Change picture' : 'Add a picture'), p.avatar ? act('Remove picture', async () => again(await post('/profile/avatar/remove'))) : null, picker('banner', p.banner ? 'Change banner' : 'Add a banner'), p.banner ? act('Remove banner', async () => again(await post('/profile/banner/remove'))) : null],
        p.shown === 'no' || p.shown === 'changed' ? act(p.shown === 'changed' ? 'Show the changes' : 'Show it to readers', async () => { again(await post('/profile/show', { on: true })); toast('Sent to the team', 'ok'); }, '.primary') : null, p.shown !== 'no' ? ST.ui.sure('Hide it', async () => again(await post('/profile/show', { on: false }))) : null),
      on ? null : el('p.muted.fine', { text: 'GIFs and other moving pictures work too, up to 14 MB. Still pictures are made smaller by themselves. A wide banner looks best.' })];
  };
})();
