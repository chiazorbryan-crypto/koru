// Read-only backup of the old koru-together server into a dated folder, with a SHA-256 manifest.
//   node scripts/backup-old.mjs [outDir]
// Reads the export key from %USERPROFILE%\.koru-secrets\old-export.key (never printed, never stored in the repo).
// Sign-in sessions are NOT exported (only their count): everyone signs in once on the new server.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const OLD = 'https://koru-together.clippilot-api.workers.dev';
const KEY = fs.readFileSync(path.join(os.homedir(), '.koru-secrets', 'old-export.key'), 'utf8').trim();
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT = process.argv[2] || path.join('C:/Users/Admin/Projects/Koru-projects/Koru-backups', stamp);
fs.mkdirSync(path.join(OUT, 'crews'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'media'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'vaults'), { recursive: true });

const manifest = { from: OLD, at: new Date().toISOString(), files: {} };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
function save(rel, buf) { fs.writeFileSync(path.join(OUT, rel), buf); manifest.files[rel] = { sha256: sha(buf), bytes: buf.length }; }
async function get(p, raw = false) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(OLD + p, { headers: raw ? {} : { 'X-Koru-Export': KEY } });
    if (r.ok) return raw ? Buffer.from(await r.arrayBuffer()) : Buffer.from(await r.text());
    if (r.status === 404) throw new Error('404 ' + p);
    await new Promise(z => setTimeout(z, 1000 * (i + 1)));
  }
  throw new Error('failed ' + p);
}

const hubBuf = await get('/admin/export/hub'); save('hub.json', hubBuf);
const hub = JSON.parse(hubBuf);
const counts = { users: hub.users.length, crews: hub.crews.length, members: hub.members.length, sessionsNotExported: hub.sessions, messages: 0, media: 0, mediaBytes: 0, vaults: 0 };
for (const c of hub.crews) {
  const b = await get('/admin/export/crew/' + c.id); save(`crews/${c.id}.json`, b);
  counts.messages += JSON.parse(b).msgs.length;
}
const mlBuf = await get('/admin/export/media'); save('media.json', mlBuf);
for (const m of JSON.parse(mlBuf).media) {
  const b = await get('/media/' + m.id, true);
  if (b.length !== m.size) throw new Error(`media ${m.id}: got ${b.length} bytes, expected ${m.size}`);
  save(`media/${m.id}`, b); counts.media++; counts.mediaBytes += b.length;
}
for (const u of hub.users) {
  const b = await get('/admin/export/vault/' + u.id); const v = JSON.parse(b);
  if (v.rows.length) { save(`vaults/${u.id}.json`, b); counts.vaults++; }
}
manifest.counts = counts;
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify({ out: OUT, counts }, null, 2));
