// Restore a backup of the old koru-together server into koru-api, then check every record came across intact.
//   node scripts/restore.mjs <backupDir> <apiBase> <adminTokenFile>
// 1. checks every backup file against its SHA-256 in manifest.json
// 2. imports people, crews, memberships, every message (same ids), uploads (same ids) and account-sync files
//    (old sign-in sessions are never imported)
// 3. reads it all back through the admin export routes and compares it field by field
// Picture links that pointed at the old server are rewritten to the new one, so they keep working after the
// old server is retired.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const [dir, API, tokenFile] = process.argv.slice(2);
if (!dir || !API || !tokenFile) { console.log('usage: node scripts/restore.mjs <backupDir> <apiBase> <adminTokenFile>'); process.exit(2); }
const TOKEN = fs.readFileSync(tokenFile, 'utf8').trim();
const OLD = 'https://koru-together.clippilot-api.workers.dev';
const NEW = API.replace(/\/+$/, '');
const rewrite = v => typeof v === 'string' ? v.split(OLD + '/media/').join(NEW + '/media/') : v;
const problems = [];
const check = (what, cond) => { if (!cond) problems.push(what); };
async function call(p, { method = 'GET', body, raw, type } = {}) {
  const r = await fetch(NEW + p, { method, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': type || 'application/json' }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${p} -> ${r.status} ${JSON.stringify(j)}`);
  return j;
}

// ---- 1. integrity ----
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
let bad = 0;
for (const [rel, f] of Object.entries(manifest.files)) {
  const b = fs.readFileSync(path.join(dir, rel));
  if (b.length !== f.bytes || crypto.createHash('sha256').update(b).digest('hex') !== f.sha256) { bad++; problems.push('checksum ' + rel); }
}
console.log(`integrity: ${Object.keys(manifest.files).length} files checked, ${bad} bad`);
if (bad) { console.log(problems.join('\n')); process.exit(1); }

const read = rel => JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8'));
const hub = read('hub.json');
const users = hub.users.map(u => ({ ...u, profile: rewrite(u.profile) }));

// ---- 2. import ----
console.log('import hub:', JSON.stringify(await call('/v1/admin/import/hub', { method: 'POST', body: { users, crews: hub.crews, members: hub.members } })));
const crewMsgs = {};
for (const c of hub.crews) {
  const msgs = read(`crews/${c.id}.json`).msgs.map(r => ({ ...r, data: rewrite(r.data) }));
  crewMsgs[c.id] = msgs;
  for (let i = 0; i < msgs.length; i += 200) await call(`/v1/admin/import/messages/${c.id}`, { method: 'POST', body: { rows: msgs.slice(i, i + 200) } });
  console.log(`import crew ${c.id}: ${msgs.length} messages`);
}
const media = read('media.json').media;
for (const m of media) await call(`/v1/admin/import/media/${m.id}?owner=${m.owner}`, { method: 'PUT', raw: fs.readFileSync(path.join(dir, 'media', m.id)), type: m.type });
console.log(`import media: ${media.length} files`);
const vaultFiles = {};
for (const f of fs.readdirSync(path.join(dir, 'vaults'))) {
  const uid = f.replace('.json', ''), rows = read('vaults/' + f).rows, by = new Map();
  for (const r of rows) by.set(r.device, (by.get(r.device) || '') + r.body);
  vaultFiles[uid] = [...by].map(([device, text]) => ({ device, text }));
  await call(`/v1/admin/import/vault/${uid}`, { method: 'POST', body: { files: vaultFiles[uid] } });
}
console.log(`import vaults: ${Object.keys(vaultFiles).length} people`);

// ---- 3. read back and compare ----
const now = await call('/v1/admin/export/hub');
for (const u of users) {
  const n = now.users.find(x => x.id === u.id);
  check(`user ${u.id} missing`, !!n);
  if (n) for (const k of ['login', 'name', 'nick', 'avatar', 'profile']) check(`user ${u.id} ${k}`, (n[k] ?? null) === (u[k] ?? null));
}
for (const c of hub.crews) {
  const n = now.conversations.find(x => x.id === c.id);
  check(`crew ${c.id} missing`, !!n);
  if (n) { check(`crew ${c.id} name`, n.name === c.name); check(`crew ${c.id} owner`, n.owner === c.owner); check(`crew ${c.id} created`, n.created === c.created); check(`crew ${c.id} kind`, n.kind === 'crew'); }
}
for (const x of hub.members) {
  const n = now.members.find(y => y.conversation_id === x.crew && y.user_id === x.user);
  check(`member ${x.crew}/${x.user} missing`, !!n);
  if (n) { check(`member ${x.crew}/${x.user} added`, n.added === x.added); check(`member ${x.crew}/${x.user} role`, n.role === (hub.crews.find(c => c.id === x.crew)?.owner === x.user ? 'owner' : 'member')); }
}
check('no extra members', now.members.length === hub.members.length);
let msgCount = 0;
for (const c of hub.crews) {
  const got = (await call(`/v1/admin/export/crew/${c.id}`)).msgs, want = crewMsgs[c.id];
  check(`crew ${c.id} message count ${got.length} vs ${want.length}`, got.length === want.length);
  for (const w of want) {
    const g = got.find(x => x.id === w.id);
    check(`message ${c.id}#${w.id} missing`, !!g);
    if (g) for (const k of ['at', 'user', 'name', 'kind', 'text', 'data', 'reply', 'edited', 'deleted', 'reacts', 'pinned', 'fwd']) check(`message ${c.id}#${w.id} ${k}`, (g[k] ?? null) === (w[k] ?? null));
    msgCount++;
  }
}
let mediaOk = 0;
for (const m of media) {
  const r = await fetch(NEW + '/media/' + m.id);
  const b = Buffer.from(await r.arrayBuffer());
  const same = r.ok && crypto.createHash('sha256').update(b).digest('hex') === manifest.files['media/' + m.id].sha256 && r.headers.get('content-type') === m.type;
  check(`media ${m.id}`, same); if (same) mediaOk++;
}
for (const [uid, files] of Object.entries(vaultFiles)) {
  const got = (await call(`/v1/admin/export/vault/${uid}`)).files.map(f => JSON.stringify(f)).sort();
  const want = files.map(f => JSON.stringify(JSON.parse(f.text))).sort();
  check(`vault ${uid}`, JSON.stringify(got) === JSON.stringify(want));
}
const summary = { users: users.length, crews: hub.crews.length, members: hub.members.length, messages: msgCount, media: `${mediaOk}/${media.length}`, vaults: Object.keys(vaultFiles).length, problems };
console.log(JSON.stringify(summary, null, 2));
// only once everything above was verified: the people of each crew become friends, and a crew of two becomes their direct chat
if (!problems.length) console.log('friends:', JSON.stringify(await call('/v1/admin/import/friends', { method: 'POST', body: { crews: hub.crews.map(c => c.id) } })));
process.exit(problems.length ? 1 : 0);
