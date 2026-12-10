// Koru's background side: talks to the scan sites, saves your library and handles downloads.
// It has no Electron imports, so the same code runs in the app and in the dev server (scripts/dev.js).
//
// Routes (all under /k/):
//   GET  /k/fetch?u=<url>        a site request (only the allowed sites), returned as-is
//   POST /k/fetch {u, body}      a JSON POST to an allowed site's API (AniList's GraphQL, YouTube Music), returned as-is
//   GET  /k/store/<key>          saved JSON (library, history, settings)
//   PUT  /k/store/<key>          save JSON
//   POST /k/dl/start             queue a chapter download {provider, seriesSlug, seriesTitle, cover, chapterSlug, chapterName, number, pages:[url]}
//   POST /k/dl/cancel {id}       stop a queued or running download
//   POST /k/dl/pause {series}|{id}   pause a series' downloads ("provider:slug", or "*" for all); pages already saved are kept
//   POST /k/dl/resume {series}|{id}  carry on from where they stopped
//   POST /k/dl/delete {id}|{series}  remove a downloaded chapter, or a whole series
//   GET  /k/dl/queue             what is downloading now
//   GET  /k/dl/list              everything downloaded
//   GET  /k/dl/file/<series>/<chapter>/<file>   a downloaded page or cover
//   GET  /k/dl/cbz?dir=<series>/<chapter> | ?id=<provider:series:chapter> | ?series=<series folder>
//                                a downloaded chapter or whole series as a .cbz (an uncompressed ZIP + ComicInfo.xml), streamed
//   GET  /k/info                 app version, platform, downloads folder
//   GET  /k/tessdata/<lang>.traineddata   OCR language data for Reader → Translate (downloaded once, then kept)
import fs from 'node:fs';
import net from 'node:net';
import dns from 'node:dns';
try { net.setDefaultAutoSelectFamilyAttemptTimeout?.(2500); dns.setDefaultResultOrder('ipv4first'); } catch {}
import fsp from 'node:fs/promises';
import path from 'node:path';

export const USER_AGENT = 'Koru/0.1 (personal reader)';
// Image servers that only serve pictures to their own site get that site as Referer (what its own pages send).
export const REFERERS = [   // [hostSuffix, referer]
  ['pstatic.net', 'https://www.webtoons.com/'], ['tnlycdn.com', 'https://toonily.com/'],
  ['cmzcdn.org', 'https://comizy.io/'], ['readdetectiveconan.com', 'https://mangapill.com/']
];
const refererFor = u => { try { const h = new URL(u).hostname; return REFERERS.find(([d]) => h === d || h.endsWith('.' + d))?.[1]; } catch { return undefined; } };
// "/k/fetch?u=<url>" (images routed through Koru) back to the real url
const unwrap = u => { if (typeof u === 'string' && u.startsWith('/k/fetch?')) { try { return new URLSearchParams(u.slice(9)).get('u') || ''; } catch { return ''; } } return u; };
// Only these sites (and their subdomains) can be reached through Koru.
const ALLOWED = ['omegascans.org', 'vortexscans.org', 'asurascans.com', 'flamecomics.xyz', 'mangadex.org', 'mangadex.network',
  'webtoons.com', 'pstatic.net', 'toonily.com', 'tnlycdn.com',
  'weebcentral.com', 'compsci88.com', 'planeptune.us', 'lastation.us', 'lowee.us', 'leanbox.us',
  'comizy.io', 'cmzcdn.org', 'hivetoons.org', 'hivetoon.com',
  'en-thunderscans.com', 'madarascans.net', 'wp.com', 'kingofshojo.com', 'violetmanga.com', 'drakecomic.net', 'ibb.co',
  'qimanga.com', 'qiscans.org', 'nyxscans.com', 'magustoon.org', 'rokaricomics.com', 'elftoon.net', 'elftoon.com',
  'mangapill.com', 'readdetectiveconan.com', 'lagoonscans.com', 'mangaread.org', 'manhuaplus.com', 'files.wordpress.com',
  'rizzfables.com', '55779955.xyz',   // Rizz Fables and its picture host
  'myanimelist.net', 'anilist.co'];   // Settings → Import from another app: your public MyAnimeList / AniList lists
