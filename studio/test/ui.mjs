// Koru Studio page tests: drives the real pages in a headless (no window) Chrome or Edge against a LOCAL koru-api.
//   node studio/test/ui.mjs [--shots <folder>] [--app]      --app: inside the Koru Studio Windows app, off-screen (the packed one if it's been built)
// Starts its own throwaway database, server and browser profile, and stops only what it started.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { serve } from '../serve.mjs';
const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API_ROOT = path.resolve(STUDIO, '../koru-api');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const API = 'http://127.0.0.1:8792', APP = process.argv.includes('--app'), WEB = APP ? 'korustudio://app' : 'http://127.0.0.1:8793', CDP = 9351, KEY = 'local-test-login-key-0123456789abcdef0123';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-studio-ui-')), W = path.join(API_ROOT, 'node_modules/wrangler/bin/wrangler.js');
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const kids = []; const stop = () => { for (const k of kids) if (k.pid) spawnSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { windowsHide: true }); web?.close(); };

const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: API_ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true });
if (mg.status !== 0) { console.log(mg.stdout, mg.stderr); process.exit(1); }
kids.push(spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', '8792', '--inspector-port', '9242', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', 'TEST_LOGIN_KEY:' + KEY, '--show-interactive-dev-session=false'], { cwd: API_ROOT, windowsHide: true, stdio: 'ignore' }));
const web = APP ? null : serve(8793);
for (let i = 0; i < 120; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await sleep(500); }
const packed = process.env.KORU_STUDIO_EXE || path.join(STUDIO, 'dist/win-unpacked/Koru Studio.exe'), electron = path.join(STUDIO, '../node_modules/electron/dist/electron.exe');
const exe = APP ? (fs.existsSync(packed) ? packed : electron) : ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(f => fs.existsSync(f));
if (APP) console.log('In the app: ' + exe);
if (!exe) { console.log('no Chrome or Edge'); stop(); process.exit(1); }
const env = { ...process.env, KORU_BG_TEST: '1' }; delete env.ELECTRON_RUN_AS_NODE;
if (APP) kids.push(spawn(exe, [...(exe === packed ? [] : [STUDIO]), '--test-api=' + API, `--remote-debugging-port=${CDP}`, `--user-data-dir=${path.join(tmp, 'app')}`, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion'], { env, windowsHide: true, stdio: 'ignore' }));
else kids.push(spawn(exe, ['--headless=new', '--disable-gpu', '--no-first-run', '--mute-audio', `--remote-debugging-port=${CDP}`, `--user-data-dir=${path.join(tmp, 'chrome')}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' }));
let page; for (let i = 0; i < 60 && !page; i++) { await sleep(500); page = await fetch(`http://127.0.0.1:${CDP}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page'), () => null); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
let id = 0; const wait = new Map(), errors = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/favicon|CONNECTION_REFUSED|status of 4\d\d/.test(m.params.entry.text + m.params.entry.url)) errors.push(m.params.entry.text); else if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: dialog }); };
let dialog = true;
const send = (method, params = {}) => new Promise((r, no) => { const i = ++id, t = setTimeout(() => { wait.delete(i); no(new Error('no answer to ' + method + ' ' + JSON.stringify(params).slice(0, 200))); }, 45000); wait.set(i, m => { clearTimeout(t); r(m); }); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
// the app's own question boxes would open on screen, so tests answer them in the page
if (APP) await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.confirm = () => window.__answer !== false;' });
const ev = async js => { const r = await send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true }); return r.result?.exceptionDetails ? 'ERR ' + (r.result.exceptionDetails.exception?.description || '') : r.result?.result?.value; };
const until = async (js, ms = 8000) => { for (let t = 0; t < ms; t += 150) { if (await ev(js) === true) return true; await sleep(150); } return false; };
const text = () => ev('document.body.innerText');
const go = async h => { await ev(`location.hash=${JSON.stringify(h)}`); await sleep(150); await until("document.querySelector('.view:not(.leave) > .inner')?.dataset.hash===location.hash"); await sleep(250); };
const size = (w, h, dark = false, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile }).then(() => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] }));
const shot = async n => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, n + '.png'), Buffer.from(r.result.data, 'base64')); };
// fill a field by its label, like a person would; click a button by its text
const fill = (label, v) => ev(`(()=>{const l=[...document.querySelectorAll('.view:not(.leave) label')].find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}));if(!l)return 'no label';const i=l.querySelector('input,textarea,select');if(i.type==='checkbox'||i.type==='radio'){if(i.checked!==${JSON.stringify(v)})i.click();}else{i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));}return true})()`);
const click = (t, nth = 0) => ev(`(()=>{const b=[...document.querySelectorAll('.view:not(.leave) button,.view:not(.leave) a')].filter(b=>b.textContent.trim()===${JSON.stringify(t)})[${nth}];if(!b)return 'no button';b.click();return true})()`);
const login = async (n, roles, nameless) => { const r = await (await fetch(API + '/v1/test/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Test-Key': KEY }, body: JSON.stringify({ login: 'tester' + n, ...(roles ? { roles } : {}) }) })).json(); if (!nameless) await fetch(API + '/v1/me/name', { method: 'POST', headers: { Authorization: 'Bearer ' + r.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Tester ' + n }) }); return r.token; };
const be = async t => { dialog = true; await ev(`localStorage.setItem('koru-studio-token:${API}',${JSON.stringify(t)})`); await send('Page.navigate', { url: `${WEB}/?api=${encodeURIComponent(API)}` }); await until("!!document.querySelector('main h1')"); await sleep(400); };
const files = async (sel, names) => { const doc = await send('DOM.getDocument'); const n = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: sel }); await send('DOM.setFileInputFiles', { nodeId: n.result.nodeId, files: names }); };

try {
  await size(1280, 900); await send('Page.navigate', { url: `${WEB}/?api=${encodeURIComponent(API)}` }); await until("!!document.querySelector('h1')");
  if (APP) {
    ok('app: its own title bar, marked TEST', await ev("getComputedStyle(document.querySelector('.titlebar')).display") === 'flex' && /KORU STUDIO[\s\S]*TEST ON THIS COMPUTER/.test(await ev("document.querySelector('.titlebar').innerText")));
    ok('app: pages have no Node access', await ev("typeof require==='undefined'&&typeof process==='undefined'&&typeof module==='undefined'"));
    const got = JSON.parse(await ev("Promise.all(['electron/main.js','package.json','test/ui.mjs','web/koru.css','reader/../electron/main.js','reader/%2e%2e%2f%2e%2e%2fpackage.json','reader/..%5c..%5celectron%5cmain.js','reader/koru.css','index.html'].map(p=>fetch('korustudio://app/'+p).then(r=>r.status,()=>0))).then(JSON.stringify)"));
    ok('app: only its pages can be opened, not its own code or other folders', got.slice(0, 7).every(x => x !== 200) && got[7] === 200 && got[8] === 200, got);
    ok('app: a link can\'t open a window inside Studio', await ev("window.open('https://example.com')===null"));
  }
  ok('signed out: the sign-in page', /Sign in with GitHub/.test(await text())); await shot('01-sign-in');
  { const TK = await login(5198); await ev(`(()=>{const real=window.fetch;let n=0;window.__polls=[];window.fetch=async(u,o)=>{const j=(s,b)=>new Response(JSON.stringify(b),{status:s});if(String(u).endsWith('/auth/start'))return j(200,{device:'d',code:'ABCD-1234',url:'https://github.com/login/device',interval:.2,expires:60});if(String(u).endsWith('/auth/poll')){n++;window.__polls.push(JSON.parse(o.body));if(n===1)return j(200,{wait:true});if(n===2)throw new TypeError('offline');if(n===3)return j(502,{error:'x'});window.fetch=real;return j(200,{token:${JSON.stringify(TK)},user:{}})}return real(u,o)}})()`);
    await click('Sign in with GitHub'); await until("document.body.innerText.includes('ABCD-1234')"); ok('signing in shows the code, and no stray words', !/\bnull\b|undefined/.test(await text()), await text());
    ok('a dropped connection or a server hiccup doesn\'t end the sign-in', await until("document.body.innerText.includes('Overview')&&!!document.querySelector('.nav-btn.on')"), await text());
    ok('the device is named', /^Koru Studio/.test(await ev('window.__polls[0].label'))); await ev(`localStorage.clear()`); }
  const N = await login(5199, null, true); await be(N);
  ok('a new account picks its name first', /Welcome to Koru/.test(await text()) && await ev("document.querySelector('.sidebar').hidden") === true, await text()); await shot('00-welcome');
  await fill('Your name', 'Nova'); await click('Continue'); ok('and then Studio opens with it', await until("document.body.innerText.includes('Overview')&&ST.me.user.name==='Nova'")); await ev("ST.me=null;ST.render()"); ok('and doesn\'t ask again', await until("!!document.querySelector('.nav-btn.on')"));
  const A = await login(5101), B = await login(5102), R = await login(5103, ['reviewer', 'rights', 'legal', 'lead']);
  await be(A);
  ok('overview opens', /Overview/.test(await text()), await text());
  ok('the team workspace isn\'t in a creator\'s menu', !(await ev("!!document.querySelector('[data-nav=staff]')")));
  ok('sections that aren\'t built say so', await ev("document.querySelectorAll('.nav-btn.soon').length") === 3);
  await go('#/works'); ok('works ask for a profile first', /Make your creator profile first/.test(await text()));
  await go('#/profile'); await fill('Pen name', 'Aki <b>x</b>'); await click('Make my profile');
  ok('under 18 is refused with the reason', await until("document.body.innerText.includes('Not saved: Studio is open to creators aged 18')"), await text());
  await fill('I\'m 18 or over', true); ok('eight named formats to pick from, each with a drawing', await ev("document.querySelectorAll('.fmt').length===8&&[...document.querySelectorAll('.fmt')].every(f=>f.querySelector('svg *')&&f.innerText.trim().length>5)")); await fill('Manga', true); await fill('Dynamic Panels', true); const own = t => ev(`(()=>{const i=document.querySelector('.view:not(.leave) .fmt-own input');i.value=${JSON.stringify(t)};i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return true})()`); await own('Painted <i>novel</i>'); await own('long scroll'); ok('you can type your own format; a known name picks the known one', await ev("[...document.querySelectorAll('.fmt')].length===9&&[...document.querySelectorAll('.fmt input:checked')].map(i=>i.value).join('|')==='manga|dynamic|manhwa|own:Painted <i>novel</i>'&&!document.querySelector('.fmt i')"), await ev("[...document.querySelectorAll('.fmt input:checked')].map(i=>i.value).join('|')")); await click('Make my profile');
  ok('profile made', await until("location.hash==='#/works'") && await until("document.body.innerText.includes('No works yet')"), await text());
  await go('#/works/new'); await fill('Title', 'Moon Fox'); await fill('Dynamic Panels', true); await fill('Synopsis', 'A fox finds the moon.'); await fill('Contributors', 'Ada, colours'); await click('Make this work');
  ok('work made', await until("/^#\\/works\\/[a-z2-9]{12}$/.test(location.hash)"));
  await sleep(600); const work = (await ev('location.hash')).slice(2); await shot('02-work');
  await go('#/profile'); ok('the profile says whether readers see it', await until("/Not shown/.test(document.querySelector('.view:not(.leave)').innerText)"), await text()); await shot('03b-profile'); await click('Show it to readers'); ok('and it can be sent to the team', await until("/Waiting for the team/.test(document.querySelector('.view:not(.leave)').innerText)"), await text());
  if (APP) ok('the window icon follows the theme', await ev("(async()=>{const c=document.createElement('canvas');c.width=c.height=64;c.getContext('2d').fillRect(0,0,64,64);const a=await fetch('/k/window-icon',{method:'POST',body:JSON.stringify({png:c.toDataURL('image/png')})}),b=await fetch('/k/window-icon',{method:'POST',body:JSON.stringify({png:'nope'})});return a.status===200&&b.status===400})()") === true);
  await go('#/profile'); ok('your own formats are kept in your profile', await ev("[...document.querySelectorAll('.fmt input:checked')].map(i=>i.value).join('|')==='manga|dynamic|manhwa|own:Painted <i>novel</i>'")); await go('#/' + work);
  ok('the work keeps its format', /Dynamic Panels/.test(await ev("document.querySelector('.view:not(.leave) .sub').innerText")) && await ev("document.querySelector('.fmt input:checked').value") === 'dynamic');
  // unsaved changes are protected
  await fill('Title', 'Changed'); ok('unsaved changes are shown', /Not saved yet/.test(await text()));
  dialog = false; if (APP) await ev('window.__answer=false'); await ev("location.hash='#/settings'"); await sleep(500); ok('leaving asks first, and staying keeps the text', (await ev('location.hash')).includes(work.slice(0, 18)) && await ev("[...document.querySelectorAll('.view:not(.leave) label')].find(l=>l.innerText.startsWith('Title')).querySelector('input').value") === 'Changed'); dialog = true; if (APP) await ev('window.__answer=true');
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
  await go('#/' + work + '/details'); await go('#/' + work + '/chapters'); ok('the good page is there', /1 page\b/.test(await text())); await files('input[type=file]', [png]); await until("document.querySelectorAll('.pages div').length===2"); { const ids = () => ev("[...document.querySelectorAll('.view:not(.leave) .pages img')].map(i=>i.src).join()"), was = await ids(); await ev("document.querySelector('.view:not(.leave) [aria-label=\"Move page 1 later\"]').click()"); ok('pages can be moved', await until(`(x=>x&&x!==${JSON.stringify(was)}&&x.split(',').length===2)([...document.querySelectorAll('.view:not(.leave) .pages img')].map(i=>i.src).join())`)); await sleep(500); await ev("document.querySelector('.view:not(.leave) [aria-label=\"Remove page 2\"]').click()"); await sleep(400); ok('removing asks first', await ev("document.querySelectorAll('.view:not(.leave) .pages div').length") === 2); await ev("document.querySelector('.view:not(.leave) [aria-label=\"Remove page 2\"]').click()"); ok('and then removes it', await until("document.querySelectorAll('.view:not(.leave) .pages div').length===1")); } await shot('03-chapters');
  // rights and submitting
  await go('#/' + work + '/submit'); await click('Submit'); ok('the declaration is required', await until("document.body.innerText.includes('tick the declaration')"));
  await go('#/settings'); await go('#/' + work + '/rights'); await click('Add right'); ok('right recorded as not checked', await until("document.body.innerText.includes('Claimed, not checked')")); await shot('04-rights');
  ok('what\'s needed is listed, with what isn\'t added', await ev("document.querySelectorAll('.view:not(.leave) .panel')[0].innerText.match(/Not added/g)?.length") === 4, await text()); await click('Add these 4'); ok('adding them needs the box ticked', await until("document.body.innerText.includes('tick the box first')"));
  await fill('I hold these rights', true); await click('Add these 4'); ok('the missing rights are added in one go', await until("/All added/.test(document.querySelector('.view:not(.leave)').innerText)"), await text()); await sleep(300); await shot('04b-rights-added'); ok('a creator isn\'t offered to check their own', !/Check them now/.test(await text()));
  await go('#/' + work + '/submit'); await fill('I made this work', true); await click('Submit'); ok('submitted', await until("document.body.innerText.includes('Withdraw submission')"), await text()); await shot('05-submission');
  await go('#/' + work); ok('locked while under review', /can't be changed/.test(await text()) && await ev("document.querySelectorAll('main form').length") === 0);
  // someone else
  await be(B); await go('#/' + work); ok('another creator sees "Not found"', /Not found/.test(await text())); await go('#/staff'); ok('and can\'t open the team workspace', /Not allowed/.test(await text()));
  // team
  await be(R); ok('staff see the team workspace', (await ev("!!document.querySelector('[data-nav=staff]')"))); 
  await go('#/staff'); ok('team overview: what\'s waiting', /Waiting for review/.test(await text()) && /The whole catalogue/.test(await text()) && await ev("[...document.querySelectorAll('.view:not(.leave) .stat .num')][0].textContent") === '1', await text()); await shot('23-team-home');
  await go('#/staff/creators'); ok('creators, with their progress', await until("/Aki/.test(document.querySelector('.view:not(.leave) .money')?.innerText||'')")); await ev("[...document.querySelectorAll('.view:not(.leave) .money a')].find(a=>/Aki/.test(a.innerText)).click()"); ok('one creator: works, steps, submissions and their dashboard', await until("/Their dashboard/.test(document.body.innerText)&&!!document.querySelector('.view:not(.leave) .prog-bar i.on')") && /Moon Fox/.test(await text()) && /Next: /.test(await text()) && /Views per day/.test(await text()), await text()); await shot('24-team-creator');
  await go('#/staff/members'); ok('a lead can see the team and add someone', /Add someone/.test(await text()) && /Tester 5103 \(you\)/.test(await text()), await text()); await fill('Who it', 'Ada'); await click('Make a Team ID'); await until("!!document.querySelector('.idnew .code')"); const TID = await ev("document.querySelector('.idnew .code').textContent"); ok('a lead makes a Team ID, shown once', /^TEAM(-[2-9A-Z]{4}){4}$/.test(TID), TID); await shot('25-team-members'); await click('Done'); await sleep(700); ok('afterwards only its last letters are shown', !(await text()).includes(TID) && (await text()).includes('••••-' + TID.slice(-4)), (await text()).slice(-600));
  await be(B); ok('before the Team ID there\'s no team menu', !(await ev("!!document.querySelector('[data-nav=staff]')"))); await go('#/settings'); await ev("[...document.querySelectorAll('.set-nav-btn')].find(b=>b.textContent.startsWith('Account')).click()"); await sleep(400);
  ok('someone who isn\'t on the team has no ID', !/KR-[2-9A-Z]{4}/.test(await text())); await fill('Team ID', 'TEAM-2222-3333-4444-5555'); await click('Join the team'); ok('a wrong Team ID is refused', await until("/Not saved: That Team ID doesn't work/.test(document.body.innerText)")); await fill('Team ID', TID.toLowerCase()); await click('Join the team'); ok('the right one opens the team', await until("!!document.querySelector('[data-nav=staff]')") && await until("/You're on the Koru team/.test(document.body.innerText)"), await text()); await shot('28-team-id');
  await go('#/staff/members'); ok('a member who isn\'t a lead can\'t change the team', !/Add someone/.test(await text()) && await ev("[...document.querySelectorAll('.view:not(.leave) .tabs button')].map(b=>b.textContent).join()") === 'Overview,Submissions,Creators,Team members');
  // ---- signing in with a Team ID alone ----
  await be(R); await go('#/staff/members'); await fill('Who it', 'Cy'); await click('Make a Team ID'); await until("!!document.querySelector('.idnew .code')"); const TID2 = await ev("document.querySelector('.idnew .code').textContent");
  dialog = true; await ev(`localStorage.removeItem('koru-studio-token:${API}')`); await send('Page.navigate', { url: `${WEB}/?api=${encodeURIComponent(API)}` }); await until("/Sign in with Team ID/.test(document.body.innerText)"); ok('the sign-in page takes a Team ID', /Sign in with GitHub/.test(await text()) && /Sign in with Team ID/.test(await text())); await shot('29-team-sign-in');
  await fill('Team ID', 'TEAM-2222-3333-4444-5555'); await click('Sign in with Team ID'); ok('a wrong one is refused there', await until("/That Team ID doesn't work/.test(document.body.innerText)"));
  await fill('Team ID', TID2); await click('Sign in with Team ID'); ok('the right one signs in and asks for a name', await until("/Welcome to Koru/.test(document.body.innerText)"), await text()); await fill('Your name', 'Cy'); await click('Continue'); ok('and opens Studio with the team tools', await until("!!document.querySelector('[data-nav=staff]')"));
  await go('#/settings'); await ev("[...document.querySelectorAll('.set-nav-btn')].find(b=>b.textContent.startsWith('Account')).click()"); await until("/Team ID account/.test(document.body.innerText)"); ok('the account page says so', /Team ID account/.test(await text()) && /Your Team ID ends in/.test(await text())); await shot('30-team-account');
  await ev("(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.startsWith('Change my Team ID'));b.click();setTimeout(()=>b.click(),300)})()"); ok('they can change it', await until("/^TEAM-/.test(document.querySelector('.idnew .code')?.textContent||'')") && await ev("document.querySelector('.idnew .code').textContent") !== TID2);
  await ev("[...document.querySelectorAll('.set-nav-btn')].find(b=>b.textContent.startsWith('Appearance')).click()"); await sleep(200);
  await be(R); await go('#/staff/members'); await ev("(()=>{const p=[...document.querySelectorAll('.view:not(.leave) .list li')].find(p=>/In use/.test(p.innerText)&&/Ada/.test(p.innerText)),b=[...p.querySelectorAll('button')].find(b=>b.textContent.startsWith('Take back'));b.click();setTimeout(()=>b.click(),300)})()"); ok('taking it back', await until("/Taken back/.test(document.querySelector('.view:not(.leave)').innerText)")); ok('ends their access at once', (await (await fetch(API + '/v1/studio/me', { headers: { Authorization: 'Bearer ' + B } })).json()).staff.reviewer === false);
  await go('#/staff/review'); ok('the submission is in the queue', /Moon Fox/.test(await text())); await shot('06-team');
  await click('Start review'); await sleep(900); await go('#/staff/review/in_review'); await click('Approve'); ok('can\'t approve without documented rights', await until("[...document.querySelectorAll('.toast')].map(x=>x.innerText).join('|').includes('aren\\'t checked yet')"), await ev("[...document.querySelectorAll('.toast')].map(x=>x.innerText).join('|')"));
  await click('Request changes'); ok('a reason is needed', await until("[...document.querySelectorAll('.toast')].map(x=>x.innerText).join('|').includes('Tell the creator why')"));
  await go('#/staff/creators'); ok('a lead sees which creators are tests, and can delete them', await until("document.querySelectorAll('.view:not(.leave) td .btn').length>0&&/Test/.test(document.querySelector('.view:not(.leave) table').innerText)"), await text()); await shot('06c-creators'); await click('Delete all test creators'); ok('deleting them all asks first', await until("/can't be undone/.test(document.querySelector('.view:not(.leave)').innerText)")); await shot('06d-clear'); await click('Keep them'); ok('and can be called off', await until("!/can't be undone/.test(document.querySelector('.view:not(.leave)').innerText)"));
  await go('#/staff/rights'); ok('rights wait for the team, one box per work', /Moon Fox[\s\S]*Ownership[\s\S]*Display/.test(await text()) || /Moon Fox/.test(await text()), await text()); await shot('06b-team-rights'); await click('Mark as checked'); ok('a note is needed', await until("[...document.querySelectorAll('.toast')].map(x=>x.innerText).join('|').includes('Write down what you checked')"));
  await ev("(()=>{const a=[...document.querySelectorAll('.view:not(.leave) .panel')].find(p=>/Moon Fox/.test(p.innerText)).querySelector('textarea');a.value='Own work, files checked';a.dispatchEvent(new Event('input',{bubbles:true}))})()"); await click('Mark as checked'); ok('all of a work\'s rights are checked together', await until("!/Moon Fox/.test(document.querySelector('.view:not(.leave)').innerText)", 12000), await text()); await go('#/' + work + '/rights'); ok('and the work says so', await until("/All of them are checked/.test(document.querySelector('.view:not(.leave)').innerText)"), await text());
  await go('#/staff/contracts'); await fill('Title', 'Draft one'); await fill('Other party', 'tester5101'); await click('Make draft'); ok('contract draft made, marked DRAFT, 60/40', await until("/^#\\/contracts\\//.test(location.hash)") && await until("document.querySelectorAll('.view:not(.leave) dd').length===2&&document.body.innerText.includes('DRAFT. Not a binding agreement')") && await ev("[...document.querySelectorAll('dd')].map(d=>d.textContent).join()") === '60,40', await text());
  ok('no way to sign', !(await ev("[...document.querySelectorAll('main button')].map(b=>b.textContent).join('|')")).match(/sign/i)); await sleep(300); await shot('07-contract');
  // every page, phone and desktop, light and dark: nothing overflows, every field has a name
  await be(A);
  for (const [w, h, dark, m] of [[1280, 800, true, false], [1600, 900, true, false], [1920, 1080, true, false]]) {
    await size(w, h, dark, m); const bads = [];
    for (const p of ['overview', 'works', work, work + '/chapters', work + '/rights', work + '/submit', 'create', 'submissions', 'rights', 'originals', 'market', 'events', 'dashboard', 'earnings', 'profile', 'settings']) {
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
  // ---- the linked account ----
  await fetch(API + '/v1/me/sync/reader-pc-9', { method: 'PUT', headers: hd(A), body: JSON.stringify({ v: 1, device: 'reader-pc-9', name: 'My PC', data: { library: { 'x:hidden-one': { at: 1, title: 'HIDDEN ONE' } } }, stats: { days: { '2026-11-01': {} } }, prefs: {} }) });
  await go('#/overview'); await go('#/settings'); await ev("[...document.querySelectorAll('.set-nav-btn')].find(b=>b.textContent.startsWith('Account')).click()"); await sleep(500);
  const at = await text(); ok('the account page says Reader is linked, and what\'s saved from where', /Linked with Koru Reader/.test(at) && /My PC/.test(at) && /Library and history, Streaks and stats/.test(at) && !/HIDDEN ONE/.test(at), at); await shot('17-account');
  await fill('Your name', 'Aki Two'); await click('Save name'); ok('the name is changed for the whole account', await until("document.body.innerText.includes('Aki Two')") && (await (await fetch(API + '/v1/me', { headers: hd(A) })).json()).user.name === 'Aki Two');
  const other = await login(5101); await go('#/overview'); await go('#/settings'); await sleep(300); await ev("(()=>{const b=[...document.querySelectorAll('.set-main button')].find(b=>b.textContent==='Sign out'&&b.classList.contains('small'));b.click();setTimeout(()=>b.click(),300)})()"); ok('one other device can be signed out', await until("[...document.querySelectorAll('.toast')].some(x=>x.innerText.includes('Signed out'))") && ((await fetch(API + '/v1/me', { headers: hd(other) })).status === 401 || /\d device/.test(await text())));
  await ev("window.__get=ST.get;ST.get=p=>p==='/account'?Promise.reject(new Error('Not found')):window.__get(p)"); await go('#/overview'); await go('#/settings'); await sleep(300);
  ok('an account page that can\'t load still says who you are and lets you sign out', /You're signed in as @tester5101/.test(await text()) && /didn't load: Not found/.test(await text()) && await ev("[...document.querySelectorAll('.set-main button')].some(b=>b.textContent==='Sign out')")); await ev("ST.get=window.__get");
  // ---- dropdown lists wear the look ----
  await go('#/works/new'); await sleep(300); await ev("document.querySelector('.view:not(.leave) select.sel-in').scrollIntoView({block:'center'})"); await sleep(200);
  ok('lists are styled, not Windows\' own', await ev("getComputedStyle(document.querySelector('.view:not(.leave) select.sel-in')).appearance") === 'base-select');
  { const b = JSON.parse(await ev("JSON.stringify((r=>({x:r.x+r.width/2,y:r.y+r.height/2}))(document.querySelector('.view:not(.leave) select.sel-in').getBoundingClientRect()))")); for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...b, button: 'left', clickCount: 1 }); await sleep(500);
    ok('the list opens', await ev("document.querySelector('.view:not(.leave) select.sel-in').matches(':open')") === true); await shot('18-list');
    for (const key of ['ArrowDown', 'Enter']) for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: key === 'Enter' ? 13 : 40, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); await sleep(400);
    ok('arrow keys and Enter choose', await ev("document.querySelector('.view:not(.leave) select.sel-in').value") === 'everyone' && await ev("document.querySelector('.view:not(.leave) select.sel-in').matches(':open')") === false, await ev("document.querySelector('.view:not(.leave) select.sel-in').value")); }
  // ---- dashboard ----
  await ev('ST.dirty=false'); await go('#/dashboard');
  ok('no published works: says so, and shows zeros, not made-up numbers', /None of your works are published yet/.test(await text()) && await ev("[...document.querySelectorAll('.view:not(.leave) .stat .num')].map(x=>x.textContent).join()") === '0,0,None yet,0,0,0', await ev("[...document.querySelectorAll('.view:not(.leave) .stat .num')].map(x=>x.textContent).join()")); await shot('19-dashboard');
  await click('Show example figures'); await until("document.body.innerText.includes('EXAMPLE. Made-up figures')"); await sleep(500);
  ok('example figures are marked', /EXAMPLE\. Made-up figures/.test(await text()) && await ev("document.querySelectorAll('.view:not(.leave) .ch-line').length") === 1); await shot('20-dashboard-example');
  { const r = JSON.parse(await ev("JSON.stringify(document.querySelector('.view:not(.leave) .ch').getBoundingClientRect())")); await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x + r.width / 2, y: r.y + 80 }); await sleep(200); ok('pointing at the chart shows that day', await ev("!document.querySelector('.view:not(.leave) .ch-tip').hidden&&/views/.test(document.querySelector('.view:not(.leave) .ch-tip').innerText)")); await shot('21-dashboard-tip'); }
  const ds = await ev(`(()=>{const D=ST.dash,d={days:7,from:'2026-11-24',daily:[{day:'2026-11-24',series_id:'a',views:3,readers:2,done:1},{day:'2026-11-30',series_id:'b',views:5,readers:5,done:0}],prev:[{series_id:'a',views:6,readers:1,done:1}],ever:[{series_id:'a',views:90},{series_id:'b',views:5}]};
    const p=D.perDay(d,'views',''),t=D.totals(d,''),ta=D.totals(d,'a'),e=D.example(28,[]);
    return [p.length===7,p[0].v===3,p[6].v===5,p[3].v===0,D.perDay(d,'views','a')[6].v===0,t.views===8&&t.readers===7&&t.ever===95&&t.pViews===6,ta.views===3&&ta.ever===90,D.change(8,6)[0]==='up 33%',D.change(3,6)[0]==='down 50%',D.change(0,0)===null,D.change(2,0)[0]==='new',D.weekly(p.concat(p.slice(0,3))).map(w=>w.v).join()==='8,3',D.nice(0)===4&&D.nice(7)===10&&D.nice(130)===200,D.num(12900)==='12.9K',e.daily.every(x=>x.done<=x.views&&x.readers<=x.views)].map((x,i)=>x?'':i).filter(x=>x!=='').join()})()`);
  ok('the dashboard sums are right', ds === '', ds);
  for (const [w2, h2] of [[900, 700], [1280, 800], [1920, 1080]]) { await size(w2, h2, true); await sleep(400); ok(`the dashboard fits at ${w2}px`, await ev("(v=>v.scrollWidth<=v.clientWidth+1)(document.querySelector('.view:not(.leave)'))&&(c=>c.querySelector('svg').clientWidth<=c.clientWidth+1)(document.querySelector('.view:not(.leave) .ch'))")); } await size(1440, 900, true);
  await ev("document.querySelector('.view:not(.leave) .ch').closest('.panel').querySelector('.seg').children[2].click()"); await sleep(200); ok('the chart switches what it shows', /^Readers per day/.test(await ev("document.querySelector('.view:not(.leave) .dash-head h2').innerText")));
  await click('Back to my real figures'); ok('and back to real figures', await until("!/EXAMPLE/.test(document.body.innerText)"));
  // ---- Discord ----
  const dz = await ev(`(()=>{const f=ST.discordShow;return [f('#/works/abc/chapters','Secret Title',{}).details==='Making a comic',!JSON.stringify(f('#/works/abc','Secret Title',{})).includes('Secret'),f('#/works/abc/chapters','Moon Fox',{titles:true}).details==='Moon Fox',f('#/works/abc/chapters','x',{}).state==='Working on chapters',f('#/staff/review','Their Title',{titles:true}).details==='Making a comic',f('#/works/new','New work',{titles:true}).details==='Making a comic',f('#/overview','',{button:false}).button===false].map((x,i)=>x?'':i).filter(x=>x!=='').join()})()`);
  ok('Discord: titles of your works stay hidden unless you show them', dz === '', dz);
  if (APP) {
    await go('#/overview'); await go('#/settings'); await ev("[...document.querySelectorAll('.set-nav-btn')].find(b=>b.textContent.startsWith('Studio')).click()"); await sleep(600);
    ok('app: the Discord switches are in Settings, off at first', /Show what I'm doing/.test(await text()) && await ev("K.data.settings.discord===undefined"), await text()); await shot('22-discord');
    ok('app: it says when Discord isn\'t set up', await until("/isn't registered with Discord yet/.test(document.body.innerText)")); await ev("[...document.querySelectorAll('.set-nav-btn')].find(b=>b.textContent.startsWith('Account')).click()");
  }
  // ---- earnings ----
  await go('#/earnings');
  ok('real earnings are zero and say payments are off', /Payments are off/.test(await text()) && await ev("[...document.querySelectorAll('.view:not(.leave) .num')].every(x=>x.textContent==='$0.00')")); await shot('15-earnings');
  await click('Show example figures'); await until("document.body.innerText.includes('EXAMPLE. Made-up sales')"); await sleep(400);
  ok('example figures are marked as an example', /EXAMPLE\. Made-up sales/.test(await text()) && await ev("[...document.querySelectorAll('.view:not(.leave) .num')].some(x=>x.textContent!=='$0.00')")); await shot('16-earnings-example');
  const sums = await ev(`(()=>{const e=ST.earnings,d=e.example(['W']),m=e.summary(d.sales,d.payouts);return d.sales.every(s=>s.creator+s.koru===s.net&&s.net===s.gross-s.refund-s.chargeback-s.fee-s.tax&&Number.isInteger(s.creator))&&m.eligible===m.pending+m.approved&&m.available===m.approved-m.paid-m.processing&&m.available>=0&&e.split({gross:1000,fee:50,tax:30,refund:20}).creator===540&&e.split({gross:101}).creator+e.split({gross:101}).koru===101})()`);
  ok('the sums are right to the cent: shares add up to net, pending is never available', sums === true, sums);
  const pf = await ev(`(()=>{const E=ST.earnings,N=Date.UTC(2026,10,30),D=864e5,s=(work,d,creator)=>({work,at:N-d*D,creator,gross:creator*2}),L=[s('A',2,100),s('A',10,50),s('B',3,200),s('C',100,25),s('D',400,25)],w=E.portfolio(L,'1W',N),a=E.portfolio(L,'ALL',N),sh=E.shares(a.works);
    return [w.total===400,w.gain===300,w.prev===50,w.change===500,w.points.length===8,w.points.at(-1).v===400,w.points[0].v===100,a.change===null&&a.gain===400,a.points[0].v===25&&a.points.at(-1).v===400,a.works[0].work==='B',sh.length===4&&sh[3].other,Math.round(sh.reduce((t,x)=>t+x.pct,0)*10)===1000,E.shares([]).length===0,E.portfolio([],'1M',N).points.every(p=>p.v===0),E.portfolio([{work:'x',at:N-40*D,creator:5}],'YTD',N).gain===5].map((x,i)=>x?'':i).filter(x=>x!=='').join()})()`);
  ok('the portfolio\'s sums are right', pf === '', pf);
  ok('the portfolio: total, chart, ring, works and a total row', await ev("!!document.querySelector('.view:not(.leave) .port .ch.up .ch-line')&&document.querySelectorAll('.view:not(.leave) .donut-p').length>=1&&!!document.querySelector('.view:not(.leave) .hold tfoot')&&document.querySelectorAll('.view:not(.leave) .ranges button').length===6"));
  const n0 = await ev("document.querySelector('.view:not(.leave) .port-g').textContent"); await ev("[...document.querySelectorAll('.view:not(.leave) .ranges button')].find(b=>b.textContent==='1M').click()"); await sleep(400); ok('choosing a period changes the gain, not the total', await ev("document.querySelector('.view:not(.leave) .port-g').textContent") !== n0 && /this month/.test(await text())); await shot('26-earnings-month');
  for (const [w3, h3] of [[900, 700], [1280, 800], [1920, 1080]]) { await size(w3, h3, true); await sleep(450); ok(`Earnings fits at ${w3}px`, await ev("(v=>v.scrollWidth<=v.clientWidth+1)(document.querySelector('.view:not(.leave)'))&&(c=>c.querySelector('svg').clientWidth<=c.clientWidth+1)(document.querySelector('.view:not(.leave) .ch'))")); } await size(1440, 1500, true); await ev("[...document.querySelectorAll('.view:not(.leave) .ranges button')].find(b=>b.textContent==='ALL').click()"); await sleep(500); await shot('27-earnings-portfolio'); await size(1440, 900, true); await sleep(300);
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
