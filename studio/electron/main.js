// Koru Studio for Windows. Pages come from korustudio://app/ (no local port is opened) and have no Node access.
// /reader/ is the Reader's web folder, so Studio always has the Reader's styles and themes.
//   --test-api=http://127.0.0.1:<port>   use a local test server instead (only this computer is accepted), with its own separate profile
import { app, BrowserWindow, Menu, dialog, nativeTheme, net, protocol, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createIcon } from './icon.js';
import { createUpdater } from './updater.js';

const STUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const READER = [path.join(STUDIO, 'web'), path.join(STUDIO, '..', 'web')].find(d => fs.existsSync(d));   // packed next to Studio, or in the repo
const ICON = path.join(STUDIO, 'build', 'icon.ico');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const HOME = 'korustudio://app/';
const HIDDEN = !!process.env.KORU_BG_TEST;   // automated tests: draws normally, but off-screen and never focused
const api = process.argv.map(a => (a.match(/^--test-api=(http:\/\/127\.0\.0\.1:\d{1,5})$/) || [])[1]).find(Boolean) || '';

protocol.registerSchemesAsPrivileged([{ scheme: 'korustudio', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), api ? 'Koru Studio Test' : 'Koru Studio'));
// not the shortcut's own id (app.koru.studio): with the same one, Windows shows the shortcut's old cached icon on the taskbar instead of the window's (Koru Reader does this too)
const AUMID = api ? 'app.koru.studio.test' : app.isPackaged ? 'app.koru.studio.window' : 'app.koru.studio.dev';
app.setAppUserModelId(AUMID);
const first = app.requestSingleInstanceLock();
if (!first) app.quit();
let win = null;
app.on('second-instance', () => { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); });

// only GitHub's sign-in page and Koru's own site are opened, and only in your normal browser
function openOutside(u) {
  try { const x = new URL(u); if (x.protocol === 'https:' && ['github.com', 'koru-reader.github.io', 'checkout.paystack.com'].includes(x.hostname)) shell.openExternal(x.href); } catch {}
}

