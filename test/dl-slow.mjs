// Downloads: a page that arrives slowly but steadily (48 seconds, past the old 45-second limit) still downloads (PC backend).
// node test/dl-slow.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createBackend } from '../electron/backend.js';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koru-dls-')), results = [];
const ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)?.slice(0, 300)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const slow = () => new ReadableStream({ async start(c) { for (let i = 0; i < 60; i++) { await sleep(800); c.enqueue(new Uint8Array(1024).fill(i)); } c.close(); } });
const fetchImpl = async (u, o) => new Response(u.includes('slow') ? slow() : new Uint8Array(2048), { status: 200, headers: { 'content-type': 'image/png' } });
const be = createBackend({ dataDir: path.join(tmp, 'data'), downloadsDir: path.join(tmp, 'dl'), fetchImpl });
const call = async (method, p, body) => { const r = await be({ method, path: p, url: p, query: {}, body: body ? JSON.stringify(body) : '' }); return JSON.parse(String(r.body)); };
const t0 = Date.now();
await call('POST', '/k/dl/start', { provider: 'mangadex', seriesSlug: 's1', seriesTitle: 'Slow', chapterSlug: 'c1', chapterName: 'Chapter 1', pages: ['https://uploads.mangadex.org/data/x/slow-1.png', 'https://uploads.mangadex.org/data/x/fast-2.png'] });
let j; for (let t = 0; t < 120000; t += 500) { j = (await call('GET', '/k/dl/queue')).jobs[0]; if (j.state !== 'downloading' && j.state !== 'queued') break; await sleep(500); }
ok('a page that takes 48 seconds but keeps coming still downloads', j.state === 'done', j);
ok('…all of it', fs.statSync(path.join(tmp, 'dl', 'mangadex-s1', 'c1', '0001.png')).size === 60 * 1024);
console.log('took', Math.round((Date.now() - t0) / 1000), 's');
const n = results.filter(Boolean).length; console.log(`${n}/${results.length} passed`);
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
process.exit(n === results.length ? 0 : 1);
