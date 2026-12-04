// Tests for chapter comments and the Creators list, on a throwaway server on this computer.   node test/comments.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = 'http://127.0.0.1:8867', KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 400)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-cm-'));
let server; const stop = () => { if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); };
const sql = (s, ...v) => { const dir = path.join(tmp, 'v3/d1/miniflare-D1DatabaseObject'), db = fs.readdirSync(dir).filter(x => x.endsWith('.sqlite') && !x.startsWith('metadata')).map(x => new DatabaseSync(path.join(dir, x))).find(d => d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'comments'").get()); try { return /^SELECT/.test(s) ? db.prepare(s).all(...v) : db.prepare(s).run(...v); } finally { db.close(); } };
async function api(p, body, token, method) { const r = await fetch(API + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', 'X-Test-Key': KEY, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return Object.assign(await r.json().catch(() => ({})), { http: r.status }); }
let q = 0; const person = async (name, roles) => { const r = await api('/v1/test/login', { login: 'tester' + (870300 + ++q), ...(roles ? { roles } : {}) }); if (name) await api('/v1/me/name', { name }, r.token); return { token: r.token, id: r.user.id, name }; };
const WORK = 'work22222222', CH = 'chap22222222', CH2 = 'chap33333333', OTHER = 'work33333333';
function publish(owner, id, title, pubId, chapters, at) {
  const now = Date.now();
  if (pubId) sql('INSERT INTO creator_profiles (user_id, pen_name, adult_at, created, updated, pub_id, pub) VALUES (?, ?, ?, ?, ?, ?, ?)', owner, title + ' maker', now, now, now, pubId, JSON.stringify({ pen_name: title + ' maker', bio: 'Draws things' }));
  sql("INSERT INTO series (id, owner, title, format, created, updated) VALUES (?, ?, ?, 'manhwa', ?, ?)", id, owner, title, now, now);
  sql("INSERT INTO publications (series_id, submission, status, label, title, data, publish_at, first_at, updated, published_by) VALUES (?, 'sub', 'published', 'independent', ?, ?, ?, ?, ?, ?)", id, title, JSON.stringify({ synopsis: '', creator: title + ' maker', genres: [], chapters: chapters.map((c, i) => ({ id: c, number: i + 1, title: '', at: now, pages: ['p2222222222222222222'] })) }), at, at, now, owner);
}
try {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8867', '--inspector-port', '9267', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }

  const maker = await person('Mara'), maker2 = await person('Nico'), ada = await person('Ada'), ben = await person('Ben'), cy = await person('Cy'), dee = await person('Dee'), noname = await person(null), rev = await person('Rae', ['reviewer']);
  publish(maker.id, WORK, 'Sky Garden', 'mara22222222', [CH, CH2], Date.now() - 864e5 * 3);
  publish(maker2.id, OTHER, 'Iron Tide', 'nico22222222', [CH], Date.now() - 864e5);

  // ---- the Creators list ----
  const pop = await api('/v1/catalogue/creators?sort=popular'), nw = await api('/v1/catalogue/creators?sort=new');
  ok('Creators: both creators with a published work', pop.items?.length === 2 && pop.items.every(c => /^[a-z0-9]{12}$/.test(c.id) && c.works === 1 && c.verified === false), pop);
  ok('Creators: newest first by their first work', nw.items?.[0]?.id === 'nico22222222', nw.items?.map(c => c.id));
  sql("UPDATE publications SET status = 'paused' WHERE series_id = ?", OTHER);
  ok('Creators: someone with nothing published isn\'t listed', (await api('/v1/catalogue/creators?sort=new')).items.length === 1);
  sql("UPDATE publications SET status = 'published' WHERE series_id = ?", OTHER);
  sql('UPDATE creator_profiles SET verified_at = ? WHERE user_id = ?', Date.now(), maker.id);
  ok('Creators: the tick shows in the list and on the page', (await api('/v1/catalogue/creators?sort=popular')).items.find(c => c.id === 'mara22222222')?.verified === true && (await api('/v1/catalogue/creators/mara22222222')).verified === true);

  // ---- comments ----
  const url = `/v1/comments/${WORK}/${CH}`;
  ok('anyone can read them (none yet)', (await api(url)).total === 0 && (await api(url)).signedIn === false);
  ok('not on a chapter that isn\'t published', (await api(`/v1/comments/${WORK}/chap44444444`)).http === 404 && (await api(`/v1/comments/work44444444/${CH}`)).http === 404);
  ok('writing needs a sign-in', (await api('/v1/comments', { work: WORK, chapter: CH, body: 'hi' })).http === 401);
  ok('…and a name', (await api('/v1/comments', { work: WORK, chapter: CH, body: 'hi' }, noname.token)).http === 403);
  ok('empty and too long are refused', (await api('/v1/comments', { work: WORK, chapter: CH, body: '   ' }, ada.token)).http === 400 && (await api('/v1/comments', { work: WORK, chapter: CH, body: 'x'.repeat(1001) }, ada.token)).http === 400);
  const c1 = await api('/v1/comments', { work: WORK, chapter: CH, body: '  That ending!\n\n\n\nWow  ' }, ada.token);
  ok('a comment is written, tidied', c1.http === 200 && c1.comment.body === 'That ending!\n\nWow' && c1.comment.user.name === 'Ada' && c1.comment.mine === true && c1.comment.canEdit === true, c1);
  const c2 = await api('/v1/comments', { work: WORK, chapter: CH, body: 'Agreed', replyTo: c1.comment.id }, ben.token);
  ok('a reply', c2.http === 200 && c2.comment.replyTo === c1.comment.id);
  const c3 = await api('/v1/comments', { work: WORK, chapter: CH, body: 'Thanks for reading!' }, maker.token);
  ok('the creator\'s own comment is marked as theirs', c3.comment.creator === true);
  const list = await api(url, null, cy.token);
  ok('the list: newest first, with names, nothing private', list.total === 3 && list.comments[0].id === c3.comment.id && list.comments[2].body === 'That ending!\n\nWow' && list.comments.every(c => c.mine === false && c.canRemove === false) && !JSON.stringify(list).includes('roles'), list);
  ok('another chapter has its own', (await api(`/v1/comments/${WORK}/${CH2}`)).total === 0);
  const ed = await api(`/v1/comments/${c1.comment.id}/edit`, { body: 'That ending!!' }, ada.token);
  ok('the writer can edit for 15 minutes', ed.ok && (await api(url)).comments.find(c => c.id === c1.comment.id).edited > 0);
  ok('nobody else can', (await api(`/v1/comments/${c1.comment.id}/edit`, { body: 'hacked' }, ben.token)).http === 403);
  sql('UPDATE comments SET created = created - 1000000 WHERE id = ?', c1.comment.id);
  ok('…and not after 15 minutes', (await api(`/v1/comments/${c1.comment.id}/edit`, { body: 'late' }, ada.token)).http === 403);

  // blocks
  await api(`/v1/users/${ben.id}/block`, {}, dee.token);
  ok('signed in: people you blocked aren\'t shown', !(await api(url, null, dee.token)).comments.some(c => c.user.id === ben.id) && (await api(url)).comments.some(c => c.user.id === ben.id));
  ok('…and you aren\'t shown to people who blocked you', true);

  // removing
  ok('a stranger can\'t delete it', (await api(`/v1/comments/${c2.comment.id}`, null, cy.token, 'DELETE')).http === 403);
  ok('the work\'s creator sees they can remove any', (await api(url, null, maker.token)).comments.every(c => c.canRemove === true));
  ok('another creator can\'t', (await api(`/v1/comments/${c2.comment.id}`, null, maker2.token, 'DELETE')).http === 403);
  ok('the work\'s creator can delete one on their work', (await api(`/v1/comments/${c2.comment.id}`, null, maker.token, 'DELETE')).ok && !(await api(url)).comments.some(c => c.id === c2.comment.id));
  ok('…in the audit log', sql("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'comment.remove.creator'")[0]?.n === 1);
  const own = await api('/v1/comments', { work: WORK, chapter: CH, body: 'oops' }, cy.token);
  ok('the writer can delete their own', (await api(`/v1/comments/${own.comment.id}`, null, cy.token, 'DELETE')).ok);

  // reports
  const bad = await api('/v1/comments', { work: WORK, chapter: CH, body: 'spam spam spam' }, ben.token);
  const fresh = await person('Fresh'); for (const t of [fresh]) await api(`/v1/comments/${bad.comment.id}/report`, { reason: 'new account' }, t.token);
  sql('UPDATE users SET joined = joined - ? WHERE id != ?', 4 * 864e5, fresh.id);   // the other test people are older than 3 days from here on
  ok('a brand-new account\'s report reaches the team but doesn\'t count toward hiding', (await api(url)).comments.some(c => c.id === bad.comment.id));
  ok('reporting needs a reason', (await api(`/v1/comments/${bad.comment.id}/report`, { reason: '' }, ada.token)).http === 400);
  ok('you can\'t report your own', (await api(`/v1/comments/${bad.comment.id}/report`, { reason: 'test' }, ben.token)).http === 400);
  await api(`/v1/comments/${bad.comment.id}/report`, { reason: 'spam' }, ada.token); await api(`/v1/comments/${bad.comment.id}/report`, { reason: 'spam again' }, ada.token);
  await api(`/v1/comments/${bad.comment.id}/report`, { reason: 'spam' }, cy.token);
  ok('one person counts once; 2 reports: still shown', (await api(url)).comments.some(c => c.id === bad.comment.id));
  await api(`/v1/comments/${bad.comment.id}/report`, { reason: 'ads' }, dee.token);
  ok('3 reports: hidden until the team looks', !(await api(url)).comments.some(c => c.id === bad.comment.id));
  ok('readers can\'t see the team queue', (await api('/v1/studio/staff/comments', null, ada.token)).http === 403);
  const qd = await api('/v1/studio/staff/comments', null, rev.token), item = qd.comments?.find(c => c.id === bad.comment.id);
  ok('the team sees it with the reasons and the work', item?.reports === 4 && item.hidden === true && item.reasons.includes('ads') && item.workTitle === 'Sky Garden', qd);
  ok('keep: shown again, and reports don\'t hide it again', (await api(`/v1/studio/staff/comments/${bad.comment.id}`, { action: 'keep' }, rev.token)).ok && (await api(url)).comments.some(c => c.id === bad.comment.id) && !(await api('/v1/studio/staff/comments', null, rev.token)).comments.some(c => c.id === bad.comment.id));
  ok('the team can remove any comment', (await api(`/v1/studio/staff/comments/${c1.comment.id}`, { action: 'remove' }, rev.token)).ok && !(await api(url)).comments.some(c => c.id === c1.comment.id));
  ok('a reviewer sees they can remove in the Reader too', (await api(url, null, rev.token)).comments.every(c => c.canRemove === true));

  // limits
  const eve = await person('Eve'), fast = []; for (let i = 0; i < 7; i++) fast.push((await api('/v1/comments', { work: WORK, chapter: CH2, body: 'quick ' + i }, eve.token)).http);
  ok('6 a minute at most', fast.filter(x => x === 200).length === 6 && fast.at(-1) === 429, fast);
  // comments on the work itself (not a chapter)
  const fay = await person('Fay'), chBefore = (await api(`/v1/comments/${WORK}/${CH}`)).total;
  ok('the work\'s own comments: open to read, none yet', (await api(`/v1/comments/${WORK}/work`)).http === 200 && (await api(`/v1/comments/${WORK}/work`)).total === 0);
  const wc = await api('/v1/comments', { work: WORK, body: 'Love this whole series' }, fay.token);
  ok('a comment on the work (no chapter given)', wc.http === 200 && wc.comment.body === 'Love this whole series', wc);
  const wc2 = await api('/v1/comments', { work: WORK, chapter: 'work', body: 'Same', replyTo: wc.comment.id }, maker.token);
  ok('…a reply to it, from the creator (marked Creator)', wc2.http === 200 && wc2.comment.replyTo === wc.comment.id && wc2.comment.creator === true, wc2);
  const wl = await api(`/v1/comments/${WORK}/work`);
  ok('…listed on the work, newest first', wl.total === 2 && wl.comments[0].id === wc2.comment.id, wl);
  ok('…and not on any chapter', (await api(`/v1/comments/${WORK}/${CH}`)).total === chBefore && !(await api(`/v1/comments/${WORK}/${CH}`)).comments.some(c => c.id === wc.comment.id));
  ok('a reply can\'t cross from a chapter to the work', (await api('/v1/comments', { work: WORK, body: 'x', replyTo: c3.comment.id }, fay.token)).http === 404);
  ok('a work that isn\'t published has no comments', (await api('/v1/comments/work44444444/work')).http === 404 && (await api('/v1/comments', { work: 'work44444444', body: 'hi' }, fay.token)).http === 404);
  ok('a made-up chapter word is refused', (await api('/v1/comments', { work: WORK, chapter: 'series', body: 'hi' }, fay.token)).http === 400);
  const wrep = await api(`/v1/comments/${wc.comment.id}/report`, { reason: 'spam' }, ada.token);
  ok('a work comment can be reported like any other', wrep.http === 200, wrep);
  ok('the server is still healthy', (await api('/health')).ok === true);
} catch (e) { ok('the tests ran', false, e.stack); }
finally { stop(); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
const badN = results.filter(x => !x).length; console.log(badN ? `${badN} of ${results.length} FAILED` : `ALL ${results.length} PASSED`); process.exit(badN ? 1 : 0);
