// Opens the Koru test apps: a server on this computer with sample comics, Koru Studio and a test Koru Reader, both signed in to
// the same test account. What's published from Studio shows in the test Reader. Your own Koru isn't touched.
//   node studio/test/app.mjs     (or double-click "Open test app.cmd")
// Nothing here reaches Koru's real servers. Closing both windows stops the server. The sample data stays in
// %APPDATA%/Koru Studio Test Server, so your changes are there next time (delete that folder to start again).
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API_ROOT = path.resolve(STUDIO, '../koru-api');
const PORT = 8790, API = `http://127.0.0.1:${PORT}`, KEY = 'local-test-login-key-0123456789abcdef0123', DATA = path.join(process.env.APPDATA, 'Koru Studio Test Server');
const W = path.join(API_ROOT, 'node_modules/wrangler/bin/wrangler.js'), up = () => fetch(API + '/health').then(r => r.ok, () => false);
let server = null;
const stop = () => { if (server?.pid) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); };
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { stop(); process.exit(0); });
try {
  if (!fs.existsSync(W)) throw new Error('First run:  npm install   in the koru-api folder.');
  fs.mkdirSync(DATA, { recursive: true });
  if (await up()) console.log('The test server is already running.');   // not ours to stop
  else {
    console.log('Starting the test server on this computer...');
    const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', DATA], { cwd: API_ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true });
    if (mg.status !== 0) throw new Error(mg.stdout + mg.stderr);
    server = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', DATA, '--port', String(PORT), '--inspector-port', '9241', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--show-interactive-dev-session=false'], { cwd: API_ROOT, windowsHide: true, stdio: 'ignore' });
    for (let i = 0; i < 120 && !(await up()); i++) await new Promise(r => setTimeout(r, 500));
    if (!(await up())) throw new Error('The test server didn\'t start.');
  }
  const login = async (name, roles) => { const r = await fetch(API + '/v1/test/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Test-Key': KEY }, body: JSON.stringify({ login: name, ...(roles ? { roles } : {}) }) }); if (!r.ok) throw new Error('Test sign-in: ' + r.status); return (await r.json()).token; };
  const call = async (t, p, body) => { const r = await fetch(API + '/v1/studio' + p, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json(); if (!r.ok) throw new Error(p + ': ' + (j.error || r.status)); return j; };
  const me = await login('tester900001', ['reviewer', 'rights', 'legal', 'publisher']);
  if (!(await call(me, '/me')).user.named) await fetch(API + '/v1/me/name', { method: 'POST', headers: { Authorization: 'Bearer ' + me, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Test Creator' }) });
  const works = await call(me, '/series');
  if (!works.series?.length) { console.log('Adding sample comics...'); await seed(me, await login('tester900002'), call); }
  const packed = path.join(STUDIO, 'dist/win-unpacked/Koru Studio.exe'), exe = fs.existsSync(packed) ? packed : path.join(STUDIO, '../node_modules/electron/dist/electron.exe');
  console.log('Opening Koru Studio and the test Reader. Closing both stops the test server.');
  const open = (file, args, extra) => { const env = { ...process.env, ...extra }; delete env.ELECTRON_RUN_AS_NODE; const w = spawn(file, args, { env, stdio: 'ignore' }); return new Promise((res, rej) => { w.on('exit', res); w.on('error', rej); }); };
  const electron = path.join(STUDIO, '../node_modules/electron/dist/electron.exe');
  // the test Reader: its own folder, the local catalogue on, and the same account (so looks, library and streaks save to it)
  const home = path.join(process.env.APPDATA, 'Koru Test Reader'), file = path.join(home, 'data', 'settings.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let st = {}; try { st = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
  const user = (await call(me, '/me')).user;
  Object.assign(st, { koruCatalogue: API, acctSync: true, together: { ...(st.together || {}), server: API, token: me, user, named: true, crew: null } });
  fs.writeFileSync(file, JSON.stringify(st));
  const only = process.argv.includes('--reader') ? 'reader' : process.argv.includes('--studio') ? 'studio' : '';   // just one of them
  await Promise.all([
    only === 'reader' ? null : open(exe, [...(exe === packed ? [] : [STUDIO]), '--test-api=' + API], { KORU_STUDIO_TEST_TOKEN: me }),
    only === 'studio' ? null : open(electron, [path.resolve(STUDIO, '..'), '--user-data-dir=' + home, ...(process.env.KORU_TEST_READER_ARGS || '').split(' ').filter(Boolean)], { KORU_TEST_APP: '1' })
  ]);
} catch (e) { console.log('Couldn\'t open the test app: ' + e.message); process.exitCode = 1; }
stop();

async function seed(mine, other, call) {
  // the generated panel pictures come from the publishing test
  const src = fs.readFileSync(path.join(API_ROOT, 'test/publish.mjs'), 'utf8');
  const panelPng = new Function('zlib', 'Buffer', src.slice(src.indexOf('const crcT'), src.indexOf('async function tests()')).replace('export function', 'function') + ';return panelPng')(zlib, Buffer);
  const send = async (t, id, q, png) => { const r = await fetch(`${API}/v1/studio/series/${id}/files?${q}`, { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'image/png' }, body: png }); if (!r.ok) throw new Error('Sample picture: ' + r.status); };
  await call(mine, '/profile', { pen_name: 'Test Creator', bio: 'A sample creator on your own computer.', adult: true, formats: ['manga', 'manhwa'] });
  await call(other, '/profile', { pen_name: 'Sample Creator Two', adult: true, formats: ['manhwa'] });
  for (const [t, title, format, n0, submit] of [[mine, 'Sample: Moon Fox', 'manhwa', 3], [mine, 'Sample: Paper City', 'manga', 12], [other, 'Sample: Night Tide', 'manhwa', 21, true]]) {
    const w = (await call(t, '/series', { title, format, synopsis: 'Sample comic with generated panels, for trying Studio.', genres: 'sample, fantasy', rating: 'everyone', contributors: [{ name: 'Panel Bot', role: 'layouts' }] })).series;
    await send(t, w.id, 'role=cover', panelPng(400, 570, 3, n0));
    for (let n = 1; n <= 2; n++) { const c = (await call(t, `/series/${w.id}/chapters`, { number: n, title: 'Sample ' + n })).chapter; for (let k = 1; k <= 4; k++) await send(t, w.id, 'role=page&chapter=' + c.id, panelPng(400, 600, 1 + (k % 4), n0 + k + n * 5)); }
    for (const k of ['ownership', 'publishing', 'distribution', 'hosting', 'display']) await call(t, `/series/${w.id}/rights`, { right_kind: k, holder: 'Sample', basis: 'generated' });
    if (submit) await call(t, `/series/${w.id}/submit`, { track: 'independent', pitch: 'A sample submission to review.' });
  }
}
