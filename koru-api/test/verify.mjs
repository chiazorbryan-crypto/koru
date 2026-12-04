// Tests for creator verification, on a throwaway server on this computer.   node test/verify.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = 'http://127.0.0.1:8869', KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 400)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-vf-'));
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
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8869', '--inspector-port', '9269', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }
  const mara = await person('Mara'), rev = await person('Rae', ['reviewer']), rev2 = await person('Rio', ['reviewer']), lead = await person('Lee', ['lead']), fan = await person('Fan');
  publish(mara.id, WORK, 'Sky Garden', 'mara22222222', [CH], Date.now() - 864e5 * 3);
  const get = t => api('/v1/studio/verification', null, t);
  let v = await get(mara.token);
  ok('not verified; the checklist says what\'s missing', v.http === 200 && v.verified === false && v.canAsk === false && v.checks.length === 7 && v.checks.find(c => c.key === 'work').ok && v.checks.find(c => c.key === 'page').ok && !v.checks.find(c => c.key === 'age').ok && !v.checks.find(c => c.key === 'twofa').ok, v);
  ok('asking early is refused, with what\'s missing', /two-step/i.test((await api('/v1/studio/verification/request', {}, mara.token)).error || ''));
  // meet every check
  sql('UPDATE users SET joined = ? WHERE id = ?', Date.now() - 40 * 864e5, mara.id);
  sql("INSERT INTO twofa (user_id, secret, on_at, updated) VALUES (?, 'x.y', ?, ?)", mara.id, Date.now(), Date.now());
  sql("INSERT INTO stats_daily (day, series_id, chapter_id, views, done, readers) VALUES ('2026-12-01', ?, '', 30, 10, 21)", WORK);
  for (let i = 0; i < 25; i++) sql("INSERT INTO fans (kind, target, who, at) VALUES ('sub', 'mara22222222', ?, ?)", 'w' + i, Date.now());
  v = await get(mara.token);
  ok('every check passes: the button shows', v.checks.every(c => c.ok) && v.canAsk === true, v.checks);
  ok('asking works once', (await api('/v1/studio/verification/request', {}, mara.token)).ok && (await api('/v1/studio/verification/request', {}, mara.token)).http === 409);
  ok('readers can\'t see the queue', (await api('/v1/studio/staff/verification', null, fan.token)).http === 403);
  const qd = await api('/v1/studio/staff/verification', null, rev.token), r = qd.requests?.[0];
  ok('the team sees the request with the checks', r?.name === 'Sky Garden maker' && r.checks.length === 7 && r.own === false, qd);
  ok('refusing needs a reason', (await api('/v1/studio/staff/verification/' + r.id, { decision: 'refuse', note: '' }, rev.token)).http === 400);
  ok('refused, with the reason and when to ask again', (await api('/v1/studio/staff/verification/' + r.id, { decision: 'refuse', note: 'Add your rights records first' }, rev.token)).ok && (v = await get(mara.token)).request.status === 'refused' && v.request.note.includes('rights') && v.request.again > Date.now() && v.canAsk === false);
  ok('…can\'t ask again for 30 days', (await api('/v1/studio/verification/request', {}, mara.token)).http === 429);
  sql("UPDATE verification_requests SET decided = decided - 31 * 86400000");
  ok('after 30 days: again', (await api('/v1/studio/verification/request', {}, mara.token)).ok);
  const r2 = (await api('/v1/studio/staff/verification', null, rev2.token)).requests[0];
  ok('verified ✓', (await api('/v1/studio/staff/verification/' + r2.id, { decision: 'approve' }, rev2.token)).ok && (await get(mara.token)).verified === true);
  ok('the ✓ shows to readers', (await api('/v1/catalogue/creators/mara22222222')).verified === true && (await api('/v1/catalogue/creators?sort=new')).items[0].verified === true);
  ok('in the audit log', sql("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'verify.%'")[0].n === 2);
  ok('taking it away needs a reason', (await api(`/v1/studio/staff/creators/${mara.id}/unverify`, { note: '' }, rev.token)).http === 400);
  ok('taken away, and they\'re told why', (await api(`/v1/studio/staff/creators/${mara.id}/unverify`, { note: 'Stolen pages, see report' }, rev.token)).ok && (v = await get(mara.token)).verified === false && v.request.status === 'removed' && v.request.note.includes('Stolen'));
  // your own request
  publish(rev.id, 'work33333333', 'Iron Tide', 'raee22222222', [CH], Date.now() - 864e5);
  sql('UPDATE users SET joined = ? WHERE id = ?', Date.now() - 40 * 864e5, rev.id); sql("INSERT INTO twofa (user_id, secret, on_at, updated) VALUES (?, 'x.y', ?, ?)", rev.id, Date.now(), Date.now());
  sql("INSERT INTO stats_daily (day, series_id, chapter_id, views, done, readers) VALUES ('2026-12-01', 'work33333333', '', 30, 10, 21)");
  for (let i = 0; i < 25; i++) sql("INSERT INTO fans (kind, target, who, at) VALUES ('sub', 'raee22222222', ?, ?)", 'r' + i, Date.now());
  await api('/v1/studio/verification/request', {}, rev.token);
  const own = (await api('/v1/studio/staff/verification', null, rev.token)).requests.find(x => x.own);
  ok('a reviewer can\'t decide on their own request', own && (await api('/v1/studio/staff/verification/' + own.id, { decision: 'approve' }, rev.token)).http === 403);
  ok('a lead can (logged as their own)', (await api('/v1/studio/staff/verification/' + own.id, { decision: 'approve' }, lead.token)).ok);
  ok('a work taken down is a strike', (sql("UPDATE publications SET status = 'removed' WHERE series_id = 'work33333333'"), (await get(rev.token)).checks.find(c => c.key === 'clean').ok === false));
  ok('the server is still healthy', (await api('/health')).ok === true);
} catch (e) { ok('the tests ran', false, e.stack); }
finally { stop(); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
const badN = results.filter(x => !x).length; console.log(badN ? `${badN} of ${results.length} FAILED` : `ALL ${results.length} PASSED`); process.exit(badN ? 1 : 0);
