// Read-only backup of koru-api (the new server) into a dated folder, with a SHA-256 manifest.
//   node scripts/backup-new.mjs <apiBase> <adminTokenFile> [outDir]
// The token is a Koru staff sign-in (users.roles has 'admin'), read from a file outside the repo and never printed.
// Covers people, crews, messages, uploads, sync files, and Studio (works, files, rights, contracts, catalogue).
// Nothing on the server changes: it only uses GET /v1/admin/export/* and GET /v1/media/<id>.
// There is no restore script for Studio's part yet.
// Sign-in sessions, invites, blocks, reports and notifications aren't in the export routes, so they aren't backed up here
// (D1 Time Travel covers them).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const [base, tokenFile, outArg] = process.argv.slice(2);
if (!base || !tokenFile) { console.log('usage: node scripts/backup-new.mjs <apiBase> <adminTokenFile> [outDir]'); process.exit(2); }
const API = base.replace(/\/+$/, '');
const TOKEN = fs.readFileSync(tokenFile, 'utf8').trim();
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT = outArg || path.join('C:/Users/Admin/Projects/Koru-projects/Koru-backups', 'new-' + stamp);
if (fs.existsSync(OUT) && fs.readdirSync(OUT).length) { console.log(`${OUT} isn't empty; pick another folder`); process.exit(2); }
for (const d of ['crews', 'media', 'vaults', 'studio']) fs.mkdirSync(path.join(OUT, d), { recursive: true });

const manifest = { from: API, at: new Date().toISOString(), complete: false, files: {} };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
function save(rel, buf) { fs.writeFileSync(path.join(OUT, rel), buf); manifest.files[rel] = { sha256: sha(buf), bytes: buf.length }; }
async function get(p, admin = true) {
  let last = '';
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(API + p, { headers: admin ? { Authorization: 'Bearer ' + TOKEN } : {} });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
      last = String(r.status);
      if ([401, 403, 404].includes(r.status)) break;   // trying again won't help
    } catch (e) { last = e.message; }
    await new Promise(z => setTimeout(z, 1000 * (i + 1)));
  }
  throw new Error(`GET ${p} failed (${last})`);
}

const hubBuf = await get('/v1/admin/export/hub'); save('hub.json', hubBuf);
const hub = JSON.parse(hubBuf);
const counts = { users: hub.users.length, conversations: hub.conversations.length, members: hub.members.length, messages: 0, media: 0, mediaBytes: 0, vaults: 0, problems: [] };
for (const c of hub.conversations) {
  const b = await get('/v1/admin/export/crew/' + c.id); save(`crews/${c.id}.json`, b);
  counts.messages += JSON.parse(b).msgs.length;
}
for (const m of hub.media) {
  try {
    const b = await get('/v1/media/' + m.id, false);
    if (b.length !== m.size) throw new Error(`got ${b.length} bytes, expected ${m.size}`);
    save(`media/${m.id}`, b); counts.media++; counts.mediaBytes += b.length;
  } catch (e) { counts.problems.push(`media ${m.id}: ${e.message}`); }   // reported, and makes the run fail at the end
}
for (const u of hub.users) {
  const b = await get('/v1/admin/export/vault/' + u.id);
  if (JSON.parse(b).files.length) { save(`vaults/${u.id}.json`, b); counts.vaults++; }
}
const stBuf = await get('/v1/admin/export/studio'); save('studio.json', stBuf);
const st = JSON.parse(stBuf);
counts.works = st.series.length; counts.contracts = st.contracts.length; counts.publications = st.publications.length; counts.studioFiles = 0;
for (const f of st.studio_files) {
  try { const b = await get('/v1/admin/export/studio-file/' + f.id); if (b.length !== f.size) throw new Error(`got ${b.length} bytes, expected ${f.size}`); save('studio/' + f.id, b); counts.studioFiles++; }
  catch (e) { counts.problems.push(`studio file ${f.id}: ${e.message}`); }
}
// read every saved file back and check it
for (const [rel, f] of Object.entries(manifest.files)) if (sha(fs.readFileSync(path.join(OUT, rel))) !== f.sha256) counts.problems.push('checksum ' + rel);
manifest.counts = counts;
manifest.complete = counts.problems.length === 0;
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify({ out: OUT, complete: manifest.complete, counts }, null, 2));
process.exit(manifest.complete ? 0 : 1);
