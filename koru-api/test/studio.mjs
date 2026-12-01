// Tests for Koru Studio's routes: profiles, works, private files, submissions, rights records, draft contracts, permissions.
//   node test/studio.mjs                 local (starts wrangler dev on this PC with its own throwaway database)
//   node test/studio.mjs --remote <url>  against the TEST server (needs %USERPROFILE%\.koru-secrets\test-login.key)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = 8791;
const i = process.argv.indexOf('--remote'), REMOTE = i > 0 ? process.argv[i + 1] : null;
const API = (REMOTE || `http://127.0.0.1:${PORT}`).replace(/\/+$/, '');
const KEY = REMOTE ? fs.readFileSync(path.join(os.homedir(), '.koru-secrets', 'test-login.key'), 'utf8').trim() : 'local-test-login-key-0123456789abcdef0123';
const results = [], ok = (name, cond, extra = '') => { results.push({ name, pass: !!cond, extra }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + JSON.stringify(extra)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(t, p, { method = 'GET', body, raw, type, headers = {} } = {}) {
  const r = await fetch(API + p, { method, headers: { 'Content-Type': type || 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
}
const run = Date.now() % 800000; let n = 0;
async function signIn(roles) {
  const r = await api(null, '/v1/test/login', { method: 'POST', body: { login: 'tester' + (run + ++n), ...(roles ? { roles } : {}) }, headers: { 'X-Test-Key': KEY } });
  if (!r.token) throw new Error('login ' + JSON.stringify(r)); return { ...r.user, token: r.token };
}
const S = '/v1/studio', post = (u, p, body) => api(u.token, S + p, { method: 'POST', body }), get = (u, p) => api(u.token, S + p);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);

async function tests() {
  ok('signed out: 401', (await api(null, S + '/me')).status === 401);
  ok('only under /v1', (await api((await signIn()).token, '/studio/me')).status === 404);
  const a = await signIn(), b = await signIn(), rev = await signIn(['reviewer']), rig = await signIn(['rights']), leg = await signIn(['legal']);
  ok('same person in Reader and Studio', (await get(a, '/me')).user?.id === (await api(a.token, '/v1/me')).user?.id);

  // ---- profile ----
  ok('a work needs a creator profile first', (await post(a, '/series', { title: 'x', format: 'manga' })).status === 403);
  ok('under 18: not open', (await post(a, '/profile', { pen_name: 'Aki', adult: false })).status === 403);
  ok('a pen name is needed', (await post(a, '/profile', { pen_name: ' ', adult: true })).status === 400);
  const pr = await post(a, '/profile', { pen_name: 'Aki', bio: 'hi', adult: true, formats: ['manga', 'evil'], links: ['https://example.com/a', 'javascript:alert(1)', 'http://plain.example'] });
  ok('profile saved; only https links, known formats', pr.profile?.pen_name === 'Aki' && pr.profile.links.length === 1 && pr.profile.formats.join() === 'manga', pr);
  await post(b, '/profile', { pen_name: 'Bo', adult: true });
  for (const s of [rev, rig]) await post(s, '/profile', { pen_name: 'Staff', adult: true });

  // ---- works and permissions ----
  ok('format is checked', (await post(a, '/series', { title: 'x', format: 'novel' })).status === 400);
  for (const f of ['pages', 'dynamic', 'splash', 'strip', 'cinema', 'mixed']) { const x = await post(a, '/series', { title: 'F ' + f, format: f }); ok('format ' + f, x.series?.format === f && x.series.reads === (['cinema', 'mixed'].includes(f) ? 'scroll' : 'pages') && !('layout' in x.series), x); }
  const ownF = await post(a, '/series', { title: 'Own', format: 'own:  Painted   novel ', reads: 'scroll' }); ok('a format they named themselves', ownF.series?.format === 'own:Painted novel' && ownF.series.reads === 'scroll' && (await post(a, '/series', { title: 'x', format: 'own:   ' })).status === 400, ownF);
  ok('own formats in the profile too, cleaned and limited', (await post(a, '/profile', { pen_name: 'Aki', formats: ['manga', 'own:Zine', 'own:Zine', 'own:' + 'x'.repeat(90), 'own: ', 7, 'evil'] })).profile.formats.join('|') === 'manga|own:Zine|own:' + 'x'.repeat(30));
  ok('made-up formats are refused', (await post(a, '/series', { title: 'x', format: 'toString' })).status === 400 && (await post(a, '/series', { title: 'x', format: ['manga'] })).status === 400 && (await post(a, '/series', { title: 'x' })).status === 400);
  const acc0 = await get(a, '/account'); ok('a new account: nothing linked yet', acc0.user?.named === false && acc0.devices.length === 0, acc0);
  await api(a.token, '/v1/me/name', { method: 'POST', body: { name: 'Aki R' } });
  await api(a.token, '/v1/me/sync/reader-pc-1', { method: 'PUT', body: { v: 1, device: 'reader-pc-1', name: 'PC', at: Date.now(), data: { library: { 'x:secret-title': { at: 1, title: 'SECRET' } }, read: {} }, removed: {}, stats: { days: { '2026-11-30': { ms: 5 } } }, prefs: { look: { at: 1, theme: {}, looks: [], looksGone: {} } } } });
  const acc = await get(a, '/account'), dv = acc.devices?.[0];
  ok('the linked account: name, device and what kinds are saved', acc.user?.named === true && acc.user.name === 'Aki R' && dv?.name === 'PC' && dv.at > 0 && dv.has.look && dv.has.library && dv.has.streaks && !dv.has.sources && !dv.studio, acc);
  ok('never what\'s in it', !/SECRET|secret-title|2026-11-30/.test(JSON.stringify(acc)), acc);
  ok('another person sees nothing of it', (await get(b, '/account')).devices?.length === 0 && (await api(null, '/v1/studio/account')).status === 401);
  const w = (await post(a, '/series', { title: 'Moon Fox', format: 'manhwa', synopsis: 's', contributors: [{ name: 'Z', role: 'ink' }] })).series;
  ok('make a work', w?.title === 'Moon Fox' && w.contributors[0].name === 'Z', w);
  ok('listed for the owner only', (await get(a, '/series')).series.length === 8 && (await get(b, '/series')).series.length === 0);
  ok('another creator can\'t open it', (await get(b, '/series/' + w.id)).status === 404);
  ok('another creator can\'t change it', (await post(b, '/series/' + w.id, { title: 'hacked', format: 'manga' })).status === 404);
  ok('a reviewer can\'t open a draft that isn\'t submitted, or change it', (await get(rev, '/series/' + w.id)).status === 404 && (await post(rev, '/series/' + w.id, { title: 'hacked', format: 'manga' })).status === 404);
  const ch = (await post(a, `/series/${w.id}/chapters`, { number: 1, title: 'One' })).chapter;
  ok('add a chapter', ch?.number === 1);
  ok('no duplicate chapter numbers', (await post(a, `/series/${w.id}/chapters`, { number: 1 })).status === 409);
  ok('another creator can\'t add chapters', (await post(b, `/series/${w.id}/chapters`, { number: 2 })).status === 404);

  // ---- private files ----
  const up = (u, q, raw = PNG, type = 'image/png') => api(u.token, `${S}/series/${w.id}/files?${q}`, { method: 'POST', raw, type });
  const f = (await up(a, 'role=page&chapter=' + ch.id)).file;
  ok('upload a page', f?.pos === 1, f);
  ok('fake picture refused', (await up(a, 'role=page&chapter=' + ch.id, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).status === 415);
  ok('other types refused', (await up(a, 'role=cover', PNG, 'image/svg+xml')).status === 415);
  ok('a page needs a chapter of this work', (await up(a, 'role=page&chapter=aaaaaaaaaaaa')).status === 400);
  ok('another creator can\'t upload here', (await up(b, 'role=cover')).status === 404);
  const c1 = (await up(a, 'role=cover')).file, c2 = (await up(a, 'role=cover')).file;
  ok('a new cover replaces the old one', c2 && (await get(a, '/series/' + w.id)).files.filter(x => x.role === 'cover').length === 1 && (await get(a, '/files/' + c1.id)).status === 404);
  const raw = u => fetch(API + S + '/files/' + f.id, u ? { headers: { Authorization: 'Bearer ' + u.token } } : {}).then(r => r.arrayBuffer().then(x => ({ s: r.status, n: x.byteLength, c: r.headers.get('cache-control') })));
  const mine = await raw(a);
  ok('the owner opens the page, never cached publicly', mine.s === 200 && mine.n === PNG.length && /no-store/.test(mine.c), mine);
  ok('a reviewer can\'t before it\'s submitted', (await raw(rev)).s === 404);
  ok('another creator, or no sign-in, can\'t', (await raw(b)).s === 404 && (await raw(null)).s === 401);
  ok('not reachable as a public picture', (await fetch(API + '/v1/media/' + f.id)).status === 404);

  // ---- rights and submissions ----
  ok('submitting needs an ownership record', (await post(a, `/series/${w.id}/submit`, { track: 'independent' })).status === 400);
  const addR = (u, k, x = {}) => post(u, `/series/${w.id}/rights`, { right_kind: k, holder: 'Aki', ...x });
  ok('creator claims ownership', (await addR(a, 'ownership', { basis: 'own work' })).rights?.[0]?.status === 'claimed');
  ok('another creator can\'t add rights', (await addR(b, 'ownership')).status === 404);
  ok('unknown right refused', (await addR(a, 'everything')).status === 400);
  ok('a creator can\'t mark their own right documented', (await post(a, '/staff/rights/' + (await get(a, '/series/' + w.id)).rights[0].id, { status: 'documented', evidence: 'x' })).status === 403);
  const sub = (await post(a, `/series/${w.id}/submit`, { track: 'independent', pitch: 'please' })).submission;
  ok('submit', sub?.status === 'submitted', sub);
  ok('now a reviewer opens it and its page, and can\'t change it', (await get(rev, '/series/' + w.id)).status === 200 && (await raw(rev)).s === 200 && (await post(rev, '/series/' + w.id, { title: 'hacked', format: 'manga' })).status === 404);
  ok('no second open submission', [400, 409].includes((await post(a, `/series/${w.id}/submit`, { track: 'independent' })).status));
  ok('locked while with reviewers', (await post(a, '/series/' + w.id, { title: 'new', format: 'manga' })).status === 409);
  ok('a creator can\'t review', (await post(a, '/staff/submissions/' + sub.id, { status: 'in_review' })).status === 403);
  ok('rights staff can\'t review either', (await post(rig, '/staff/submissions/' + sub.id, { status: 'in_review' })).status === 403);
  ok('the reviewer sees it in the queue', (await get(rev, '/staff/submissions')).submissions.some(x => x.id === sub.id));
  ok('no skipping straight to accepted', (await post(rev, '/staff/submissions/' + sub.id, { status: 'accepted' })).status === 409);
  ok('take it into review', (await post(rev, '/staff/submissions/' + sub.id, { status: 'in_review' })).submission?.status === 'in_review');
  const blocked = await post(rev, '/staff/submissions/' + sub.id, { status: 'accepted' });
  ok('can\'t accept without documented rights', blocked.status === 409 && /ownership/.test(blocked.error), blocked);
  ok('asking for changes needs a reason', (await post(rev, '/staff/submissions/' + sub.id, { status: 'changes' })).status === 400);
  await post(rev, '/staff/submissions/' + sub.id, { status: 'changes', note: 'Please add rights' });
  ok('the creator can edit again and is notified', (await post(a, '/series/' + w.id, { title: 'Moon Fox 2', format: 'manhwa' })).status === 200 && (await api(a.token, '/v1/notifications')).items?.some(x => x.kind === 'studio'));
  for (const k of ['publishing', 'distribution', 'hosting']) await addR(a, k);
  await addR(a, 'display', { ends: Date.now() - 1000 });
  ok('resubmit keeps the same submission', (await post(a, `/series/${w.id}/submit`, { track: 'independent' })).submission?.id === sub.id);
  await post(rev, '/staff/submissions/' + sub.id, { status: 'in_review' });
  const rows = (await get(rig, '/series/' + w.id)).rights;
  ok('checking needs written evidence', (await post(rig, '/staff/rights/' + rows[0].id, { status: 'documented' })).status === 400);
  for (const r of rows) await post(rig, '/staff/rights/' + r.id, { status: 'documented', evidence: 'checked the files' });
  const still = await post(rev, '/staff/submissions/' + sub.id, { status: 'accepted' });
  ok('an expired right doesn\'t count', still.status === 409 && /display/.test(still.error) && !/hosting/.test(still.error), still);
  const added = (await addR(a, 'display')).rights.filter(r => r.right_kind === 'display' && r.status === 'claimed')[0];
  await post(rig, '/staff/rights/' + added.id, { status: 'documented', evidence: 'ok' });
  const two = await Promise.all([post(rev, '/staff/submissions/' + sub.id, { status: 'accepted' }), post(rev, '/staff/submissions/' + sub.id, { status: 'declined', note: 'no' })]);
  ok('two decisions at once: only one counts', two.filter(x => x.status === 200).length === 1, two.map(x => x.status));
  ok('the history is kept', (await get(a, '/submissions/' + sub.id)).events?.length === 6, (await get(a, '/submissions/' + sub.id)).events?.map(e => e.to_status));
  const rw = (await post(rev, '/series', { title: 'Own', format: 'manga' })).series;
  await post(rev, `/series/${rw.id}/chapters`, { number: 1 }); await post(rev, `/series/${rw.id}/rights`, { right_kind: 'ownership', holder: 'me' });
  const own = (await post(rev, `/series/${rw.id}/submit`, { track: 'independent' })).submission;
  ok('nobody reviews their own work', (await post(rev, '/staff/submissions/' + own.id, { status: 'in_review' })).status === 403);
  const boss = await signIn(['lead', 'reviewer', 'rights', 'publisher']); await post(boss, '/profile', { pen_name: 'Boss', adult: true });
  const bw = (await post(boss, '/series', { title: 'Boss work', format: 'manga' })).series; await post(boss, `/series/${bw.id}/chapters`, { number: 1 }); await post(boss, `/series/${bw.id}/rights`, { right_kind: 'ownership', holder: 'me' });
  const bs = (await post(boss, `/series/${bw.id}/submit`, { track: 'independent' })).submission, br = (await get(boss, '/series/' + bw.id)).rights?.[0];
  ok('a lead can review their own work', (await post(boss, '/staff/submissions/' + bs?.id, { status: 'in_review' })).status === 200, bs);
  ok('and check its rights', (await post(boss, '/staff/rights/' + br?.id, { status: 'documented', evidence: 'mine' })).status === 200, br);
  ok('but can\'t skip the rights needed for approval', (await post(boss, '/staff/submissions/' + bs?.id, { status: 'accepted' })).status === 409);
  ok('withdraw', (await post(rev, `/submissions/${own.id}/withdraw`)).submission?.status === 'withdrawn');

  // ---- draft contracts ----
  const mk = (u, x) => post(u, '/staff/contracts', { kind: 'independent', title: 'Moon Fox draft', series_id: w.id, party_login: a.login, ...x });
  ok('only legal staff make drafts', (await mk(a)).status === 403 && (await mk(rev)).status === 403);
  ok('fields that don\'t belong are refused', (await mk(leg, { fields: { budget_approval: 'x' } })).status === 400);
  ok('another split needs a written exception', (await mk(leg, { fields: { creator_share: '70', koru_share: '30' } })).status === 400);
  ok('shares add up to 100', (await mk(leg, { fields: { creator_share: '60', koru_share: '60' } })).status === 400);
  const k = await mk(leg);
  const kd = await get(leg, '/contracts/' + k.id);
  ok('60/40 by default, with the draft notice', kd.versions?.[0].fields.creator_share === '60' && kd.versions[0].fields.koru_share === '40' && /DRAFT/.test(kd.notice), kd);
  const orig = await get(leg, '/contracts/' + (await mk(leg, { kind: 'originals' })).id);
  ok('Originals: no default percentage', orig.versions?.[0].fields.creator_share === undefined && orig.contract.kind === 'originals');
  ok('the creator can\'t see an unshared draft', (await get(a, '/contracts/' + k.id)).status === 404);
  ok('signing isn\'t possible', (await post(leg, `/staff/contracts/${k.id}/status`, { status: 'signed' })).status === 400);
  await post(leg, `/staff/contracts/${k.id}/status`, { status: 'shared' });
  ok('shared: the creator sees it, others don\'t', (await get(a, '/contracts/' + k.id)).status === 200 && (await get(b, '/contracts/' + k.id)).status === 404);
  ok('a new version', (await post(leg, `/staff/contracts/${k.id}/version`, { base: 1, fields: { territory: 'worldwide' }, note: 'secret note' })).version === 2);
  ok('a stale save is refused', (await post(leg, `/staff/contracts/${k.id}/version`, { base: 1, fields: {} })).status === 409);
  ok('changed terms go back to draft', (await get(a, '/contracts/' + k.id)).status === 404);
  await post(leg, `/staff/contracts/${k.id}/status`, { status: 'shared' });
  const seen = await get(a, '/contracts/' + k.id);
  ok('the creator sees only the shared version, without team notes', seen.versions?.length === 1 && seen.versions[0].version === 2 && !JSON.stringify(seen).includes('secret note'), seen);
  ok('every version is kept', (await get(leg, '/contracts/' + k.id)).versions.length === 2);
  ok('staff pages refuse a creator', (await get(a, '/staff/submissions')).status === 403 && (await get(a, '/staff/rights')).status === 403);
  // deleting for good: leads only, test things and their own only, nothing public
  const real = { w: bw.id };
  ok('only a lead can delete a work', (await post(rev, '/staff/works/' + real.w + '/delete')).status === 403);
  ok('only a lead can delete a test creator', (await post(rev, '/staff/creators/' + boss.id + '/delete')).status === 403 && (await post(rev, '/staff/test/clear')).status === 403);
  const tc = await signIn(); await post(tc, '/profile', { pen_name: 'Gone Soon', adult: true }); const tw = (await post(tc, '/series', { title: 'Gone work', format: 'manga' })).series; await post(tc, `/series/${tw.id}/chapters`, { number: 1 }); await post(tc, `/series/${tw.id}/rights`, { right_kind: 'ownership', holder: 'x' });
  ok('a lead deletes a test work, with everything in it', (await post(boss, '/staff/works/' + tw.id + '/delete')).ok === true && (await get(tc, '/series/' + tw.id)).status === 404);
  ok('deleting it again: not found', (await post(boss, '/staff/works/' + tw.id + '/delete')).status === 404);
  ok('a lead can\'t delete themselves', (await post(boss, '/staff/creators/' + boss.id + '/delete')).status === 403);
  await post(tc, '/series', { title: 'Gone work 2', format: 'manga' });
  const crew = await api(tc.token, '/v1/crews', { method: 'POST', body: { name: 'Test crew' } }); ok('(the test creator also owns a chat)', crew.status === 200 || crew.status === 201, crew);
  ok('a lead deletes a test creator', (await post(boss, '/staff/creators/' + tc.id + '/delete')).works === 1);
  ok('and that sign-in is dead', (await get(tc, '/me')).status === 401);
  { // a real person (here: a Team ID account) is never deleted, nor their work
    const tid = (await post(boss, '/staff/team/ids', { roles: ['reviewer'], note: 'real' })).id, me2 = await api(null, '/v1/auth/team', { method: 'POST', body: { id: tid, label: 'x' } }), real = { ...me2.user, token: me2.token };
    await api(real.token, '/v1/me/name', { method: 'POST', body: { name: 'Real One' } }); await post(real, '/profile', { pen_name: 'Real One', adult: true }); const rw = (await post(real, '/series', { title: 'Real work', format: 'manga' })).series;
    ok('a real creator can\'t be deleted', rw?.id && (await post(boss, '/staff/creators/' + real.id + '/delete')).status === 403, me2);
    ok('nor their work', (await post(boss, '/staff/works/' + rw?.id + '/delete')).status === 403);
    globalThis.realOne = { real, rw };
  }
  ok('nobody else: an unknown or real account', (await post(boss, '/staff/creators/12345/delete')).status === 404);
  if (!REMOTE) {   // never on the shared test server: it deletes every test creator there is
    let gone = 0, left = 1, turns = 0; while (left && turns++ < 40) { const r = await post(boss, '/staff/test/clear'); if (r.error) { ok('clearing works', false, r); break; } gone += r.removed; left = r.left; }
    ok('all test creators at once, but never the lead who asked', gone > 3 && left === 0 && (await get(boss, '/me')).status === 200 && (await get(boss, '/series/' + bw.id)).status === 200, { gone, left });
    const { real, rw } = globalThis.realOne; ok('the real person and their work are still there', (await get(real, '/series/' + rw.id)).status === 200);
    ok('the creators list is down to the lead and the real one', (await get(boss, '/staff/creators')).creators.every(x => x.id === boss.id || x.id === real.id));
  }
}

let dev = null, log = '', tmp = null;
if (!REMOTE) {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-studio-test-'));
  const W = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
  const mg = spawnSync(process.execPath, [W, 'd1', 'migrations', 'apply', 'koru', '--local', '--persist-to', tmp], { cwd: ROOT, env: { ...process.env, CI: '1' }, encoding: 'utf8', windowsHide: true });
  if (mg.status !== 0) { console.log(mg.stdout, mg.stderr); process.exit(1); }
  dev = spawn(process.execPath, [W, 'dev', '--local', '--persist-to', tmp, '--port', String(PORT), '--inspector-port', '9240', '--ip', '127.0.0.1', '--var', 'ENVIRONMENT:dev', '--var', `TEST_LOGIN_KEY:${KEY}`, '--show-interactive-dev-session=false'], { cwd: ROOT, windowsHide: true });
  dev.stdout.on('data', d => log += d); dev.stderr.on('data', d => log += d);
  let up = false; for (let j = 0; j < 120 && !up; j++) { await sleep(500); up = await fetch(API + '/health').then(r => r.ok, () => false); }
  if (!up) { console.log(log.slice(-3000)); dev.kill(); process.exit(1); }
}
try { await tests(); } catch (e) { ok('finished without crashing', false, e.stack); }
const errs = log.split('\n').filter(l => /koru-api error|Uncaught/i.test(l)).slice(0, 8); if (errs.length) console.log(errs.join('\n'));
const bad = results.filter(r => !r.pass).length;
console.log(`\n${results.length - bad}/${results.length} passed (${REMOTE ? 'Cloudflare test server' : 'local'})`);
fs.writeFileSync(path.join(ROOT, 'test', `results-studio-${REMOTE ? 'cloudflare-test' : 'local'}-${new Date().toISOString().slice(0, 16).replace(/:/g, '')}.json`), JSON.stringify(results, null, 1));
dev?.kill();
process.exit(bad ? 1 : 0);