if (first) app.whenReady().then(async () => {
  const { createDiscord, discordRoute, DISCORD_ID } = await import('./discord.js').catch(() => import('../../electron/discord.js'));   // packed next to this file, or in the repo
  const dc = createDiscord(HIDDEN ? process.env.KORU_DISCORD_TEST_ID || '' : DISCORD_ID.studio, HIDDEN ? { pipes: [process.env.KORU_DISCORD_TEST_PIPE || 'none'], gap: 300 } : {}), discord = discordRoute(dc);   // tests never reach the real Discord
  app.on('before-quit', () => dc.stop());
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(p === 'clipboard-sanitized-write'));   // copying a code, nothing else: no camera, microphone, location or notifications
  session.defaultSession.setPermissionCheckHandler((_w, p) => p === 'clipboard-sanitized-write');

  const icons = createIcon({ win: () => win, aumid: AUMID, shortcuts: process.platform === 'win32' && app.isPackaged && !HIDDEN && !api });   // only the installed app touches your shortcuts
  const updates = createUpdater({ app, fetchImpl: HIDDEN || api ? async () => new Response(process.env.KORU_TEST_RELEASES || '[]') : (u, o) => net.fetch(u, o), can: () => app.isPackaged && process.platform === 'win32' && !HIDDEN && !api });   // tests never ask GitHub
  protocol.handle('korustudio', request => {
    const url = new URL(request.url), no = () => new Response('Not found', { status: 404 });
    let p; try { p = decodeURIComponent(url.pathname); } catch { return no(); }
    if (url.host !== 'app') return no();
    if (p === '/k/discord') return discord(request);
    if (p.startsWith('/k/app-update/')) return updates(request, p);
    if (p === '/k/window-icon' && request.method === 'POST') return request.text().then(t => { let ok = false; try { ok = t.length < 3.1e6 && icons.set(JSON.parse(t).png); } catch {} return new Response(JSON.stringify({ ok }), { status: ok ? 200 : 400, headers: { 'Content-Type': 'application/json' } }); });
    if (request.method !== 'GET') return no();
    const [root, rel] = p.startsWith('/reader/') ? [READER, p.slice(8)] : [STUDIO, p.slice(1) || 'index.html'];
    const full = path.resolve(root, rel), type = MIME[path.extname(full)], inside = path.relative(root, full);
    // Studio's own pages and the Reader's web files only: not the app's own code, tests or packing settings
    if (!type || inside.startsWith('..') || path.isAbsolute(inside) || (root === STUDIO && /^(electron|test|dist|web|node_modules)[\\/]/i.test(inside))) return no();
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return no();
    return new Response(fs.readFileSync(full), { headers: { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' } });
  });

  nativeTheme.themeSource = 'dark';
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 720, minHeight: 520, backgroundColor: '#07081a', title: 'Koru Studio', icon: icons.last() || ICON, show: false,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#e8e9ff', height: 34 },
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true, backgroundThrottling: !HIDDEN },
    ...(HIDDEN ? { x: -5000, y: 0, skipTaskbar: true, minimizable: false, focusable: false } : {})
  });
  icons.start();   // before the window shows
  const wc = win.webContents;
  if (HIDDEN) wc.setAudioMuted(true);
  win.once('ready-to-show', () => { if (HIDDEN) { win.setPosition(-5000, 0); win.showInactive(); } else win.show(); });
  // closing: Forge sends what isn't in the cloud yet (12 seconds at most; closing again closes now). Windows shutting down doesn't wait.
  let quitting = false, sent = false; app.on('before-quit', () => { quitting = true; });
  win.on('close', e => {
    if (sent || wc.isDestroyed() || wc.isCrashed()) return; e.preventDefault(); sent = true;
    Promise.race([wc.executeJavaScript('Promise.resolve(window.FORGE?.cloud?.finish?.()).then(() => 0)').catch(() => 0), new Promise(r => setTimeout(r, 12000))]).then(() => { if (quitting) app.quit(); else win?.close(); });
  });
  win.on('closed', () => { win = null; });
  wc.setWindowOpenHandler(({ url }) => { if (!HIDDEN) openOutside(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, u) => { if (!u.startsWith(HOME)) e.preventDefault(); });   // a file dropped on the window doesn't replace Studio
  // closing or reloading with changes that aren't saved (in Electron, preventDefault here means "leave anyway")
  wc.on('will-prevent-unload', e => {
    const leave = HIDDEN || dialog.showMessageBoxSync(win, { type: 'question', title: 'Koru Studio', message: 'You have changes that aren\'t saved.', detail: 'If you leave now, they\'re lost.', buttons: ['Stay', 'Leave without saving'], defaultId: 0, cancelId: 0, noLink: true }) === 1;
    if (leave) e.preventDefault(); else { sent = false; quitting = false; }
  });
  wc.on('before-input-event', (e, k) => {
    if (k.type !== 'keyDown') return;
    if (k.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    else if (k.key === 'F5' || (k.control && !k.shift && !k.alt && k.key.toLowerCase() === 'r')) { wc.reload(); e.preventDefault(); }
    else if (k.key === 'F12' && !app.isPackaged) wc.toggleDevTools();
  });
  // right-click: spelling, copy and paste, as in other Windows apps
  wc.on('context-menu', (_e, p) => {
    if (HIDDEN) return;
    const m = p.dictionarySuggestions.slice(0, 4).map(s => ({ label: s, click: () => wc.replaceMisspelling(s) }));
    if (m.length) m.push({ type: 'separator' });
    if (p.isEditable) m.push({ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy }, { role: 'paste', enabled: p.editFlags.canPaste }, { role: 'selectAll' });
    else if (p.selectionText) m.push({ role: 'copy' });
    if (m.length) Menu.buildFromTemplate(m).popup({ window: win });
  });
  // the local test app signs itself in (a throwaway sign-in that only the local server knows)
  const token = api && process.env.KORU_STUDIO_TEST_TOKEN;
  if (token && /^[\w.-]{10,300}$/.test(token)) wc.once('did-finish-load', () => wc.executeJavaScript(`ST.setToken(${JSON.stringify(token)}); ST.me = null; ST.render(); 0`).catch(() => {}));
  win.loadURL(HOME + (api ? '?api=' + encodeURIComponent(api) : ''));
});
app.on('window-all-closed', () => app.quit());