// sources you added yourself (Settings → Performance → Add a source): the page tells the backend their sites on start
export const EXTRA_HOSTS = new Set();
export const allowedUrl = u => {
  try {
    const url = new URL(u);
    const ok = d => url.hostname === d || url.hostname.endsWith('.' + d);
    return url.protocol === 'https:' && (ALLOWED.some(ok) || [...EXTRA_HOSTS].some(ok));
  } catch { return false; }
};
// Reader → Translate: Google's free translation endpoint (the page sends the text through /k/fetch).
ALLOWED.push('translate.googleapis.com');
// Music: YouTube Music's catalogue API (search, albums, artists, radio, lyrics). It only answers its own site's
// Origin/Referer, so POSTs there carry those. Playback is YouTube's own embed player, not Koru's backend.
ALLOWED.push('music.youtube.com');
const POST_HEADERS = { 'music.youtube.com': { Origin: 'https://music.youtube.com', Referer: 'https://music.youtube.com/' } };
const postHeadersFor = u => { try { return POST_HEADERS[new URL(u).hostname] || {}; } catch { return {}; } };
// Reader → Translate: OCR language data (tessdata_fast), downloaded once into the data folder, then read from there offline.
const TESSDATA_URL = 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/';
const TESS_LANGS = ['kor', 'kor_vert', 'jpn', 'jpn_vert', 'chi_sim', 'chi_sim_vert', 'chi_tra', 'chi_tra_vert', 'eng'];

const IMG_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', json: 'application/json' };
const safe = s => String(s).replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^\.+/, '_').slice(0, 90) || '_';
export const dlId = (provider, seriesSlug, chapterSlug) => `${provider}:${seriesSlug}:${chapterSlug}`;

// ---------- a tiny ZIP writer (STORE only, no compression: comic pages are already compressed) ----------
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
const dosTime = d => ({ time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() });
// entries: [{ name, file } | { name, data: Buffer }] in order. Returns a web ReadableStream of the .zip; files are read
// one at a time as the reader asks for more, so a whole series never sits in memory. Zip64 kicks in past 4 GB / 65535 files.
export function zipStream(entries) {
  const now = dosTime(new Date()), central = [];
  let offset = 0, i = 0, finished = false;
  const u16 = (b, o, v) => b.writeUInt16LE(v & 0xFFFF, o), u32 = (b, o, v) => b.writeUInt32LE(v >>> 0, o);
  return new ReadableStream({
    async pull(ctl) {
      try {
        if (i < entries.length) {
          const e = entries[i++];
          const data = e.data || await fsp.readFile(e.file);
          const name = Buffer.from(e.name, 'utf8'), crc = crc32(data);
          const h = Buffer.alloc(30);
          u32(h, 0, 0x04034b50); u16(h, 4, 20); u16(h, 6, 0x0800); u16(h, 8, 0); u16(h, 10, now.time); u16(h, 12, now.date);
          u32(h, 14, crc); u32(h, 18, data.length); u32(h, 22, data.length); u16(h, 26, name.length); u16(h, 28, 0);
          central.push({ name, crc, size: data.length, offset });
          offset += h.length + name.length + data.length;
          ctl.enqueue(new Uint8Array(Buffer.concat([h, name]))); ctl.enqueue(new Uint8Array(data));
          return;
        }
        if (finished) return;
        finished = true;
        const parts = [], cdStart = offset;
        for (const c of central) {
          const big = c.offset >= 0xFFFFFFFF;
          const x = big ? Buffer.alloc(12) : null;
          if (x) { u16(x, 0, 0x0001); u16(x, 2, 8); x.writeBigUInt64LE(BigInt(c.offset), 4); }
          const h = Buffer.alloc(46);
          u32(h, 0, 0x02014b50); u16(h, 4, big ? 45 : 20); u16(h, 6, big ? 45 : 20); u16(h, 8, 0x0800); u16(h, 10, 0); u16(h, 12, now.time); u16(h, 14, now.date);
          u32(h, 16, c.crc); u32(h, 20, c.size); u32(h, 24, c.size); u16(h, 28, c.name.length); u16(h, 30, x ? x.length : 0);
          u16(h, 32, 0); u16(h, 34, 0); u16(h, 36, 0); u32(h, 38, 0); u32(h, 42, big ? 0xFFFFFFFF : c.offset);
          parts.push(h, c.name); if (x) parts.push(x);
        }
        const cd = Buffer.concat(parts), cdSize = cd.length, n = central.length;
        const z64 = n >= 0xFFFF || cdStart >= 0xFFFFFFFF || cdSize >= 0xFFFFFFFF;
        const tail = [];
        if (z64) {
          const r = Buffer.alloc(56), zEnd = cdStart + cdSize;
          u32(r, 0, 0x06064b50); r.writeBigUInt64LE(44n, 4); u16(r, 12, 45); u16(r, 14, 45); u32(r, 16, 0); u32(r, 20, 0);
          r.writeBigUInt64LE(BigInt(n), 24); r.writeBigUInt64LE(BigInt(n), 32); r.writeBigUInt64LE(BigInt(cdSize), 40); r.writeBigUInt64LE(BigInt(cdStart), 48);
          const l = Buffer.alloc(20); u32(l, 0, 0x07064b50); u32(l, 4, 0); l.writeBigUInt64LE(BigInt(zEnd), 8); u32(l, 16, 1);
          tail.push(r, l);
        }
        const e = Buffer.alloc(22);
        u32(e, 0, 0x06054b50); u16(e, 4, 0); u16(e, 6, 0); u16(e, 8, Math.min(n, 0xFFFF)); u16(e, 10, Math.min(n, 0xFFFF));
        u32(e, 12, Math.min(cdSize, 0xFFFFFFFF)); u32(e, 16, Math.min(cdStart, 0xFFFFFFFF)); u16(e, 20, 0);
        ctl.enqueue(new Uint8Array(Buffer.concat([cd, ...tail, e])));
        ctl.close();
      } catch (err) { ctl.error(err); }
    }
  }, { highWaterMark: 0 });
}
const xmlEsc = s => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
// ComicInfo.xml (the Anansi/ComicRack format most comic readers understand)
const comicInfo = f => '<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">\n'
  + Object.entries(f).filter(([, v]) => v != null && v !== '').map(([k, v]) => `  <${k}>${xmlEsc(v)}</${k}>\n`).join('') + '</ComicInfo>\n';
