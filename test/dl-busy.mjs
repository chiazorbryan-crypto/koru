// Downloads: a site that turns requests away ("too many requests", busy) while a whole range downloads. Every chapter
// still finishes, in order, keeping the pages it had; only a site that never answers ends in "failed". node test/dl-busy.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createBackend } from '../electron/backend.js';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-dlb-')), results = [];
const ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 300)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
let calls = 0, mode = 'burst';
const hits = new Map(), got = new Map();   // got: pictures actually sent
// 'burst': after the first 30 pictures, the next 60 requests get 429 (Retry-After: 1), then it's fine again.
// 'dead': one chapter's pictures always fail.
const fetchImpl = async u => {
  calls++; hits.set(u, (hits.get(u) || 0) + 1); await sleep(10);
  if (mode === 'burst' && calls > 30 && calls <= 90) return new Response('slow down', { status: 429, headers: { 'retry-after': '1' } });
  if (mode === 'dead' && u.includes('/dead-')) return new Response('nope', { status: 500 });
  got.set(u, (got.get(u) || 0) + 1);
  return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
};
const be = createBackend({ dataDir: path.join(tmp, 'data'), downloadsDir: path.join(tmp, 'dl'), fetchImpl });
const call = async (method, p, body) => { const r = await be({ method, path: p, url: p, query: {}, body: body ? JSON.stringify(body) : '' }); return JSON.parse(String(r.body)); };
const pages = (ch, n) => Array.from({ length: n }, (_, i) => `https://uploads.mangadex.org/data/x/${ch}-${i}.png`);
const q = async () => (await call('GET', '/k/dl/queue')).jobs;
const until = async (f, ms = 60000) => { for (let t = 0; t < ms; t += 100) { if (await f()) return true; await sleep(100); } return false; };
try {
  const chs = Array.from({ length: 10 }, (_, i) => 'c' + (i + 10));   // "chapters 10 to 19"
  for (const ch of chs) await call('POST', '/k/dl/start', { provider: 'mangadex', seriesSlug: 's1', seriesTitle: 'S', chapterSlug: ch, chapterName: 'Chapter ' + ch, pages: pages(ch, 8) });
  let sawRetry = false, order = [];
  const done = await until(async () => {
    const js = await q();
    if (js.some(j => j.retry)) sawRetry = true;
    for (const j of js) if (j.state === 'done' && !order.includes(j.chapterSlug)) order.push(j.chapterSlug);
    return js.every(j => j.state === 'done' || j.state === 'failed');
  }, 90000);
  const js = await q();
  ok('the whole range finishes', done, js.map(j => j.chapterSlug + ':' + j.state));
  ok('no chapter fails while the site is only busy', js.every(j => j.state === 'done'), js.filter(j => j.state !== 'done'));
  ok('the queue shows "trying again" while it waits', sawRetry);
  ok('every chapter is on disk with all its pages', chs.every(ch => fs.readdirSync(path.join(tmp, 'dl', 'mangadex-s1', ch)).filter(f => f.endsWith('.png')).length === 8));
  ok('pages already saved are not fetched again', [...got.entries()].filter(([u]) => u.includes('/x/c')).every(([, n]) => n === 1), [...got.entries()].filter(([, n]) => n > 1));
  const pos = c => order.indexOf(c);
  ok('chapters finish roughly in order', pos('c10') < pos('c19') && pos('c11') < pos('c18'), order);

  mode = 'dead';
  await call('POST', '/k/dl/start', { provider: 'mangadex', seriesSlug: 's2', seriesTitle: 'S2', chapterSlug: 'dead', chapterName: 'Dead', pages: pages('dead', 3) });
  await call('POST', '/k/dl/start', { provider: 'mangadex', seriesSlug: 's2', seriesTitle: 'S2', chapterSlug: 'fine', chapterName: 'Fine', pages: pages('fine', 3) });
  ok('a chapter behind a broken one still downloads', await until(async () => (await q()).find(j => j.chapterSlug === 'fine')?.state === 'done', 30000));
  ok('a site that never sends the pages ends in failed (after trying again)', await until(async () => (await q()).find(j => j.chapterSlug === 'dead')?.state === 'failed', 150000), await q());
  ok('…and leaves no half-saved folder', !fs.existsSync(path.join(tmp, 'dl', 'mangadex-s2', 'dead.part')));
} catch (e) { ok('ran', false, e.stack); }
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${results.filter(Boolean).length} of ${results.length} passed`); process.exit(0);
