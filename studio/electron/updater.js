// Studio's updates: it looks at the Koru releases on GitHub whose tag starts with "studio-v", downloads the newer installer, checks it against
// the fingerprint GitHub gives for it, and installs it. Koru Reader's own releases are never touched (electron/updater.js looks at v... only).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

// Koru's repo is moving to the Koru-reader organization: the new address is asked first, the old one is the fallback
// (GitHub also redirects it once it has moved). Installers are taken from either.
const APIS = ['https://api.github.com/repos/Koru-reader/koru', 'https://api.github.com/repos/chiazorbryan-crypto/koru'], TAG = /^studio-v(\d+\.\d+\.\d+)$/, ASSET = /^Koru-Studio-Setup-(\d+\.\d+\.\d+)\.exe$/;
const parse = v => String(v || '').split('.').map(n => parseInt(n, 10) || 0);
export const newer = (a, b) => { const x = parse(a), y = parse(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
// the newest Studio among the releases
export function pick(list) {
  let best = null;
  for (const r of Array.isArray(list) ? list : []) {
    const v = TAG.exec(r?.tag_name || '')?.[1]; if (!v || r.draft || r.prerelease) continue;
    const a = (r.assets || []).find(x => ASSET.exec(x.name || '')?.[1] === v && APIS.some(api => String(x.url || '').startsWith(api + '/releases/assets/'))); if (!a) continue;
    if (!best || newer(v, best.version)) best = { version: v, name: String(r.name || 'Koru Studio ' + v).slice(0, 80), notes: String(r.body || '').slice(0, 4000), asset: { name: a.name, size: a.size, api: a.url, sha: /^sha256:([0-9a-f]{64})$/.exec(a.digest || '')?.[1] || null } };
  }
  return best;
}
const json = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
export function createUpdater({ app, fetchImpl, can }) {
  const H = { 'User-Agent': 'Koru-Studio', 'X-GitHub-Api-Version': '2022-11-28' }; let last = null, at = 0, job = null;
  async function check(force) {
    if (at && !force && Date.now() - at < 30 * 60e3) return last;
    let r; for (const api of APIS) { r = await fetchImpl(api + '/releases?per_page=40', { headers: { ...H, Accept: 'application/vnd.github+json' }, credentials: 'omit' }); if (r.status !== 404) break; }
    if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? 'GitHub is busy, try again in a bit.' : 'Couldn\'t reach GitHub (' + r.status + ').');
    last = pick(await r.json()); at = Date.now(); return last;
  }
  async function download(info) {
    const a = info.asset, file = path.join(os.tmpdir(), a.name); job = { state: 'downloading', done: 0, total: a.size, version: info.version };
    const r = await fetchImpl(a.api, { headers: { ...H, Accept: 'application/octet-stream' }, credentials: 'omit' }); if (!r.ok || !r.body) throw new Error('Download failed (' + r.status + ').');
    const out = fs.createWriteStream(file + '.part'), hash = crypto.createHash('sha256'), rd = r.body.getReader();
    try { for (;;) { const { done, value } = await rd.read(); if (done) break; job.done += value.length; if (job.done > a.size) throw new Error('The download isn\'t what GitHub said.'); hash.update(value); if (!out.write(Buffer.from(value))) await new Promise(q => out.once('drain', q)); } } finally { await new Promise(q => out.end(q)); }
    if (job.done !== a.size || (a.sha && hash.digest('hex') !== a.sha)) { fs.rmSync(file + '.part', { force: true }); throw new Error('The download was damaged. Try again.'); }
    fs.renameSync(file + '.part', file); job = { state: 'ready', file, version: info.version, name: info.name, done: a.size, total: a.size };
  }
  app.on('will-quit', () => { if (job?.state === 'ready' && job.onQuit && fs.existsSync(job.file)) { try { spawn(job.file, ['/S'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch {} } });
  const status = () => { const { file, ...j } = job || { state: 'idle' }; return j; };
  return async (request, p) => {
    const sub = p.slice('/k/app-update'.length), post = request.method === 'POST', current = app.getVersion();
    try {
      if (sub === '/check') { const i = await check(new URL(request.url).searchParams.get('force') === '1'); return json(200, { current, latest: i?.version || current, newer: !!i && newer(i.version, current), name: i?.name || '', notes: i?.notes || '', size: i?.asset.size || 0, canInstall: can() }); }
      if (sub === '/status') return json(200, status());
      if (sub === '/download' && post) {
        if (!can()) return json(400, { error: 'Updates install from the installed Koru Studio only.' }); if (['downloading', 'ready', 'installing'].includes(job?.state)) return json(200, status());
        const i = await check(true); if (!i || !newer(i.version, current)) return json(200, { state: 'idle' }); download(i).catch(e => { job = { state: 'failed', error: e.message, done: 0, total: 0 }; }); return json(200, status());
      }
      if (sub === '/on-quit' && post) { if (job?.state === 'ready') job.onQuit = true; return json(200, { ok: !!job?.onQuit }); }
      if (sub === '/install' && post) {
        if (!can()) return json(400, { error: 'Updates install from the installed Koru Studio only.' }); if (job?.state !== 'ready' || !fs.existsSync(job.file)) return json(409, { error: 'It isn\'t downloaded yet.' });
        const f = job.file; job.state = 'installing'; setTimeout(() => { spawn(f, ['/S', '--force-run'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); app.quit(); }, 600); return json(200, { ok: true });
      }
      return json(404, { error: 'Not found' });
    } catch (e) { return json(502, { error: e.message || 'Update error' }); }
  };
}
