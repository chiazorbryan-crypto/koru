// Tests for the day totals (better numbers for Studio's People page), on a throwaway server on this computer.   node test/numbers.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = 'http://127.0.0.1:8865', KEY = 'local-test-login-key-0123456789abcdef0123', W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 400)}`); }, sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-num-'));
let server; const stop = () => { if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); };
const sql = s => { const dir = path.join(tmp, 'v3/d1/miniflare-D1DatabaseObject'), db = fs.readdirSync(dir).filter(x => x.endsWith('.sqlite') && !x.startsWith('metadata')).map(x => new DatabaseSync(path.join(dir, x))).find(d => d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'day_totals'").get()); try { return /^SELECT/.test(s) ? db.prepare(s).all() : db.exec(s); } finally { db.close(); } };
async function api(p, body, token) { const r = await fetch(API + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Test-Key': KEY, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined }); return Object.assign(await r.json().catch(() => ({})), { http: r.status }); }
const iso = t => new Date(t).toISOString().slice(0, 10), today = iso(Date.now()), yday = iso(Date.now() - 864e5);
const tot = (metric, day = yday) => sql(`SELECT COALESCE(SUM(n), 0) AS n FROM day_totals WHERE metric = '${metric}' AND day = '${day}'`)[0].n;
try {
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true }); if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
  server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8865', '--inspector-port', '9265', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--var', 'TICKET_SECRET:local-ticket-secret-0123456789abcdef', '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }

  // new installs
  await api('/v1/count/open', { app: 'android', day: true, week: true, month: true, new: true });
  await api('/v1/count/open', { app: 'windows', day: true, new: true });
  await api('/v1/count/open', { app: 'windows', day: true });
  await api('/v1/count/open', { app: 'windows', week: true, new: true });   // "new" only counts with the day
  ok('new Readers are counted per day and app', tot('new', today) === 2 && sql(`SELECT n FROM day_totals WHERE metric = 'new' AND app = 'android'`)[0]?.n === 1);
  // a finished day's totals
  for (const [w, b] of [['no app', { day: yday }], ['bad day', { app: 'windows', day: 'yesterday' }], ['not JSON', 'x']]) ok('refused: ' + w, (await api('/v1/count/day', b)).http === 400);
  ok('refused: too big', [400, 413].includes((await api('/v1/count/day', { app: 'windows', day: yday, x: 'y'.repeat(2000) })).http));
  const r1 = await api('/v1/count/day', { app: 'windows', day: yday, minutes: 42.4, chapters: 5, sessions: 3, crashes: 1, use: ['library', 'read', 'chat', 'read', 'hacker-page'] });
  await api('/v1/count/day', { app: 'android', day: yday, minutes: 0, chapters: 0, sessions: 1, use: ['library'] });
  ok('a day is added to the totals', r1.ok && tot('reported') === 2 && tot('readers') === 1 && tot('minutes') === 42 && tot('chapters') === 5 && tot('sessions') === 4 && tot('crashes') === 1);
  ok('pages: only from the list, once per report', tot('use:library') === 2 && tot('use:read') === 1 && tot('use:chat') === 1 && tot('use:hacker-page') === 0);
  await api('/v1/count/day', { app: 'windows', day: yday, minutes: 999999, chapters: -5, sessions: 'lots' });
  ok('silly values are capped, not trusted', tot('minutes') === 42 + 1440 && tot('chapters') === 5 && tot('sessions') === 4);
  ok('a day long ago isn\'t counted (nothing to retry either)', (await api('/v1/count/day', { app: 'windows', day: '2020-01-01', minutes: 5 })).ok === true && !sql("SELECT COUNT(*) AS n FROM day_totals WHERE day = '2020-01-01'")[0].n);
  ok('nothing about anyone is kept', !/user|device|\bip\b|account/i.test(sql("SELECT sql FROM sqlite_master WHERE name = 'day_totals'")[0].sql.replace(/--.*$/gm, '')));
  await Promise.all(Array.from({ length: 50 }, () => api('/v1/count/day', { app: 'windows', day: today, minutes: 1 })));
  ok('one network: 40 day reports a day at most', tot('reported', today) <= 40, tot('reported', today));

  // what a lead sees in Studio
  const lead = await api('/v1/test/login', { login: 'tester870201', roles: ['lead'] }), reader = await api('/v1/test/login', { login: 'tester870202' });
  ok('only leads see it', (await api('/v1/studio/staff/active', null, reader.token)).http === 403);
  const d = await api('/v1/studio/staff/active', null, lead.token), y = d.use?.find(x => x.key === yday), t = d.use?.find(x => x.key === today);
  ok('leads get the day totals', d.http === 200 && y?.reported === 3 && y?.minutes === 1482 && y?.use?.library === 2 && Array.isArray(d.pages) && d.pages.includes('creators'), d.use);
  ok('…new Readers and sign-ups a day (the team isn\'t a sign-up)', t?.new === 2 && t?.signups === 1, t);
  ok('the server is still healthy', (await api('/health')).ok === true);
} catch (e) { ok('the tests ran', false, e.stack); }
finally { stop(); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
const bad = results.filter(x => !x).length; console.log(bad ? `${bad} of ${results.length} FAILED` : `ALL ${results.length} PASSED`); process.exit(bad ? 1 : 0);
