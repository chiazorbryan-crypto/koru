// Downloads: pause and resume a series (PC backend), with a slow fake image site. node test/dl-pause.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createBackend } from '../electron/backend.js';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-dlp-')), results = [];
const ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 300)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
const hits = new Map();
const fetchImpl = async u => { hits.set(u, (hits.get(u) || 0) + 1); await sleep(60); return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } }); };
const be = createBackend({ dataDir: path.join(tmp, 'data'), downloadsDir: path.join(tmp, 'dl'), fetchImpl });
const call = async (method, p, body) => { const r = await be({ method, path: p, url: p, query: {}, body: body ? JSON.stringify(body) : '' }); return JSON.parse(String(r.body)); };
const pages = (ch, n) => Array.from({ length: n }, (_, i) => `https://uploads.mangadex.org/data/x/${ch}-${i}.png`);
const q = async () => (await call('GET', '/k/dl/queue')).jobs;
const until = async (f, ms = 15000) => { for (let t = 0; t < ms; t += 50) { if (await f()) return true; await sleep(50); } return false; };
try {
  for (const ch of ['c1', 'c2']) await call('POST', '/k/dl/start', { provider: 'mangadex', seriesSlug: 's1', seriesTitle: 'Series One', chapterSlug: ch, chapterName: 'Chapter ' + ch, pages: pages(ch, 40) });
  await call('POST', '/k/dl/start', { provider: 'mangadex', seriesSlug: 's2', seriesTitle: 'Series Two', chapterSlug: 'c1', chapterName: 'Chapter 1', pages: pages('s2c1', 10) });
  await until(async () => (await q()).find(j => j.chapterSlug === 'c1' && j.seriesSlug === 's1')?.done >= 8);
  ok('two chapters download at once', (await q()).filter(j => j.state === 'downloading').length === 2, await q());
  const pr = await call('POST', '/k/dl/pause', { series: 'mangadex:s1' });
  ok('pause answers with the queue', pr.ok && pr.jobs.length === 3, pr);
  ok('the other chapter of the series (two download at once) pauses too', await until(async () => (await q()).find(j => j.id === 'mangadex:s1:c2').state === 'paused'));
  ok('the running chapter stops after the pages in flight', await until(async () => (await q()).find(j => j.id === 'mangadex:s1:c1').state === 'paused'));
  const at = (await q()).find(j => j.id === 'mangadex:s1:c1').done;
  ok('…keeping the pages it has', at >= 8 && at < 40, at);
  ok('the next series downloads while the first is paused', await until(async () => (await q()).find(j => j.seriesSlug === 's2').state === 'done'));
  await sleep(500); ok('nothing more is fetched while paused', (await q()).find(j => j.id === 'mangadex:s1:c1').done === at);
  const part = path.join(tmp, 'dl', 'mangadex-s1', 'c1.part');
  ok('the saved pages stay on disk', fs.readdirSync(part).length === at, fs.readdirSync(part).length);
  await call('POST', '/k/dl/resume', { series: 'mangadex:s1' });
  ok('resume: both chapters finish', await until(async () => (await q()).filter(j => j.seriesSlug === 's1').every(j => j.state === 'done'), 20000), await q());
  const files = fs.readdirSync(path.join(tmp, 'dl', 'mangadex-s1', 'c1')).filter(f => f.endsWith('.png'));
  ok('every page is there, in order', files.length === 40 && files[0] === '0001.png' && files.at(-1) === '0040.png', files.length);
  ok('no page was fetched twice', pages('c1', 40).every(u => hits.get(u) === 1), [...hits.values()].filter(v => v > 1).length);
  // pause, then cancel: the half-done chapter is thrown away
  await call('POST', '/k/dl/start', { provider: 'mangadex', seriesSlug: 's3', seriesTitle: 'S3', chapterSlug: 'c1', chapterName: 'C1', pages: pages('s3', 40) });
  await until(async () => (await q()).find(j => j.seriesSlug === 's3')?.done >= 5);
  await call('POST', '/k/dl/pause', { series: '*' });
  await until(async () => (await q()).find(j => j.seriesSlug === 's3').state === 'paused');
  ok('pause all', (await q()).find(j => j.seriesSlug === 's3').state === 'paused');
  ok('starting a paused chapter again doesn\'t add it twice', (await call('POST', '/k/dl/start', { provider: 'mangadex', seriesSlug: 's3', seriesTitle: 'S3', chapterSlug: 'c1', chapterName: 'C1', pages: pages('s3', 40) })).ok && (await q()).filter(j => j.seriesSlug === 's3').length === 1);
  await call('POST', '/k/dl/cancel', { id: 'mangadex:s3:c1' }); await sleep(300);
  ok('cancel a paused chapter: gone, and its pages are removed', (await q()).find(j => j.seriesSlug === 's3').state === 'cancelled' && !fs.existsSync(path.join(tmp, 'dl', 'mangadex-s3', 'c1.part')) && !fs.existsSync(path.join(tmp, 'dl', 'mangadex-s3', 'c1')));
  // resume while the last pages are still finishing: it still completes
  await call('POST', '/k/dl/start', { provider: 'mangadex', seriesSlug: 's4', seriesTitle: 'S4', chapterSlug: 'c1', chapterName: 'C1', pages: pages('s4', 30) });
  await until(async () => (await q()).find(j => j.seriesSlug === 's4')?.done >= 3);
  await call('POST', '/k/dl/pause', { series: 'mangadex:s4' }); await call('POST', '/k/dl/resume', { series: 'mangadex:s4' });
  ok('pause then resume straight away: it still finishes', await until(async () => (await q()).find(j => j.seriesSlug === 's4').state === 'done', 20000), await q());
} catch (e) { ok('ran', false, e.stack); }
console.log(`${results.filter(Boolean).length}/${results.length} passed`); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(results.every(Boolean) ? 0 : 1);
