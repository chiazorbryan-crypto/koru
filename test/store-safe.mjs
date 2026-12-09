// Saved data survives a sudden power cut (PC backend): a damaged, empty or zero-filled file falls back to the last
// good copy, and saves to one file never overlap. node test/store-safe.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createBackend } from '../electron/backend.js';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-store-')), results = [];
const ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 300)}`); };
const dataDir = path.join(tmp, 'data');
const be = createBackend({ dataDir, downloadsDir: path.join(tmp, 'dl') });
const put = (k, v) => be({ method: 'PUT', path: '/k/store/' + k, url: '/k/store/' + k, query: {}, body: JSON.stringify(v) });
const get = async k => JSON.parse(String((await be({ method: 'GET', path: '/k/store/' + k, url: '/k/store/' + k, query: {}, body: '' })).body));
const file = k => path.join(dataDir, k + '.json');
try {
  await put('settings', { together: { token: 't1' }, n: 1 });
  await put('settings', { together: { token: 't1' }, n: 2 });
  ok('a save reads back', (await get('settings')).n === 2);
  ok('the last good copy is kept next to it', JSON.parse(fs.readFileSync(file('settings') + '.bak', 'utf8')).n === 1);
  fs.writeFileSync(file('settings'), Buffer.alloc(6881));   // what a power cut can leave: the size, all zeros
  ok('a zero-filled file (power cut) falls back to the last good copy: still signed in', (await get('settings'))?.together?.token === 't1');
  fs.writeFileSync(file('settings'), '');
  ok('an empty file falls back too', (await get('settings'))?.n === 1);
  fs.writeFileSync(file('settings'), '{"together":{"tok');
  ok('a half-written file falls back too', (await get('settings'))?.n === 1);
  fs.rmSync(file('settings'));
  ok('a missing file (cut between the two renames) falls back too', (await get('settings'))?.n === 1);
  await put('settings', { n: 3 });
  ok('saving again after that works', (await get('settings')).n === 3);
  fs.writeFileSync(file('settings'), Buffer.alloc(10)); fs.writeFileSync(file('settings') + '.bak', 'x');
  ok('both broken: nothing (null), not a crash', (await get('settings')) === null);
  ok('a store that was never saved is null', (await get('nothing')) === null);
  await Promise.all(Array.from({ length: 30 }, (_, i) => put('stats', { i })));
  const last = await get('stats');
  ok('30 saves at once: none overlap, the file is whole', typeof last?.i === 'number', last);
  ok('no temporary files are left behind', fs.readdirSync(dataDir).filter(f => f.endsWith('.tmp')).length === 0, fs.readdirSync(dataDir));
  let bad = null; try { await put('stats', undefined); } catch (e) { bad = e; }
  const bad2 = await be({ method: 'PUT', path: '/k/store/stats', url: '/k/store/stats', query: {}, body: '{oops' }).catch(e => e);
  ok('invalid JSON is never saved', typeof (await get('stats'))?.i === 'number', bad2?.status);
} catch (e) { ok('ran', false, e.stack); }
console.log(`${results.filter(Boolean).length}/${results.length} passed`); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(results.every(Boolean) ? 0 : 1);
