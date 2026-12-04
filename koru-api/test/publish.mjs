// Tests for publishing and the public catalogue, with a synthetic comic drawn by this script (labelled SYNTHETIC TEST).
//   node test/publish.mjs                  local
//   node test/publish.mjs --remote <url>   against the TEST server; prints the id of the work it leaves published (--keep) or removes it
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import zlib from 'node:zlib'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = 8794, KEEP = process.argv.includes('--keep');
const i = process.argv.indexOf('--remote'), REMOTE = i > 0 ? process.argv[i + 1] : null, API = (REMOTE || `http://127.0.0.1:${PORT}`).replace(/\/+$/, '');
const KEY = REMOTE ? fs.readFileSync(path.join(os.homedir(), '.koru-secrets', 'test-login.key'), 'utf8').trim() : 'local-test-login-key-0123456789abcdef0123';
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(t, p, { method = 'GET', body, raw, type, headers = {} } = {}) { const r = await fetch(API + p, { method, headers: { 'Content-Type': type || 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; }
const run = 100000 + Date.now() % 700000; let n = 0;
const signIn = async roles => ({ ...(await api(null, '/v1/test/login', { method: 'POST', body: { login: 'tester' + (run + ++n), ...(roles ? { roles } : {}) }, headers: { 'X-Test-Key': KEY } })) });
const S = '/v1/studio', post = (u, p, body = {}) => api(u.token, S + p, { method: 'POST', body }), get = (u, p) => api(u.token, S + p), pub = p => api(null, '/v1/catalogue' + p + (p.includes('?') ? '&' : '?') + 'x=' + Math.random());
// a real picture: coloured panels with gutters (no art needed), as a PNG
const crcT = Array.from({ length: 256 }, (_, k) => { for (let j = 0; j < 8; j++) k = k & 1 ? 0xedb88320 ^ (k >>> 1) : k >>> 1; return k >>> 0; });
const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const h = Buffer.alloc(8); h.writeUInt32BE(d.length, 0); h.write(t, 4); const e = Buffer.alloc(4); e.writeUInt32BE(crc(Buffer.concat([Buffer.from(t), d])), 0); return Buffer.concat([h, d, e]); };
export function panelPng(w, h, rows, seed) {
  const px = Buffer.alloc((w * 3 + 1) * h, 255);
  for (let y = 0; y < h; y++) { px[y * (w * 3 + 1)] = 0; const r = Math.floor(y / (h / rows)), inY = (y % (h / rows)) > 10 && (y % (h / rows)) < h / rows - 10; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; if (inY && x > 14 && x < w - 14) { const k = (seed * 47 + r * 83) % 200; px[o] = 55 + k; px[o + 1] = 60 + (k * 3) % 190; px[o + 2] = 90 + (x * 120 / w | 0); } } }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('tEXt', Buffer.from('Comment\0SYNTHETIC TEST ARTWORK')), chunk('IDAT', zlib.deflateSync(px)), chunk('IEND', Buffer.alloc(0))]);
}

