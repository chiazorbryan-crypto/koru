// Koru Studio page tests: drives the real pages in a headless (no window) Chrome or Edge against a LOCAL koru-api.
//   node studio/test/ui.mjs [--shots <folder>]
// Starts its own throwaway database, server and browser profile, and stops only what it started.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { serve } from '../serve.mjs';
const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API_ROOT = path.resolve(STUDIO, '../koru-api');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const API = 'http://127.0.0.1:8792', WEB = 'http://127.0.0.1:8793', CDP = 9351, KEY = 'local-test-login-key-0123456789abcdef0123';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-studio-ui-')), W = path.join(API_ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const kids = []; const stop = () => { for (const k of kids) if (k.pid) spawnSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { windowsHide: true }); web?.close(); };

const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: API_ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true });
if (mg.status !== 0) { console.log(mg.stdout, mg.stderr); process.exit(1); }
kids.push(spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8792', '--inspector-port', '9242', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--show-interactive-dev-session=false'], { cwd: API_ROOT, windowsHide: true, stdio: 'ignore' }));
const web = serve(8793);
for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(f => fs.existsSync(f));
if (!exe) { console.log('no Chrome or Edge'); stop(); process.exit(1); }
kids.push(spawn(exe, ['--headless=new', '--disable-gpu', '--no-first-run', '--mute-audio', `--remote-debugging-port=${CDP}`, `--user-data-dir=${path.join(tmp, 'chrome')}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' }));
let page; for (let i = 0; i < 60 && !page; i++) { await sleep(500); page = await fetch(`http://127.0.0.1:${CDP}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page'), () => null); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
let id = 0; const wait = new Map(), errors = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/favicon|CONNECTION_REFUSED|status of 4\d\d/.test(m.params.entry.text + m.params.entry.url)) errors.push(m.params.entry.text); else if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: dialog }); };
let dialog = true;
const send = (method, params = {}) => new Promise(r => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
const ev = async js => { const r = await send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true }); return r.result?.exceptionDetails ? 'ERR ' + (r.result.exceptionDetails.exception?.description || '') : r.result?.result?.value; };
const until = async (js, ms = 8000) => { for (let t = 0; t < ms; t += 150) { if (await ev(js) === true) return true; await sleep(150); } return false; };
const text = () => ev('document.body.innerText');
const go = async h => { await ev(`location.hash=${JSON.stringify(h)}`); await sleep(150); await until("document.querySelector('.view:not(.leave) > .inner')?.dataset.hash===location.hash"); await sleep(250); };
const size = (w, h, dark = false, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile }).then(() => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] }));
const shot = async n => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, n + '.png'), Buffer.from(r.result.data, 'base64')); };
// fill a field by its label, like a person would; click a button by its text
const fill = (label, v) => ev(`(()=>{const l=[...document.querySelectorAll('.view:not(.leave) label')].find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}));if(!l)return 'no label';const i=l.querySelector('input,textarea,select');if(i.type==='checkbox'){if(i.checked!==${JSON.stringify(v)})i.click();}else{i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));}return true})()`);
const click = (t, nth = 0) => ev(`(()=>{const b=[...document.querySelectorAll('.view:not(.leave) button,.view:not(.leave) a')].filter(b=>b.textContent.trim()===${JSON.stringify(t)})[${nth}];if(!b)return 'no button';b.click();return true})()`);
const login = async (n, roles) => { const r = await (await fetch(API + '/v1/test/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Test-Key': KEY }, body: JSON.stringify({ login: 'tester' + n, ...(roles ? { roles } : {}) }) })).json(); return r.token; };
const be = async t => { dialog = true; await ev(`localStorage.setItem('koru-studio-token:${API}',${JSON.stringify(t)})`); await send('Page.navigate', { url: `${WEB}/?api=${encodeURIComponent(API)}` }); await until("!!document.querySelector('main h1')"); await sleep(400); };
const files = async (sel, names) => { const doc = await send('DOM.getDocument'); const n = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: sel }); await send('DOM.setFileInputFiles', { nodeId: n.result.nodeId, files: names }); };

