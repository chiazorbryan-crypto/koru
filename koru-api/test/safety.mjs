// Tests for storage and upload limits, reports with their team list, and what's on where (test server, live with and without Studio).
//   node test/safety.mjs        local only: it starts its own throwaway database and servers
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 400)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-safety-')), kids = [], stop = () => { for (const k of kids) spawnSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { windowsHide: true }); };
const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); ok('migrations apply', mg.status === 0, mg.stdout + mg.stderr);
let API = '';
async function serve(port, insp, vars) { const v = Object.entries(vars).flatMap(([k, x]) => ['--var', `${k}:${x}`]), k = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', String(port), '--inspector-port', String(insp), '--ip', '127.0.0.1', ...v, '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' }); kids.push(k); API = `http://127.0.0.1:${port}`; for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); } return k; }
const kill = async k => { spawnSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { windowsHide: true }); await sleep(1500); };
async function api(t, p, { method = 'GET', body, raw, type, headers = {} } = {}) { const r = await fetch(API + p, { method, headers: { 'Content-Type': type || 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; }
let n = 0; const signIn = roles => api(null, '/v1/test/login', { method: 'POST', body: { login: 'tester' + (400000 + ++n), ...(roles ? { roles } : {}) }, headers: { 'X-Test-Key': KEY } });
const S = '/v1/studio', post = (u, p, body = {}) => api(u.token, S + p, { method: 'POST', body }), get = (u, p) => api(u.token, S + p);
const crcT = Array.from({ length: 256 }, (_, k) => { for (let j = 0; j < 8; j++) k = k & 1 ? 0xedb88320 ^ (k >>> 1) : k >>> 1; return k >>> 0; }), crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }, chunk = (t, d) => { const h = Buffer.alloc(8); h.writeUInt32BE(d.length, 0); h.write(t, 4); const e = Buffer.alloc(4); e.writeUInt32BE(crc(Buffer.concat([Buffer.from(t), d])), 0); return Buffer.concat([h, d, e]); };
const png = bytes => { const ih = Buffer.alloc(13); ih.writeUInt32BE(8, 0); ih.writeUInt32BE(8, 4); ih[8] = 8; ih[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('tEXt', Buffer.concat([Buffer.from('Comment\0'), Buffer.alloc(bytes, 65)])), chunk('IDAT', zlib.deflateSync(Buffer.alloc(200))), chunk('IEND', Buffer.alloc(0))]); };
try {
  const dev = { ENVIRONMENT: 'dev', TEST_LOGIN_KEY: KEY, TICKET_SECRET: 'local-ticket-secret-0123456789abcdef' };
  let k = await serve(8811, 9261, { ...dev, CREATOR_MB: 1, STORE_MB: 2, FILES_HOUR: 12 });
  const a = await signIn(), b = await signIn(), c = await signIn(), rev = await signIn(['reviewer']), pbl = await signIn(['publisher']), rig = await signIn(['rights']), lead = await signIn(['lead', 'reviewer', 'publisher']);
  for (const [u, nm] of [[a, 'Ann'], [b, 'Ben'], [c, 'Cy']]) await post(u, '/profile', { pen_name: nm, adult: true });
  const work = async (u, title) => { const id = (await post(u, '/series', { title, format: 'manga', synopsis: 'x', rating: 'everyone' })).series.id, ch = (await post(u, `/series/${id}/chapters`, { number: 1 })).chapter.id; return { id, ch }; };
  const up = (u, w, bytes, q) => api(u.token, `${S}/series/${w.id}/files?${q || 'role=page&chapter=' + w.ch}`, { method: 'POST', raw: png(bytes), type: 'image/png' });
  const wa = await work(a, 'A'), wb = await work(b, 'B'), wc = await work(c, 'C');
  const u1 = await up(a, wa, 400000), u2 = await up(a, wa, 400000), u3 = await up(a, wa, 400000); ok('a creator\'s room ends', u1.status === 200 && u2.status === 200 && u3.status === 413 && /used your 1 MB/.test(u3.error), [u1.status, u2.status, u3]);
  const room = (await get(a, '/me')).room; ok('Studio knows how much is used', room.max === 1e6 && room.used > 800000 && room.used < 802000, room);
  ok('a profile picture counts too', (await api(a.token, S + '/profile/avatar', { method: 'POST', raw: png(300000), type: 'image/png' })).status === 413);
  ok('deleting makes room', (await post(a, `/series/${wa.id}/files/${u1.file.id}/remove`)).status === 200 && (await get(a, '/me')).room.used < 402000);
  await up(b, wb, 900000); const c1 = await up(c, wc, 600000), full = await up(c, wc, 300000); ok('and the whole store has an end', c1.status === 200 && full.status === 507, [c1.status, full]);
  const p1 = await api(b.token, S + '/profile/banner', { method: 'POST', raw: png(20000), type: 'image/png' }), r1 = (await get(b, '/me')).room.used, rm = await post(b, '/profile/banner/remove'); await sleep(400); ok('removing a banner gives its room back', p1.status === 200 && rm.profile?.banner === null && r1 - (await get(b, '/me')).room.used > 19000, [p1.status, r1]);
  let last; for (let i = 0; i < 14; i++) last = await up(c, wc, 10); ok('too many uploads in an hour', last.status === 429, last);
  ok('a wrong file doesn\'t count', (await api(b.token, `${S}/series/${wb.id}/files?role=cover`, { method: 'POST', raw: Buffer.from('nope'), type: 'image/png' })).status === 415);
  await kill(k);

  // ---------- reports ----------
  k = await serve(8812, 9262, dev); await up(a, wa, 100, 'role=cover');
  for (const r of ['ownership', 'publishing', 'distribution', 'hosting', 'display']) { const x = await post(a, `/series/${wa.id}/rights`, { right_kind: r, holder: 'Ann', basis: 'test', note: 'test' }); if (x.status !== 200 && r === 'ownership') console.log('  rights: ' + JSON.stringify(x).slice(0, 200)); }
  for (const r of (await get(rig, '/series/' + wa.id)).rights || []) await post(rig, '/staff/rights/' + r.id, { status: 'documented', evidence: 'test' });
  const sub = (await post(a, `/series/${wa.id}/submit`, { track: 'independent' })).submission; await post(rev, '/staff/submissions/' + sub?.id, { status: 'in_review' }); await post(rev, '/staff/submissions/' + sub?.id, { status: 'accepted' });
  const pu = await post(pbl, '/staff/publish/' + wa.id, { label: 'independent' }); ok('a work is published for the report tests', pu.status === 200, [sub, pu]);
  const cat = (p, body, from = 'n1') => api(null, '/v1/catalogue' + p, { method: 'POST', body, headers: { 'X-Test-Key': KEY, 'X-Test-Reader': from } }), rd = i => i.toString(16).padStart(32, '0'), R = { target: wa.id, kind: 'stolen', text: 'This is copied from my comic.', contact: 'me@example.com', reader: rd(1) };
  ok('a reader can report a work without signing in', (await cat('/report', R)).ok === true); ok('once per device', (await cat('/report', R)).again === true);
  ok('nonsense is refused', (await cat('/report', { ...R, kind: 'x', reader: rd(2) })).status === 400 && (await cat('/report', { ...R, text: 'no', reader: rd(2) })).status === 400 && (await cat('/report', { ...R, target: 'aaaaaaaaaaaa', reader: rd(2) })).status === 404 && (await cat('/report', { ...R, reader: 'x' })).status === 400);
  ok('a work nobody can see can\'t be reported', (await cat('/report', { ...R, target: wb.id, reader: rd(2) })).status === 404);
  const maker = (await api(null, '/v1/catalogue/' + wa.id + '?x=1')).maker; ok('a creator\'s page can be reported', (await cat('/report', { target: maker, kind: 'abuse', text: 'Bad bio here', reader: rd(1) })).ok);
  const many = []; for (let i = 10; i < 24; i++) many.push((await cat('/report', { ...R, reader: rd(i), text: 'spam spam' }, 'n2')).status); ok('one network can send ten a day', many.filter(x => x === 200).length === 10 && many.at(-1) === 429, many);
  ok('only the team sees them', (await get(a, '/staff/reports')).status === 403 && (await get(rig, '/staff/reports')).status === 403 && (await api(null, S + '/staff/reports')).status === 401);
  const l = await get(rev, '/staff/reports'); ok('the team sees what was said, not who', l.reports.length === 12 && l.reports[0].title === 'A' && l.reports[0].contact === 'me@example.com' && l.reports[0].same === 11 && !('who' in l.reports[0]) && l.reports[0].publication === 'published', l.reports?.[0]);
  ok('and the overview counts them', (await get(rev, '/staff/overview')).reports.n === 12); const id0 = l.reports[0].id;
  ok('closing needs a note', (await post(rev, '/staff/reports/' + id0, { status: 'done' })).status === 400); ok('closing', (await post(rev, '/staff/reports/' + id0, { status: 'done', note: 'Looked at it' })).ok); ok('twice isn\'t possible', (await post(pbl, '/staff/reports/' + id0, { status: 'dismissed' })).status === 409);
  const dn = (await get(rev, '/staff/reports?status=done')).reports[0]; ok('the contact is gone once it\'s closed', dn.contact === null && dn.note === 'Looked at it' && !!dn.closed_by, dn);
  // takedown
  ok('a publisher takes the work down', (await post(pbl, `/staff/publications/${wa.id}/status`, { status: 'removed', reason: 'reported' })).ok); ok('readers can\'t open it any more', (await api(null, '/v1/catalogue/' + wa.id + '?x=2')).status === 404);
  await post(pbl, '/staff/publish/' + wa.id, { label: 'independent' }); await post(a, '/profile', { pen_name: 'Ann', bio: 'A bad bio' }); await post(a, '/profile/show', { on: true }); const s = (await get(rev, '/staff/creators/' + a.user.id)).creator; await post(rev, `/staff/creators/${a.user.id}/profile`, { ok: true, updated: s.updated });
  ok('the page shows', (await api(null, '/v1/catalogue/creators/' + maker + '?x=3')).bio === 'A bad bio'); ok('hiding needs a reason', (await post(rev, `/staff/creators/${a.user.id}/profile`, { hide: true })).status === 400); ok('someone else can\'t', (await post(b, `/staff/creators/${a.user.id}/profile`, { hide: true, note: 'because' })).status === 403);
  ok('the team hides a creator\'s page', (await post(rev, `/staff/creators/${a.user.id}/profile`, { hide: true, note: 'reported bio' })).ok && (await api(null, '/v1/catalogue/creators/' + maker + '?x=4')).bio === '');
  // chat reports
  ok('a person can be reported', (await api(b.token, '/v1/reports', { method: 'POST', body: { userId: c.user.id, reason: 'Keeps insulting me' } })).ok); const cr = await get(lead, '/staff/reports'); ok('leads see it, reviewers don\'t', cr.chat.length === 1 && cr.chat[0].target_user === c.user.id && (await get(rev, '/staff/reports')).chat.length === 0, cr.chat);
  ok('and close it', (await post(rev, '/staff/reports/chat/' + cr.chat[0].id, { status: 'done' })).status === 403 && (await post(lead, '/staff/reports/chat/' + cr.chat[0].id, { status: 'done' })).ok && (await get(lead, '/staff/reports')).chat.length === 0);
  await kill(k);

  // ---------- what's on where ----------
  k = await serve(8813, 9263, { OPEN: 1, TEST_LOGIN_KEY: KEY }); ok('live without Studio: nothing of it answers', (await api(null, '/v1/catalogue')).status === 404 && (await api(null, S + '/me')).status === 404 && (await api(null, '/v1/auth/team', { method: 'POST', body: {} })).status === 404); await kill(k);
  k = await serve(8814, 9264, { OPEN: 1, STUDIO: 1, TEST_LOGIN_KEY: KEY, TICKET_SECRET: 'local-ticket-secret-0123456789abcdef' }); const h = await api(null, '/health'); ok('live with Studio: published works answer', (await api(null, '/v1/catalogue')).status === 200 && h.teamSignIn === true && h.open === true, h); ok('Studio asks for a sign-in', (await api(null, S + '/me')).status === 401);
  ok('the test sign-in is never there, even with its key', (await signIn()).status === 404); const t = await fetch(API + '/v1/catalogue/count', { method: 'POST', headers: { 'X-Test-Key': KEY, 'X-Test-Reader': 'x' }, body: '{}' }); ok('nor its other tricks', t.status !== 500);
} catch (e) { ok('finished without crashing', false, e.stack); }
stop(); await sleep(800); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