async function tests() {
  const a = await signIn(), rev = await signIn(['reviewer']), rig = await signIn(['rights']), pbl = await signIn(['publisher']), other = await signIn();
  await post(a, '/profile', { pen_name: 'Synthetic Creator', adult: true });
  const title = 'SYNTHETIC TEST ' + run, base = { title, format: 'manhwa', synopsis: 'A generated comic used for testing.', genres: 'test, fantasy', contributors: [{ name: 'Panel Bot', role: 'layouts' }] };
  const w = (await post(a, '/series', base)).series, id = w.id;
  const up = (q, seed) => api(a.token, `${S}/series/${id}/files?${q}`, { method: 'POST', raw: panelPng(400, 600, 3, seed), type: 'image/png' });
  const c1 = (await post(a, `/series/${id}/chapters`, { number: 1, title: 'Start' })).chapter;
  for (let k = 1; k <= 3; k++) await up('role=page&chapter=' + c1.id, k);
  const cover = (await up('role=cover', 9)).file;
  for (const k of ['ownership', 'publishing', 'distribution', 'hosting', 'display']) await post(a, `/series/${id}/rights`, { right_kind: k, holder: 'Synthetic Creator', basis: 'generated' });
  const doc = async () => { for (const r of (await get(rig, '/series/' + id)).rights) if (r.status === 'claimed') await post(rig, '/staff/rights/' + r.id, { status: 'documented', evidence: 'synthetic' }); };
  const accept = async () => { const s = (await post(a, `/series/${id}/submit`, { track: 'independent' })).submission; await post(rev, '/staff/submissions/' + s.id, { status: 'in_review' }); return post(rev, '/staff/submissions/' + s.id, { status: 'accepted' }); };
  ok('a draft isn\'t in the catalogue', (await pub('/' + id)).status === 404 && (await api(null, '/v1/catalogue/files/' + cover.id)).status === 404);
  ok('publishing before approval is refused', (await post(pbl, '/staff/publish/' + id)).status === 409);
  await doc(); ok('approved by a reviewer', (await accept()).submission?.status === 'accepted');
  ok('approved still isn\'t public', (await pub('/' + id)).status === 404);
  ok('a creator, a reviewer and rights staff can\'t publish', (await post(a, '/staff/publish/' + id)).status === 403 && (await post(rev, '/staff/publish/' + id)).status === 403 && (await post(rig, '/staff/publish/' + id)).status === 403);
  const noR = await post(pbl, '/staff/publish/' + id); ok('no audience rating: refused, with the reason', noR.status === 409 && /audience/.test(noR.error), noR);
  await post(a, '/series/' + id, { ...base, rating: 'everyone' }); await accept();
  ok('Koru Original needs a signed agreement', (await post(pbl, '/staff/publish/' + id, { label: 'originals' })).status === 409);
  ok('scheduled: not public yet', (await post(pbl, '/staff/publish/' + id, { publish_at: Date.now() + 36e5 })).ok && (await pub('/' + id)).status === 404 && (await get(a, '/series/' + id)).publication?.status === 'published');
  ok('publish now', (await post(pbl, '/staff/publish/' + id)).chapters === 1);
  const s = await pub('/' + id);
  ok('the catalogue has the right details', s.title === title && s.creator === 'Synthetic Creator' && s.synopsis === base.synopsis && s.genres === base.genres && s.contributors[0].name === 'Panel Bot' && s.label === 'Published independently through Koru' && s.chapters.length === 1, s);
  ok('it\'s in the list and in search', (await pub('?q=' + encodeURIComponent(title))).items?.some(x => x.id === id) && (await pub('?page=1')).items?.some(x => x.id === id));
  ok('search treats % as a letter', !(await pub('?q=%25%25')).items?.length);
  const pg = await pub(`/${id}/${c1.id}`); ok('a chapter gives its pages in order', pg.pages?.length === 3, pg);
  const img = await fetch(pg.pages[0].url); ok('a page opens without signing in', img.status === 200 && Buffer.from(await img.arrayBuffer()).equals(panelPng(400, 600, 3, 1)) && img.headers.get('content-type') === 'image/png');
  ok('no private details leak', !/reviewer|snapshot|owner|login|evidence|pitch/.test(JSON.stringify([s, pg])));
  ok('the creator is told', (await api(a.token, '/v1/notifications')).items?.some(x => JSON.stringify(x.data).includes('published')));
  // editing afterwards doesn't change what readers see
  await post(a, '/series/' + id, { ...base, title: 'CHANGED', rating: 'everyone' }); const cov2 = (await up('role=cover', 33)).file;
  const c2 = (await post(a, `/series/${id}/chapters`, { number: 2, title: 'More' })).chapter; const f2 = (await up('role=page&chapter=' + c2.id, 7)).file;
  const after = await pub('/' + id);
  ok('edits and new chapters wait for review', after.title === title && after.chapters.length === 1 && (await api(null, '/v1/catalogue/files/' + f2.id)).status === 404 && (await api(null, '/v1/catalogue/files/' + cov2.id)).status === 404);
  ok('the published cover still opens after a new one is uploaded', (await fetch(after.cover)).status === 200);
  ok('republishing before approval changes nothing', (await post(pbl, '/staff/publish/' + id)).chapters === 1);
  await accept(); await post(pbl, '/staff/publish/' + id); const s2 = await pub('/' + id);
  ok('a second chapter appears after approval', s2.chapters.length === 2 && s2.title === 'CHANGED' && s2.chapters[0].date === s.chapters[0].date && s2.latest === 2, s2);
  // pages out and moved, after publishing
  const F = async () => (await get(a, '/series/' + id)).files.filter(f => f.chapter_id === c1.id).map(f => f.id), f0 = await F();
  ok('someone else can\'t remove or move pages', (await post(other, `/series/${id}/files/${f0[0]}/remove`)).status === 404 && (await post(other, `/series/${id}/chapters/${c1.id}/clear`)).status === 404 && (await post(rev, `/series/${id}/files/${f0[0]}/remove`)).status === 404);
  await post(a, `/series/${id}/files/${f0[0]}/move`, { by: 1 }); ok('a page moves one place', (await F()).join() === [f0[1], f0[0], f0[2]].join(), await F());
  await post(a, `/series/${id}/files/${f0[0]}/move`, { by: 1 }); await post(a, `/series/${id}/files/${f0[0]}/move`, { by: 1 }); ok('the last page can\'t go further', (await F()).at(-1) === f0[0] && (await post(a, `/series/${id}/files/${f0[0]}/move`, { by: 5 })).status === 400);
  await post(a, `/series/${id}/files/${f0[1]}/remove`); ok('a removed page leaves the draft', (await F()).length === 2);
  ok('but readers still see the version that was approved', (await fetch(`${API}/v1/catalogue/files/${f0[1]}?x=9`)).status === 200 && (await pub(`/${id}/${c1.id}`)).pages.length === 3);
  ok('all pages of a chapter out', (await post(a, `/series/${id}/chapters/${c1.id}/clear`)).removed === 2 && (await F()).length === 0); for (let k = 11; k <= 13; k++) await up('role=page&chapter=' + c1.id, k);
  ok('its page opens now', (await fetch(`${API}/v1/catalogue/files/${f2.id}?x=1`)).status === 200);
  // pause, rights
  ok('pausing needs a reason', (await post(pbl, `/staff/publications/${id}/status`, { status: 'paused' })).status === 400);
  ok('others can\'t pause', (await post(other, `/staff/publications/${id}/status`, { status: 'paused', reason: 'x' })).status === 403);
  await post(pbl, `/staff/publications/${id}/status`, { status: 'paused', reason: 'test' });
  ok('paused: gone from details, chapters, files and list', (await pub('/' + id)).status === 404 && (await pub(`/${id}/${c1.id}`)).status === 404 && (await fetch(`${API}/v1/catalogue/files/${f2.id}?x=2`)).status === 404 && !(await pub('?q=CHANGED')).items?.some(x => x.id === id));
  await post(pbl, '/staff/publish/' + id); ok('put back', (await pub('/' + id)).status === 200);
  const rid = (await get(rig, '/series/' + id)).rights.find(r => r.right_kind === 'hosting').id;
  await post(rig, '/staff/rights/' + rid, { status: 'disputed', evidence: 'claim received' });
  ok('a disputed right takes it down by itself', (await pub('/' + id)).status === 404 && (await get(a, '/series/' + id)).publication?.status === 'paused');
  ok('and it can\'t be put back until it\'s settled', (await post(pbl, '/staff/publish/' + id)).status === 409);
  await post(rig, '/staff/rights/' + rid, { status: 'documented', evidence: 'settled' }); await post(pbl, '/staff/publish/' + id);
  ok('settled: back in the catalogue', (await pub('/' + id)).status === 200);
  { // a published work's new chapters go out without review, now or on a date (like Tapas)
    const n0 = (await pub('/' + id)).chapters.length;
    const c3 = (await post(a, `/series/${id}/chapters`, { number: 3, title: 'Third' })).chapter, c4 = (await post(a, `/series/${id}/chapters`, { number: 4 })).chapter;
    const p3 = (await up('role=page&chapter=' + c3.id, 41)).file;
    const rel = (c, b) => post(a, `/series/${id}/chapters/${c.id}/release`, b), unrel = c => post(a, `/series/${id}/chapters/${c.id}/unrelease`);
    ok('only the work\'s creator can put chapters out', (await post(rev, `/series/${id}/chapters/${c3.id}/release`)).status === 404);
    ok('a chapter needs its pages first', (await rel(c4)).status === 400);
    ok('a date over a year away is refused', (await rel(c3, { at: Date.now() + 400 * 864e5 })).status === 400);
    const sc = await rel(c3, { at: Date.now() + 36e5 });
    ok('scheduled: hidden from readers until its time', sc.ok && sc.at > Date.now() && (await pub('/' + id)).chapters.length === n0 && (await pub(`/${id}/${c3.id}`)).status === 404, sc);
    ok('Studio shows when it comes out', (await get(a, '/series/' + id)).live?.[c3.id] === sc.at);
    const now3 = await rel(c3); const s3 = await pub('/' + id);
    ok('Publish now: out at once, no review', now3.ok && s3.chapters.length === n0 + 1 && s3.chapters.at(-1).id === c3.id && s3.latest === 3, s3);
    const g3 = await pub(`/${id}/${c3.id}`); ok('its page opens for readers', g3.pages?.length === 1 && (await fetch(g3.pages[0].url)).status === 200, g3);
    await up('role=page&chapter=' + c3.id, 42);
    ok('a new page waits until Update for readers', (await pub(`/${id}/${c3.id}`)).pages.length === 1);
    const upd = await rel(c3); ok('Update for readers: the new page is out, the date stays', upd.at === now3.at && (await pub(`/${id}/${c3.id}`)).pages.length === 2, upd);
    await post(pbl, '/staff/publish/' + id); ok('the team publishing again keeps chapters that went out without review', (await pub('/' + id)).chapters.some(c => c.id === c3.id));
    ok('Take down: gone from readers', (await unrel(c3)).ok && !(await pub('/' + id)).chapters.some(c => c.id === c3.id) && (await pub(`/${id}/${c3.id}`)).status === 404 && (await fetch(g3.pages[0].url + '?x=7')).status === 404);
    await post(pbl, `/staff/publications/${id}/status`, { status: 'paused', reason: 'checking' });
    ok('while the team has it paused, chapters can\'t go out', (await rel(c3)).status === 409);
    await post(pbl, '/staff/publish/' + id);
  }
  const led = await signIn(['lead']); ok('what readers can see can\'t be deleted, nor its creator', (await post(led, '/staff/works/' + id + '/delete')).status === 409 && (await post(led, '/staff/creators/' + a.user.id + '/delete')).status === 409);
  ok('the catalogue is read only', (await api(null, '/v1/catalogue/' + id, { method: 'POST', body: {} })).status === 405 && (await api(null, '/v1/catalogue/' + id, { method: 'DELETE' })).status === 405);
  { // creator pages, likes and subscribers
    const fan = (what, target, on, reader, from = '1') => api(null, '/v1/catalogue/' + what, { method: 'POST', body: { target, on, reader }, headers: { 'X-Test-Key': KEY, 'X-Test-Reader': 'net' + run + from } }), R = k => k.toString(16).padStart(4, '0').repeat(8), rd = k => (run.toString(16) + R(k)).slice(0, 32);
    const w1 = await pub('/' + id), cid = w1.maker; ok('a work says who made it, and how many like it', /^[a-z0-9]{12}$/.test(cid || '') && w1.likes === 0, w1);
    let c = await pub('/creators/' + cid); ok('the creator has a page with their works', c.name === 'Synthetic Creator' && c.works.length === 1 && c.works[0].id === id && c.bio === '' && c.avatar === null && c.subscribers === 0, c);
    ok('it gives away no account', !/user_id|login|owner|adult|reviewer/.test(JSON.stringify(c)) && !JSON.stringify(c).includes(String(a.user.id)));
    await post(a, '/profile', { pen_name: 'Synthetic Creator', bio: 'I draw rectangles.', links: ['https://example.com/me'], adult: true });
    const badPic = await api(a.token, S + '/profile/avatar', { method: 'POST', raw: Buffer.from('not a picture'), type: 'image/png' }), pic = await api(a.token, S + '/profile/avatar', { method: 'POST', raw: panelPng(64, 64, 2, 5), type: 'image/png' });
    ok('a profile picture can be added, and only a real picture', badPic.status === 415 && /^[a-z2-9]{20}$/.test(pic.profile?.avatar || '') && pic.profile.shown === 'no', [badPic.status, pic]);
    c = await pub('/creators/' + cid); ok('nothing new shows before the team checked it', c.bio === '' && c.avatar === null && (await fetch(`${API}/v1/catalogue/avatars/${pic.profile.avatar}`)).status === 404);
    ok('others can\'t open the picture yet', (await fetch(`${API}${S}/avatars/${pic.profile.avatar}`, { headers: { Authorization: 'Bearer ' + other.token } })).status === 404 && (await fetch(`${API}${S}/avatars/${pic.profile.avatar}`, { headers: { Authorization: 'Bearer ' + a.token } })).status === 200);
    ok('asking for it to be shown', (await post(a, '/profile/show', { on: true })).profile?.shown === 'waiting');
    const seen = (await get(rev, '/staff/creators/' + a.user.id)).creator; ok('the team sees it', seen.shown === 'waiting' && seen.bio === 'I draw rectangles.' && seen.picture === pic.profile.avatar, seen);
    ok('a creator can\'t approve their own', (await post(a, `/staff/creators/${a.user.id}/profile`, { ok: true, updated: seen.updated })).status === 403 && (await post(pbl, `/staff/creators/${a.user.id}/profile`, { ok: true, updated: seen.updated })).status === 403);
    ok('only what was looked at can be approved', (await post(rev, `/staff/creators/${a.user.id}/profile`, { ok: true, updated: seen.updated - 1 })).status === 409);
    ok('the team shows it', (await post(rev, `/staff/creators/${a.user.id}/profile`, { ok: true, updated: seen.updated })).shown === 'shown');
    c = await pub('/creators/' + cid); ok('now readers see it', c.bio === 'I draw rectangles.' && c.links[0] === 'https://example.com/me' && (await fetch(c.avatar)).status === 200, c);
    { // banner, moving pictures, following the chat profile
      const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.from([1, 0, 1, 0, 128, 0, 0, 255, 0, 0, 0, 0, 255, 33, 249, 4, 0, 10, 0, 0, 0, 44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0, 59])]), up = (w, raw, type) => api(a.token, S + '/profile/' + w, { method: 'POST', raw, type });
      const g = await up('avatar', gif, 'image/gif'), bn = await up('banner', panelPng(120, 30, 2, 5), 'image/png'); ok('a GIF can be the picture, and there can be a banner', /^[a-z2-9]{20}$/.test(g.profile?.avatar || '') && /^[a-z2-9]{20}$/.test(bn.profile?.banner || '') && bn.profile.shown === 'changed', [g, bn]);
      ok('too big or not a picture is refused', (await up('banner', Buffer.alloc(14 * 1024 * 1024 + 1, 1), 'image/png')).status === 413 && (await up('banner', Buffer.from('<svg/>'), 'image/svg+xml')).status === 415 && (await up('avatar', gif, 'image/png')).status === 415);
      c = await pub('/creators/' + cid); ok('readers still see the checked picture, and no banner', c.banner === null && c.avatar.endsWith(pic.profile.avatar) && (await fetch(c.avatar)).status === 200 && (await fetch(`${API}/v1/catalogue/avatars/${bn.profile.banner}`)).status === 404, c);
      await post(a, '/profile/show', { on: true }); const s2 = (await get(rev, '/staff/creators/' + a.user.id)).creator; ok('the team sees the banner', s2.banner === bn.profile.banner && (await fetch(`${API}${S}/avatars/${s2.banner}`, { headers: { Authorization: 'Bearer ' + rev.token } })).status === 200, s2);
      await post(rev, `/staff/creators/${a.user.id}/profile`, { ok: true, updated: s2.updated }); c = await pub('/creators/' + cid); const gr = await fetch(c.avatar); ok('then readers see both, and the GIF is still a GIF', gr.headers.get('content-type') === 'image/gif' && (await gr.arrayBuffer()).byteLength === gif.length && (await fetch(c.banner)).status === 200, c); await new Promise(r => setTimeout(r, 400)); ok('the old picture is gone', (await fetch(`${API}${S}/avatars/${pic.profile.avatar}`, { headers: { Authorization: 'Bearer ' + a.token } })).status === 404);
      const meNow = await get(a, '/me'); ok('Studio knows the chat profile of the same account, with nothing private', meNow.card?.id === a.user.id && Object.keys(meNow.card).sort().join() === 'avatar,banner,bio,id,login,name', meNow.card);
      const from = { id: 4242, login: 'chatty', server: 'https://chat.example' }, f1 = await post(a, '/profile/chat', { on: true, from, name: 'Chat Name', bio: 'From chat.', avatar: 'https://chat.example/media/a', banner: null }); ok('it can follow the chat profile', f1.profile?.pen_name === 'Chat Name' && f1.profile.bio === 'From chat.' && f1.profile.chat?.id === 4242 && f1.profile.chat.avatar === 'https://chat.example/media/a' && f1.profile.shown === 'waiting', f1);
      c = await pub('/creators/' + cid); ok('the team checks that too first', c.name !== 'Chat Name' && c.bio === 'I draw rectangles.' && !JSON.stringify(c).includes('chatty'), c);
      const u1 = f1.profile.updated, f2 = await post(a, '/profile/chat', { on: true, from, name: 'Chat Name', bio: 'From chat.', avatar: 'https://chat.example/media/a', banner: null }); ok('nothing new: nothing to check again', f2.profile.updated === u1, [u1, f2.profile?.updated]);
      ok('nonsense is refused', (await post(a, '/profile/chat', { on: true, from: { id: 'x' } })).status === 400 && (await post(a, '/profile/chat', { on: true })).status === 400 && (await api(null, S + '/profile/chat', { method: 'POST', body: { on: true, from } })).status === 401);
      ok('the switch goes off and keeps what\'s there', (f => f.chat === null && f.pen_name === 'Chat Name')((await post(a, '/profile/chat', { on: false })).profile)); const r1 = await post(a, '/profile/banner/remove'); ok('a banner can be removed', r1.profile.banner === null && (await pub('/creators/' + cid)).banner !== null);
      await post(a, '/profile', { pen_name: 'Synthetic Creator', bio: 'I draw rectangles.', links: ['https://example.com/me'], adult: true }); const s3 = (await get(rev, '/staff/creators/' + a.user.id)).creator; await post(rev, `/staff/creators/${a.user.id}/profile`, { ok: true, updated: s3.updated });
    }
    await post(a, '/profile', { pen_name: 'Synthetic Creator', bio: 'BUY MY THING', adult: true }); c = await pub('/creators/' + cid); ok('later changes wait again', c.bio === 'I draw rectangles.' && (await get(a, '/me')).profile.shown === 'changed', c.bio);
    ok('a like counts once', (await fan('like', id, true, rd(1))).total === 1 && (await fan('like', id, true, rd(1))).total === 1 && (await fan('like', id, true, rd(2))).total === 2);
    ok('and can be taken back', (await fan('like', id, false, rd(2))).total === 1 && (await fan('like', id, true, rd(2))).total === 2);
    { const x = 'x' + run.toString(16).padStart(15, 'a'); ok('a series from another source can be liked too', (await fan('like', x, true, rd(1))).total === 1 && (await pub('/likes/' + x)).likes === 1 && (await fan('like', x, false, rd(1))).total === 0 && (await fan('subscribe', x, true, rd(1))).status === 400); }
    ok('subscribing counts', (await fan('subscribe', cid, true, rd(1))).total === 1 && (await pub('/creators/' + cid)).subscribers === 1);
    ok('what a device likes can be asked by that device only', await (async () => { const m1 = await api(null, '/v1/catalogue/mine', { method: 'POST', body: { reader: rd(1) } }), m2 = await api(null, '/v1/catalogue/mine', { method: 'POST', body: { reader: rd(9) } }); return m1.likes.join() === id && m1.subs.join() === cid && !m2.likes.length && !m2.subs.length; })());
    ok('made-up things are refused', (await fan('like', 'aaaaaaaaaaaa', true, rd(1))).status === 404 && (await fan('subscribe', 'aaaaaaaaaaaa', true, rd(1))).status === 404 && (await fan('like', id, true, 'short')).status === 400 && (await fan('like', id, 'yes', rd(3))).status === 400 && (await fan('like', cid + '\'--', true, rd(3))).status === 400);
    const many = []; for (let k = 20; k < 34; k++) many.push((await fan('like', id, true, rd(k), '2')).status); ok('one network can only add so many', many.filter(x => x === 200).length === 8 && many.filter(x => x === 429).length === 6, many);
    const dash = await get(a, '/dashboard?days=28'); ok('the creator sees likes and subscribers', dash.likes?.find(x => x.series_id === id)?.n === 10 && dash.subs?.n === 1, [dash.likes, dash.subs]);
    ok('someone else\'s dashboard doesn\'t', !(await get(other, '/dashboard?days=28')).likes?.length);
    await post(pbl, `/staff/publications/${id}/status`, { status: 'paused', reason: 'test' }); ok('nothing published: no page, no new likes, but a like can still be taken back', (await pub('/creators/' + cid)).status === 404 && (await fan('like', id, true, rd(50), '3')).status === 404 && (await fan('like', id, false, rd(1))).total === 9); await post(pbl, '/staff/publish/' + id);
    await post(a, '/profile/show', { on: false }); c = await pub('/creators/' + cid); ok('a creator can hide it again', c.bio === '' && c.avatar === null && c.name === 'Synthetic Creator');
  }
  if (KEEP) { await post(a, '/series/' + id, { ...base, rating: 'everyone' }); await accept(); await post(pbl, '/staff/publish/' + id); fs.writeFileSync(path.join(os.tmpdir(), 'koru-published.json'), JSON.stringify({ id, title, pbl: pbl.token, a: a.token, rev: rev.token })); console.log('KEPT ' + id); }
  else { await post(pbl, `/staff/publications/${id}/status`, { status: 'removed', reason: 'test finished' }); ok('removed', (await pub('/' + id)).status === 404);
    const row = (await get(pbl, '/staff/publications')).publications.find(x => x.series_id === id); ok('the team list marks it as a test', row?.test === true && row.mine === false && !('owner' in row) && !('login' in row), row);
    const del = await post(led, '/staff/works/' + id + '/delete'); ok('then it can be deleted, files too', del.ok && del.files >= 4, del); ok('and it\'s gone from the list', !(await get(pbl, '/staff/publications')).publications.some(x => x.series_id === id)); }
}
let dev = null, log = '';
if (!REMOTE) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-publish-test-')), W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) { console.log(mg.stdout, mg.stderr); process.exit(1); }
  dev = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', String(PORT), '--inspector-port', '9244', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', `TEST_LOGIN_KEY:${KEY}`, '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true });
  dev.stdout.on('data', d => log += d); dev.stderr.on('data', d => log += d);
  let up = false; for (let j = 0; j < 120 && !up; j++) { await sleep(500); up = await fetch(API + '/health').then(r => r.ok, () => false); } if (!up) { console.log(log.slice(-2000)); process.exit(1); }
}
try { await tests(); } catch (e) { ok('finished without crashing', false, e.stack); }
const errs = log.split('\n').filter(l => /koru-api error|Uncaught/i.test(l)).slice(0, 6); if (errs.length) console.log(errs.join('\n'));
const good = results.filter(Boolean).length; console.log(`\n${good}/${results.length} passed (${REMOTE ? 'Cloudflare test server' : 'local'})`);
if (dev) spawnSync('taskkill', ['/PID', String(dev.pid), '/T', '/F'], { windowsHide: true });
process.exit(good === results.length ? 0 : 1);