const fileName = s => String(s || 'Koru').replace(/[\\/:*?"<>|\u0000-\u001F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Koru';
const PAGE_RE = /^[\w-][\w.-]*\.(jpe?g|png|webp|gif|avif)$/i;

export function createBackend({ dataDir, downloadsDir, version = '0.0.0', platform = 'desktop', onOpenPath, onOpenExternal, onWindowIcon, fetchImpl = fetch }) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(downloadsDir, { recursive: true });

  const json = (status, body) => ({ status, type: 'application/json', body: JSON.stringify(body) });
  const seriesDir = (provider, slug) => path.join(downloadsDir, safe(provider + '-' + slug));
  const chapterDir = (provider, slug, ch) => path.join(seriesDir(provider, slug), safe(ch));

  // A save survives a power cut: the new file is flushed to the disk before it replaces the old one (without that,
  // Windows can keep the new name with empty contents after a sudden shutdown, which once wiped someone's settings,
  // sign-in and reading stats). The previous copy is kept as <file>.bak, and reading falls back to it (readStore).
  let tmpSeq = 0;
  const writing = new Map();   // one save at a time per file
  async function writeAtomic(file, data, keepBak = false) {
    const run = (writing.get(file) || Promise.resolve()).catch(() => {}).then(async () => {
      const tmp = file + '.' + process.pid + '.' + (++tmpSeq) + '.tmp';
      const fh = await fsp.open(tmp, 'w');
      try { await fh.writeFile(data); await fh.sync(); } finally { await fh.close(); }
      if (keepBak) { try { await fsp.rename(file, file + '.bak'); } catch {} }
      await fsp.rename(tmp, file);
    });
    writing.set(file, run);
    try { await run; } finally { if (writing.get(file) === run) writing.delete(file); }
  }
  // a saved file, or its last good copy if the file is missing, empty or damaged
  async function readStore(file) {
    for (const f of [file, file + '.bak']) {
      try { const b = await fsp.readFile(f); const s = b.toString('utf8'); if (s.trim() && s.charCodeAt(0) !== 0) { JSON.parse(s); return b; } } catch {}
    }
    return null;
  }

  // Slow or patchy connections: wait longer and try again before giving up.
  // opts.picture: the answer can take its time as long as it keeps arriving (readBody): it's stopped when nothing
  // comes for 30 seconds, or after 5 minutes. A big page from a slow server used to fail at 45 seconds.
  async function siteFetch(u, accept = 'application/json', opts = {}) {
    if (!allowedUrl(u)) throw Object.assign(new Error('That site is not one of Koru\'s sources.'), { status: 403 });
    let lastErr;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const headers = { 'User-Agent': USER_AGENT, Accept: accept };
        const ref = refererFor(u); if (ref) headers.Referer = ref;
        let signal = AbortSignal.timeout(45000), watch = null;
        if (opts.picture) {
          const ctl = new AbortController(), stop = () => ctl.abort(new Error('Timed out'));
          let stall = setTimeout(stop, 45000); const cap = setTimeout(stop, 300000);
          watch = { kick: () => { clearTimeout(stall); stall = setTimeout(stop, 30000); }, done: () => { clearTimeout(stall); clearTimeout(cap); } };
          signal = ctl.signal;
        }
        let r;
        try { r = await fetchImpl(u, { headers, signal, redirect: 'follow' }); } catch (e) { watch?.done(); throw e; }
        if (watch) { watch.kick(); r.watch = watch; }
        if (r.url && !allowedUrl(r.url)) throw Object.assign(new Error('The site redirected somewhere unexpected.'), { status: 502, final: true });
        // busy, or "too many requests" (many chapters at once): wait as long as the site asks (up to 20 s), then again
        if ([429, 502, 503, 504, 522, 524].includes(r.status) && attempt < 3) {
          r.watch?.done(); lastErr = new Error('The site is busy (' + r.status + ').');
          const ra = Number(r.headers.get('retry-after'));
          await new Promise(res => setTimeout(res, ra > 0 ? Math.min(20, ra) * 1000 : (r.status === 429 ? 3000 : 1500) * (attempt + 1)));
          continue;
        }
        return r;
      } catch (e) {
        if (e.final) throw e;
        lastErr = e;
        if (attempt < 3) await new Promise(res => setTimeout(res, 1200 * (attempt + 1)));
      }
    }
    const host = (() => { try { return new URL(u).hostname.replace(/^api\./, ''); } catch { return 'the site'; } })();
    throw Object.assign(new Error(`Couldn't reach ${host}. Your connection may be slow, or the site may be down. Try again in a moment.`), { status: 504, cause: lastErr });
  }

  // a picture's bytes, read in pieces so a slow but steady site isn't cut off (siteFetch opts.picture)
  async function readBody(r) {
    if (!r.watch || !r.body?.getReader) { try { return Buffer.from(await r.arrayBuffer()); } finally { r.watch?.done(); } }
    const rd = r.body.getReader(), parts = [];
    try { for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(Buffer.from(value)); r.watch.kick(); } }
    finally { r.watch.done(); }
    return Buffer.concat(parts);
  }

  // ---------- downloads ----------
  const queue = [];          // jobs waiting or running, in order
  const running = new Set();   // chapters downloading now
  const live = j => j.state === 'queued' || j.state === 'downloading' || j.state === 'paused';   // still in the queue
  const seriesKey = j => j.provider + ':' + j.seriesSlug;

  function jobView(j) {
    return { id: j.id, seriesTitle: j.seriesTitle, chapterName: j.chapterName, provider: j.provider, seriesSlug: j.seriesSlug,
      chapterSlug: j.chapterSlug, done: j.done, total: j.pages.length, state: j.state, error: j.error || null, auto: !!j.auto, retry: j.state === 'queued' && j.waitUntil > Date.now() };
  }

  const seriesLocks = new Map();   // one series.json write at a time per series
  function saveCover(job) {
    const key = job.provider + ':' + job.seriesSlug, p = (seriesLocks.get(key) || Promise.resolve()).then(() => saveCover1(job));
    seriesLocks.set(key, p.catch(() => {}));
    return p;
  }
  async function saveCover1(job) {
    const dir = seriesDir(job.provider, job.seriesSlug);
    await fsp.mkdir(dir, { recursive: true });
    const metaFile = path.join(dir, 'series.json');
    let meta = {};
    try { meta = JSON.parse(await fsp.readFile(metaFile, 'utf8')); } catch {}
    if (!meta.cover && job.cover && allowedUrl(job.cover)) {
      try {
        const r = await siteFetch(job.cover, 'image/*');
        const ext = IMG_TYPES[(r.headers.get('content-type') || '').split(';')[0]];
        if (r.ok && ext) { await writeAtomic(path.join(dir, 'cover.' + ext), Buffer.from(await r.arrayBuffer())); meta.cover = 'cover.' + ext; }
      } catch {}
    }
    Object.assign(meta, { provider: job.provider, seriesSlug: job.seriesSlug, title: job.seriesTitle });
    await writeAtomic(metaFile, JSON.stringify(meta));
  }

  // A paused chapter keeps its .part folder and the pages it has (job.files), and carries on from there.
  async function runJob(job) {
    job.state = 'downloading';
    await saveCover(job);
    const dir = chapterDir(job.provider, job.seriesSlug, job.chapterSlug);
    const part = dir + '.part';
    if (!job.files) { await fsp.rm(part, { recursive: true, force: true }).catch(() => {}); job.files = new Array(job.pages.length); job.bytes = 0; job.done = 0; }
    await fsp.mkdir(part, { recursive: true });
    const files = job.files;
    let next = 0;
    async function worker() {
      while (!job.cancelled && !job.paused) {
        while (next < job.pages.length && files[next]) next++;
        if (next >= job.pages.length) break;
        const i = next++;
        let lastErr;
        for (let attempt = 0; attempt < 3 && !job.cancelled; attempt++) {
          try {
            const r = await siteFetch(job.pages[i], 'image/*', { picture: true });
            if (!r.ok) { r.watch?.done(); throw new Error('HTTP ' + r.status); }
            const type = (r.headers.get('content-type') || '').split(';')[0];
            const ext = IMG_TYPES[type] || (job.pages[i].match(/\.(jpe?g|png|webp|gif|avif)(?:$|\?)/i)?.[1] || 'jpg').toLowerCase().replace('jpeg', 'jpg');
            const buf = await readBody(r);
            const name = String(i + 1).padStart(4, '0') + '.' + ext;
            await fsp.writeFile(path.join(part, name), buf);
            files[i] = name; job.bytes += buf.length; job.done++;
            lastErr = null;
            break;
          } catch (e) { lastErr = e; if (attempt < 2 && !job.cancelled) await new Promise(r => setTimeout(r, 800 * (attempt + 1))); }
        }
        if (lastErr) throw lastErr;
      }
    }
    try {
      for (;;) {   // again if it was resumed while the last pages were still finishing
        next = 0;
        await Promise.all([worker(), worker(), worker()]);
        if (job.cancelled) throw new Error('cancelled');
        if (job.paused) { job.state = 'paused'; return; }
        if (files.every(Boolean)) break;
      }
      await writeAtomic(path.join(part, 'chapter.json'), JSON.stringify({
        id: job.id, provider: job.provider, seriesSlug: job.seriesSlug, seriesTitle: job.seriesTitle,
        chapterSlug: job.chapterSlug, chapterName: job.chapterName, number: job.number ?? null,
        files, bytes: job.bytes, savedAt: new Date().toISOString(), auto: !!job.auto
      }));
      await fsp.rm(dir, { recursive: true, force: true });
      await fsp.rename(part, dir);
      job.state = 'done';
    } catch (e) {
      // The site turned some pages away (often "too many at once" while a whole range downloads): instead of giving up on
      // the chapter, it waits and carries on with the pages still missing, up to 3 times; the next chapters go meanwhile.
      if (!job.cancelled && (job.tries || 0) < RETRY_MS.length) {
        const wait = RETRY_MS[job.tries || 0];
        job.tries = (job.tries || 0) + 1; job.waitUntil = Date.now() + wait; job.state = 'queued';
        setTimeout(pump, wait + 50);
        return;
      }
      await fsp.rm(part, { recursive: true, force: true }).catch(() => {});
      job.files = null;
      job.state = job.cancelled ? 'cancelled' : 'failed';
      job.error = job.cancelled ? null : 'Some pages wouldn\'t download. Try again.';
    }
  }

  // Two chapters download at once, like the phone app (3 pages at a time each); a series' own files are written one at a time.
  const AT_ONCE = 2, RETRY_MS = [4000, 12000, 30000];
  async function pump() {
    while (running.size < AT_ONCE) {
      const job = queue.find(j => j.state === 'queued' && !(j.waitUntil > Date.now()));   // in order; one waiting to try again lets the next go
      if (!job) return;
      job.state = 'downloading';
      running.add(job);
      runOne(job);
    }
  }
  async function runOne(job) {
    try { await runJob(job); } finally {
      running.delete(job);
      // Finished jobs stay visible for a minute so the Downloads page can show them.
      if (!live(job)) setTimeout(() => { const i = queue.indexOf(job); if (i >= 0 && !live(job)) queue.splice(i, 1); }, 60000);
      pump();
    }
  }

  async function listDownloads() {
    const out = [];
    let series = [];
    try { series = await fsp.readdir(downloadsDir, { withFileTypes: true }); } catch {}
    for (const s of series) {
      if (!s.isDirectory()) continue;
      const sdir = path.join(downloadsDir, s.name);
      let meta = {};
      try { meta = JSON.parse(await fsp.readFile(path.join(sdir, 'series.json'), 'utf8')); } catch { continue; }
      const chapters = [];
      for (const c of await fsp.readdir(sdir, { withFileTypes: true })) {
        if (!c.isDirectory() || c.name.endsWith('.part')) continue;
        try {
          const m = JSON.parse(await fsp.readFile(path.join(sdir, c.name, 'chapter.json'), 'utf8'));
          chapters.push({ ...m, dir: s.name + '/' + c.name });
        } catch {}
      }
      if (!chapters.length) continue;
      out.push({ provider: meta.provider, seriesSlug: meta.seriesSlug, title: meta.title,
        cover: meta.cover ? `/k/dl/file/${encodeURIComponent(s.name)}/${encodeURIComponent(meta.cover)}` : null,
        bytes: chapters.reduce((a, c) => a + (c.bytes || 0), 0), chapters });
    }
    return out;
  }

  // ---------- CBZ export ----------
  // A folder name straight under downloadsDir (or one level deeper): no separators, no dots-only names, no links.
  const okName = n => typeof n === 'string' && n.length > 0 && n.length < 200 && !/[\\/:*?"<>|\u0000-\u001F]/.test(n) && !/^\.+$/.test(n);
  async function realDir(...names) {
    if (!names.every(okName)) return null;
    const full = path.join(downloadsDir, ...names);
    if (!full.startsWith(downloadsDir + path.sep) || full.endsWith('.part')) return null;
    try { const st = await fsp.lstat(full); return st.isDirectory() && !st.isSymbolicLink() ? full : null; } catch { return null; }
  }
  // The pages of one downloaded chapter folder, in reading order (as chapter.json lists them).
  async function chapterPages(dir) {
    let meta = {};
    try { meta = JSON.parse(await fsp.readFile(path.join(dir, 'chapter.json'), 'utf8')); } catch { return null; }
    let names = Array.isArray(meta.files) ? meta.files.filter(f => typeof f === 'string' && PAGE_RE.test(f)) : [];
    if (!names.length) names = (await fsp.readdir(dir)).filter(f => PAGE_RE.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const files = [];
    for (const n of names) { const full = path.join(dir, n); try { const st = await fsp.lstat(full); if (st.isFile()) files.push(full); } catch {} }
    return files.length ? { meta, files } : null;
  }
  async function cbz(query) {
    let sdir = null, cdirs = [];
    const id = query.get('id'), dir = query.get('dir'), series = query.get('series');
    if (dir) {
      const [a, b, ...more] = String(dir).split('/');
      if (more.length || !b) return json(400, { error: 'Bad path' });
      sdir = await realDir(a); const c = await realDir(a, b); if (c) cdirs = [c];
    } else if (id) {
      const [provider, seriesSlug, ...rest] = String(id).split(':');
      if (!provider || !seriesSlug || !rest.length) return json(400, { error: 'Bad id' });
      sdir = await realDir(path.basename(seriesDir(provider, seriesSlug)));
      const c = sdir && await realDir(path.basename(sdir), path.basename(chapterDir(provider, seriesSlug, rest.join(':')))); if (c) cdirs = [c];
    } else if (series) {
      // the series folder name, or "provider:slug" like /k/dl/delete takes
      const [provider, ...slug] = String(series).split(':');
      sdir = await realDir(String(series)) || (slug.length ? await realDir(path.basename(seriesDir(provider, slug.join(':')))) : null);
      if (sdir) for (const d of await fsp.readdir(sdir, { withFileTypes: true })) if (d.isDirectory() && !d.isSymbolicLink() && !d.name.endsWith('.part')) cdirs.push(path.join(sdir, d.name));
    } else return json(400, { error: 'Say which download to export.' });
    if (!sdir || !cdirs.length) return json(404, { error: 'Not downloaded' });
    let smeta = {};
    try { smeta = JSON.parse(await fsp.readFile(path.join(sdir, 'series.json'), 'utf8')); } catch {}
    const chapters = (await Promise.all(cdirs.map(chapterPages))).filter(Boolean)
      .sort((a, b) => (a.meta.number ?? 1e9) - (b.meta.number ?? 1e9) || String(a.meta.chapterName || '').localeCompare(String(b.meta.chapterName || ''), undefined, { numeric: true }));
    if (!chapters.length) return json(404, { error: 'Not downloaded' });
    const title = smeta.title || chapters[0].meta.seriesTitle || path.basename(sdir);
    const one = !series && chapters.length === 1 ? chapters[0].meta : null;
    const entries = [];
    chapters.forEach((c, ci) => c.files.forEach((f, pi) => {
      const ext = path.extname(f).toLowerCase().replace('.jpeg', '.jpg');
      // one chapter: 0001.jpg…; a series: 0001-0001.jpg… (chapter, page), flat so every reader keeps the order
      entries.push({ name: (one ? '' : String(ci + 1).padStart(4, '0') + '-') + String(pi + 1).padStart(4, '0') + ext, file: f });
    }));
    const pages = entries.length, nums = chapters.map(c => c.meta.number).filter(n => typeof n === 'number' && Number.isFinite(n));
    const info = one
      ? { Title: one.chapterName || '', Series: title, Number: one.number ?? '', PageCount: pages, Notes: 'Exported by Koru' }
      : { Title: title, Series: title, Count: chapters.length, PageCount: pages,
        Notes: `Exported by Koru: ${chapters.length} chapter${chapters.length > 1 ? 's' : ''}${nums.length ? ` (${Math.min(...nums)}–${Math.max(...nums)})` : ''}` };
    entries.push({ name: 'ComicInfo.xml', data: Buffer.from(comicInfo(info), 'utf8') });
    const name = fileName(one ? `${title} - ${one.chapterName || 'Chapter ' + (one.number ?? '')}` : title) + '.cbz';
    return { status: 200, type: 'application/vnd.comicbook+zip', body: zipStream(entries), stream: true,
      headers: { 'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7E]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}` } };
  }

  // OCR language data for Reader → Translate: fetched once (a few MB per language), then always read from disk.
  const tessJobs = new Map();
  async function tessdata(lang) {
    if (!TESS_LANGS.includes(lang)) return json(404, { error: 'Unknown language' });
    const file = path.join(dataDir, 'tessdata', lang + '.traineddata');
    if (!fs.existsSync(file)) {
      if (!tessJobs.has(lang)) tessJobs.set(lang, (async () => {
        const r = await fetchImpl(TESSDATA_URL + lang + '.traineddata', { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(180000), redirect: 'follow' });
        if (r.url && !/^https:\/\/(raw|objects)\.githubusercontent\.com\//.test(r.url)) throw Object.assign(new Error('The text data download went somewhere unexpected.'), { status: 502 });
        if (!r.ok) throw Object.assign(new Error(`Couldn't download the ${lang} text data (${r.status}).`), { status: 502 });
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length < 200000) throw Object.assign(new Error(`The ${lang} text data looks broken.`), { status: 502 });
        await fsp.mkdir(path.dirname(file), { recursive: true });
        await writeAtomic(file, buf);
      })().finally(() => tessJobs.delete(lang)));
      await tessJobs.get(lang);
    }
    return { status: 200, file, type: 'application/octet-stream' };
  }

  // ---------- request handler ----------
  // req: { method, path, query: URLSearchParams, body: string }
  // returns: { status, type, body } where body is a string/Buffer, or { status, file, type } to stream a file.
  return async function handle(req) {
    const { method, path: p, query } = req;
    try {
      if (p === '/k/info' && method === 'GET') return json(200, { version, platform, downloadsDir, ...(process.env.KORU_BG_TEST ? { test: true } : {}) });
      const tess = p.match(/^\/k\/tessdata\/([a-z_]{3,12})\.traineddata$/);
      if (tess && method === 'GET') return await tessdata(tess[1]);

      // a JSON query to an allowed site's API, for the few that only answer POST (AniList's GraphQL)
      if (p === '/k/fetch' && method === 'POST') {
        const b = JSON.parse(req.body || '{}');
        if (!allowedUrl(b.u)) return json(403, { error: 'That site is not one of Koru\'s sources.' });
        const r = await fetchImpl(b.u, { method: 'POST', headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/json', Accept: 'application/json', ...postHeadersFor(b.u) },
          body: JSON.stringify(b.body ?? {}), signal: AbortSignal.timeout(45000), redirect: 'error' });
        return { status: r.status, type: r.headers.get('content-type') || 'application/json', body: Buffer.from(await r.arrayBuffer()) };
      }
      if (p === '/k/fetch' && method === 'GET') {
        const accept = query.get('accept') || 'application/json';
        const r = await siteFetch(query.get('u') || '', accept, { picture: accept.startsWith('image/') });   // pages while reading: slow is fine, stalled isn't
        const type = r.headers.get('content-type') || 'application/octet-stream';
        return { status: r.status, type, body: await readBody(r), cache: r.ok && type.startsWith('image/') };
      }

      const store = p.match(/^\/k\/store\/([a-z0-9-]{1,40})$/);
      if (store) {
        const file = path.join(dataDir, store[1] + '.json');
        if (method === 'GET') {
          const b = await readStore(file);
          return { status: 200, type: 'application/json', body: b || 'null' };
        }
        if (method === 'PUT') {
          JSON.parse(req.body); // only valid JSON is saved
          await writeAtomic(file, req.body, true);
          return json(200, { ok: true });
        }
      }

      if (p === '/k/dl/start' && method === 'POST') {
        const b = JSON.parse(req.body || '{}');
        if (b.cover) b.cover = unwrap(b.cover);
        const pages = Array.isArray(b.pages) ? b.pages.map(unwrap).filter(allowedUrl) : [];
        if (!b.provider || !b.seriesSlug || !b.chapterSlug || !pages.length) return json(400, { error: 'Nothing to download.' });
        const id = dlId(b.provider, b.seriesSlug, b.chapterSlug);
        if (!queue.some(j => j.id === id && live(j))) {
          queue.push({ id, provider: String(b.provider), seriesSlug: String(b.seriesSlug), seriesTitle: String(b.seriesTitle || b.seriesSlug),
            cover: b.cover || null, chapterSlug: String(b.chapterSlug), chapterName: String(b.chapterName || b.chapterSlug),
            number: b.number ?? null, pages, done: 0, state: 'queued', auto: !!b.auto });
          pump();
        }
        return json(200, { ok: true, id });
      }
      if (p === '/k/dl/cancel' && method === 'POST') {
        const { id } = JSON.parse(req.body || '{}');
        for (const j of queue) if (j.id === id || id === '*') {
          j.cancelled = true;
          if (j.state === 'queued' || j.state === 'paused') {
            if (j.state === 'paused') fsp.rm(chapterDir(j.provider, j.seriesSlug, j.chapterSlug) + '.part', { recursive: true, force: true }).catch(() => {});
            j.state = 'cancelled'; j.files = null;
            setTimeout(() => { const i = queue.indexOf(j); if (i >= 0 && !live(j)) queue.splice(i, 1); }, 60000);
          }
        }
        return json(200, { ok: true });
      }
      if ((p === '/k/dl/pause' || p === '/k/dl/resume') && method === 'POST') {
        const b = JSON.parse(req.body || '{}'), pick = j => b.id ? j.id === b.id : b.series === '*' || seriesKey(j) === b.series;
        const pause = p === '/k/dl/pause';
        for (const j of queue) {
          if (!pick(j) || j.cancelled) continue;
          if (pause && (j.state === 'queued' || j.state === 'downloading')) { j.paused = true; if (j.state === 'queued') j.state = 'paused'; }
          if (!pause && (j.state === 'paused' || j.paused)) { j.paused = false; if (j.state === 'paused') j.state = 'queued'; }
        }
        if (!pause) pump();
        return json(200, { ok: true, jobs: queue.map(jobView) });
      }
      if (p === '/k/dl/queue' && method === 'GET') return json(200, { jobs: queue.map(jobView) });
      if (p === '/k/dl/list' && method === 'GET') {
        let disk = null;
        try { await fsp.mkdir(downloadsDir, { recursive: true }); const st = await fsp.statfs(downloadsDir); disk = { free: st.bavail * st.bsize, total: st.blocks * st.bsize }; } catch {}
        return json(200, { series: await listDownloads(), disk });
      }
      if (p === '/k/dl/delete' && method === 'POST') {
        const b = JSON.parse(req.body || '{}');
        if (b.id) {
          const [provider, seriesSlug, ...rest] = String(b.id).split(':');
          await fsp.rm(chapterDir(provider, seriesSlug, rest.join(':')), { recursive: true, force: true });
          const sdir = seriesDir(provider, seriesSlug);
          const left = (await fsp.readdir(sdir, { withFileTypes: true }).catch(() => [])).filter(d => d.isDirectory());
          if (!left.length) await fsp.rm(sdir, { recursive: true, force: true });
        } else if (b.series) {
          const [provider, ...slug] = String(b.series).split(':');
          await fsp.rm(seriesDir(provider, slug.join(':')), { recursive: true, force: true });
        }
        return json(200, { ok: true });
      }
      if (p === '/k/dl/cbz' && method === 'GET') return await cbz(query);
      const file = p.match(/^\/k\/dl\/file\/([^/]+)\/([^/]+)(?:\/([^/]+))?$/);
      if (file && method === 'GET') {
        const parts = file.slice(1).filter(Boolean).map(decodeURIComponent);
        if (parts.some(x => x === '..' || x.includes('/') || x.includes('\\'))) return json(400, { error: 'Bad path' });
        const full = path.join(downloadsDir, ...parts);
        if (!full.startsWith(downloadsDir + path.sep)) return json(400, { error: 'Bad path' });
        const ext = path.extname(full).slice(1).toLowerCase();
        if (!fs.existsSync(full)) return json(404, { error: 'Not downloaded' });
        return { status: 200, file: full, type: MIME[ext] || 'application/octet-stream' };
      }
      if (p === '/k/window-icon' && method === 'POST') {
        // The window and taskbar icon, recoloured to match your theme (a PNG made by the page).
        const { png } = JSON.parse(req.body || '{}');
        if (typeof png !== 'string' || !png.startsWith('data:image/png;base64,') || png.length > 3e6) return json(400, { error: 'Bad icon' });
        onWindowIcon?.(png);
        return json(200, { ok: true });
      }
      if (p === '/k/open-downloads' && method === 'POST') { onOpenPath?.(downloadsDir); return json(200, { ok: true }); }
      if (p === '/k/sources/hosts' && method === 'POST') {
        const { hosts } = JSON.parse(req.body || '{}');
        EXTRA_HOSTS.clear();
        for (const h of Array.isArray(hosts) ? hosts.slice(0, 400) : []) if (typeof h === 'string' && /^(?=.{3,200}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(h) && !/^(localhost|\d+\.\d+\.\d+\.\d+)$/i.test(h)) EXTRA_HOSTS.add(h.toLowerCase());
        return json(200, { ok: true, hosts: EXTRA_HOSTS.size });
      }
      if (p === '/k/open-external' && method === 'POST') {
        const { url } = JSON.parse(req.body || '{}');
        if (!allowedUrl(url) && !/^https:\/\/(github\.com|checkout\.paystack\.com)\//.test(url)) return json(400, { error: 'Not allowed' });   // Paystack's checkout: buying Koins
        onOpenExternal?.(url);
        return json(200, { ok: true });
      }
      return json(404, { error: 'Not found' });
    } catch (e) {
      return json(e.status || 500, { error: e.message || 'Something went wrong.' });
    }
  };
}