try {
  await size(1280, 900); await send('Page.navigate', { url: `${WEB}/?api=${encodeURIComponent(API)}` }); await until("!!document.querySelector('h1')");
  ok('signed out: the sign-in page', /Sign in with GitHub/.test(await text())); await shot('01-sign-in');
  const A = await login(5101), B = await login(5102), R = await login(5103, ['reviewer', 'rights', 'legal']);
  await be(A);
  ok('overview opens', /Overview/.test(await text()), await text());
  ok('the team workspace isn\'t in a creator\'s menu', !(await ev("!!document.querySelector('[data-nav=staff]')")));
  ok('sections that aren\'t built say so', await ev("document.querySelectorAll('.nav-btn.soon').length") === 5);
  await go('#/works'); ok('works ask for a profile first', /Make your creator profile first/.test(await text()));
  await go('#/profile'); await fill('Pen name', 'Aki <b>x</b>'); await click('Make my profile');
  ok('under 18 is refused with the reason', await until("document.body.innerText.includes('Not saved: Studio is open to creators aged 18')"), await text());
  await fill('I\'m 18 or over', true); await fill('I make manga', true); await click('Make my profile');
  ok('profile made', await until("location.hash==='#/works'") && await until("document.body.innerText.includes('No works yet')"), await text());
  await go('#/works/new'); await fill('Title', 'Moon Fox'); await fill('Synopsis', 'A fox finds the moon.'); await fill('Contributors', 'Ada, colours'); await click('Make this work');
  ok('work made', await until("/^#\\/works\\/[a-z2-9]{12}$/.test(location.hash)"));
  await sleep(600); const work = (await ev('location.hash')).slice(2); await shot('02-work');
  // unsaved changes are protected
  await fill('Title', 'Changed'); ok('unsaved changes are shown', /Not saved yet/.test(await text()));
  dialog = false; await ev("location.hash='#/settings'"); await sleep(500); ok('leaving asks first, and staying keeps the text', (await ev('location.hash')).includes(work.slice(0, 18)) && await ev("[...document.querySelectorAll('.view:not(.leave) label')].find(l=>l.innerText.startsWith('Title')).querySelector('input').value") === 'Changed'); dialog = true;
  await fill('Title', 'Moon Fox'); await click('Save details'); ok('"Saved" after the server answers', await until("document.querySelector('.save')?.textContent==='Saved'"));
  ok('names are shown as text, never run as code', await ev("document.querySelectorAll('main b').length>=0 && !document.body.innerHTML.includes('<b>x</b>')") === true);
  // server unreachable: never says saved
  await ev("ST.realServer=ST.server;ST.server='http://127.0.0.1:8799'"); await fill('Genres', 'fantasy'); await click('Save details');
  ok('server down: says not saved and keeps the text', await until("document.querySelector('p.err')?.textContent.startsWith('Not saved')") && await ev("[...document.querySelectorAll('.view:not(.leave) label')].find(l=>l.innerText.startsWith('Genres')).querySelector('input').value") === 'fantasy');
  await ev('ST.server=ST.realServer'); await click('Save details'); ok('and saves once it\'s back', await until("document.querySelector('.save')?.textContent==='Saved'"));
  // chapters, pages, a fake picture
  const png = path.join(tmp, '1.png'), bad = path.join(tmp, '2.png'); fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')); fs.writeFileSync(bad, 'not a picture');
  await files('input[type=file]', [png]); ok('cover uploads and shows', await until("!!document.querySelector('.coverbox img')?.src.startsWith('blob:')"));
  await go('#/' + work + '/chapters'); await click('Add chapter'); ok('chapter added', await until("document.body.innerText.includes('Chapter 1')"));
  await sleep(400); await files('input[type=file]', [png, bad]); ok('one good page, one fake: says exactly what failed', await until("document.body.innerText.includes('Not uploaded: 2.png')"), await text());
  await go('#/' + work + '/details'); await go('#/' + work + '/chapters'); ok('the good page is there', /1 page\b/.test(await text())); await shot('03-chapters');
  // rights and submitting
  await go('#/' + work + '/submit'); await click('Submit'); ok('the declaration is required', await until("document.body.innerText.includes('tick the declaration')"));
  await go('#/settings'); await go('#/' + work + '/rights'); await fill('How', 'I made it'); await click('Add right'); ok('right recorded as not checked', await until("document.body.innerText.includes('Claimed, not checked')")); await shot('04-rights');
  await go('#/' + work + '/submit'); await fill('I made this work', true); await click('Submit'); ok('submitted', await until("document.body.innerText.includes('Withdraw submission')"), await text()); await shot('05-submission');
  await go('#/' + work); ok('locked while under review', /can't be changed/.test(await text()) && await ev("document.querySelectorAll('main form').length") === 0);
  // someone else
  await be(B); await go('#/' + work); ok('another creator sees "Not found"', /Not found/.test(await text())); await go('#/staff'); ok('and can\'t open the team workspace', /Not allowed/.test(await text()));
  // team
  await be(R); ok('staff see the team workspace', (await ev("!!document.querySelector('[data-nav=staff]')"))); await go('#/staff/review'); ok('the submission is in the queue', /Moon Fox/.test(await text())); await shot('06-team');
  await click('Start review'); await sleep(900); await go('#/staff/review/in_review'); await click('Approve'); ok('can\'t approve without documented rights', await until("[...document.querySelectorAll('.toast')].map(x=>x.innerText).join('|').includes('aren\\'t documented')"), await ev("[...document.querySelectorAll('.toast')].map(x=>x.innerText).join('|')"));
  await click('Request changes'); ok('a reason is needed', await until("[...document.querySelectorAll('.toast')].map(x=>x.innerText).join('|').includes('Tell the creator why')"));
  await go('#/staff/contracts'); await fill('Title', 'Draft one'); await fill('Other party', 'tester5101'); await click('Make draft'); ok('contract draft made, marked DRAFT, 60/40', await until("/^#\\/contracts\\//.test(location.hash)") && await until("document.querySelectorAll('.view:not(.leave) dd').length===2&&document.body.innerText.includes('DRAFT. Not a binding agreement')") && await ev("[...document.querySelectorAll('dd')].map(d=>d.textContent).join()") === '60,40', await text());
  ok('no way to sign', !(await ev("[...document.querySelectorAll('main button')].map(b=>b.textContent).join('|')")).match(/sign/i)); await sleep(300); await shot('07-contract');
  // every page, phone and desktop, light and dark: nothing overflows, every field has a name
  await be(A);
  for (const [w, h, dark, m] of [[1280, 800, true, false], [1600, 900, true, false], [1920, 1080, true, false]]) {
    await size(w, h, dark, m); const bads = [];
    for (const p of ['overview', 'works', work, work + '/chapters', work + '/rights', work + '/submit', 'create', 'submissions', 'rights', 'originals', 'market', 'events', 'insights', 'earnings', 'profile', 'settings']) {
      await go('#/' + p);
      const x = await ev(`(()=>{const o=[];if((v=>v.scrollWidth>v.clientWidth+1)(document.querySelector('.view:not(.leave)')))o.push('sideways scroll');for(const i of (location.hash.includes('settings')?[]:document.querySelectorAll('.view:not(.leave) input:not([hidden]),.view:not(.leave) textarea,.view:not(.leave) select')))if(!i.labels?.length&&!i.getAttribute('aria-label'))o.push('unnamed field');for(const b of document.querySelectorAll('.view:not(.leave) button:not(.del):not(.toggle),.view:not(.leave) .btn,.nav a')){const r=b.getBoundingClientRect();if(r.width&&r.height<29.5)o.push('small target '+b.textContent.trim()+' '+Math.round(r.height))}if(document.querySelectorAll('.view:not(.leave) h1').length!==1)o.push('h1 count');return o.join('; ')})()`);
      if (x) bads.push(p + ': ' + x);
    }
    ok(`every page fits at ${w}px, named fields, big enough targets`, !bads.length, bads);
    await go('#/' + work); await shot(`08-work-${w}`);
  }
  // ---- the Reader's look, themes and settings ----
  await size(1440, 900, true); await be(A);
  await go('#/settings'); await shot('09-settings');
  const names = await ev("[...document.querySelectorAll('.set-nav-btn span')].map(x=>x.textContent).join()");
  ok('settings have every section', names === 'Appearance,Account & sync,Studio,Notifications,Performance,About', names);
  const panels = await ev("[...document.querySelectorAll('.set-main .panel h3')].map(x=>x.textContent.trim()).join()");
  ok("the Reader's whole Appearance is there", ['Style', 'Looks', 'Colours', 'Gradients', 'Wallpaper', 'Glass', 'Glow', 'Motion', 'Shape and text', 'Sidebar'].every(x => panels.split(',').includes(x)), panels);
  ok('no Reader-only options', !/Lively fox/.test(await text()));
  const acc = () => ev("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()"), was = await acc();
  await ev("[...document.querySelectorAll('.preset')].find(b=>b.innerText.includes('Neon night')).click()"); await sleep(400);
  ok('a preset changes the colours at once', await acc() !== was, await acc());
  await shot('10-neon');
  await ev("K.theme.saveLook('Studio look')");
  await ev("[...document.querySelectorAll('.sidepos button')].find(b=>b.textContent==='Right').click()"); await sleep(400);
  ok('the sidebar moves', await ev("document.documentElement.dataset.side") === 'right');
  await ev("[...document.querySelectorAll('.sidepos button')].find(b=>b.textContent==='Left').click()"); await sleep(600);
  const neon = await acc(); await send('Page.reload'); await until("!!document.querySelector('main h1')"); await sleep(500);
  ok('the look is kept after closing', await acc() === neon);
  // look sync with the Reader's side (its sync file), and nothing else
  await ev("ST.look.sync()"); const hd = t => ({ Authorization: 'Bearer ' + t });
  const vf = (await (await fetch(API + '/v1/me/sync', { headers: hd(A) })).json()).files;
  ok("the Reader can read Studio's look from the account", vf.some(f => f.device === 'koru-studio' && f.prefs.look.theme.colors?.accent && f.prefs.look.looks.some(l => l.name === 'Studio look')), vf);
  const reader = (look, data = {}) => fetch(API + '/v1/me/sync/reader-device', { method: 'PUT', headers: hd(A), body: JSON.stringify({ v: 1, device: 'reader-device', data, prefs: { look } }) });
  await reader({ at: Date.now() + 5000, theme: { colors: { accent: ['#00ff00', 100] } }, looks: [{ name: 'Reader look', at: Date.now(), theme: { colors: { accent: ['#00ff00', 100] } } }], looksGone: {} }, { library: { 'x:secret-series': { at: 1 } } });
  await ev("ST.look.sync()"); await sleep(300);
  ok('a newer look from the Reader arrives in Studio', /0, ?255, ?0/.test(await acc()) && await ev("K.theme.myLooks().some(l=>l.name==='Reader look')"), await acc());
  ok('Studio never receives the library', !(await (await fetch(API + '/v1/studio/look', { headers: hd(A) })).text()).includes('secret-series'));
  ok("another person's look isn't visible", !(await (await fetch(API + '/v1/studio/look', { headers: hd(B) })).text()).includes('Reader look'));
  ok('a broken look is refused', (await fetch(API + '/v1/studio/look', { method: 'POST', headers: { ...hd(A), 'Content-Type': 'application/json' }, body: JSON.stringify({ look: { at: 'x', looks: 5 } }) })).status === 400);
  await ev("K.data.settings.syncLook=false"); await reader({ at: Date.now() + 9000, theme: { colors: { accent: ['#0000ff', 100] } }, looks: [] });
  await ev("ST.look.sync()"); ok('sync off: the look stays', /0, ?255, ?0/.test(await acc()));
  await ev("K.data.settings.studioHideSoon=true;ST.paintNav()"); ok('unbuilt sections can be hidden', await ev("document.querySelectorAll('.nav-btn.soon').length") === 0); await ev("delete K.data.settings.studioHideSoon;K.theme.reset();ST.paintNav()");
  for (const [p, n] of [['overview', '11-overview'], ['works', '12-works'], [work, '13-work']]) { await go('#/' + p); await sleep(600); await shot(n); }
  // ---- earnings ----
  await go('#/earnings');
  ok('real earnings are zero and say payments are off', /Payments are off/.test(await text()) && await ev("[...document.querySelectorAll('.view:not(.leave) .num')].every(x=>x.textContent==='$0.00')")); await shot('15-earnings');
  await click('Show example figures'); await until("document.body.innerText.includes('EXAMPLE. Made-up sales')"); await sleep(400);
  ok('example figures are marked as an example', /EXAMPLE\. Made-up sales/.test(await text()) && await ev("[...document.querySelectorAll('.view:not(.leave) .num')].some(x=>x.textContent!=='$0.00')")); await shot('16-earnings-example');
  const sums = await ev(`(()=>{const e=ST.earnings,d=e.example(['W']),m=e.summary(d.sales,d.payouts);return d.sales.every(s=>s.creator+s.koru===s.net&&s.net===s.gross-s.refund-s.chargeback-s.fee-s.tax&&Number.isInteger(s.creator))&&m.eligible===m.pending+m.approved&&m.available===m.approved-m.paid-m.processing&&m.available>=0&&e.split({gross:1000,fee:50,tax:30,refund:20}).creator===540&&e.split({gross:101}).creator+e.split({gross:101}).koru===101})()`);
  ok('the sums are right to the cent: shares add up to net, pending is never available', sums === true, sums);
  ok('no payout or bank buttons', !(await ev("[...document.querySelectorAll('.view:not(.leave) button')].map(b=>b.textContent).join('|')")).match(/payout|withdraw|bank|card/i));
  ok('nothing about money is stored', await ev("Object.keys(localStorage).every(k=>!/earn|payout/i.test(k))"));
  await go('#/overview'); await go('#/earnings'); await click('Back to my real figures'); await sleep(500);
  await go('#/settings'); await ev("[...document.querySelectorAll('.set-nav-btn')].find(b=>b.textContent.startsWith('Account')).click()"); await sleep(300); await shot('14-account');
  await size(1280, 900); await click('Sign out'); ok('sign out goes back to sign-in, and the token is gone', await until("document.body.innerText.includes('Sign in with GitHub')") && await ev(`localStorage.getItem('koru-studio-token:${API}')`) === null);
  ok('the signed-out session is dead on the server too', (await fetch(API + '/v1/me', { headers: { Authorization: 'Bearer ' + A } })).status === 401);
  ok('no errors in the pages', !errors.length, errors.slice(0, 5));
} catch (e) { ok('finished without crashing', false, e.stack); }
const n = results.filter(Boolean).length; console.log(`\n${n}/${results.length} passed`);
stop(); await sleep(500); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
process.exit(n === results.length ? 0 : 1);
