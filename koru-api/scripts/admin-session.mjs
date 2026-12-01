// A one-off staff sign-in for restore.mjs: a made-up staff person with one session, straight in the database, taken out again afterwards.
//   node scripts/admin-session.mjs make <tokenFile> [wrangler d1 flags, e.g. --local --persist-to X, or --remote]
//   node scripts/admin-session.mjs revoke <tokenFile> [the same flags]
// The token is only ever written to <tokenFile> (keep it outside the repo); the database only gets its SHA-256.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [cmd, file, ...flags] = process.argv.slice(2), ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!['make', 'revoke'].includes(cmd) || !file || !flags.some(f => f === '--local' || f === '--remote')) { console.log('usage: admin-session.mjs make|revoke <tokenFile> --local|--remote [...]'); process.exit(2); }
if (path.resolve(file).startsWith(ROOT)) { console.log('Keep the token file outside the repo.'); process.exit(2); }
const ID = 899999999999, sha = t => crypto.createHash('sha256').update(t).digest('hex');   // below Team ID accounts (900 billion up); not a Google id in use
const sql = s => { const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), 'd1', 'execute', 'koru', ...flags, '--json', '--command', s], { cwd: ROOT, encoding: 'utf8', windowsHide: true, env: { ...process.env, CI: '1' } }); if (r.status !== 0) { console.log('database said no:', (r.stderr || r.stdout).slice(-600)); process.exit(1); } return r.stdout; };
if (cmd === 'make') {
  const A = 'abcdefghijkmnpqrstuvwxyz23456789', token = [...crypto.randomBytes(40)].map(x => A[x % 32]).join(''), t = Date.now();
  sql(`INSERT INTO users (id, login, name, roles, joined, updated) VALUES (${ID}, 'koru-restore', 'Restore', 'admin', ${t}, ${t}); INSERT INTO sessions (hash, user_id, label, created, last, expires) VALUES ('${sha(token)}', ${ID}, 'restore', ${t}, ${t}, ${t + 2 * 3600e3})`);
  fs.writeFileSync(file, token); console.log('made; it stops by itself in 2 hours');
} else {
  sql(`DELETE FROM sessions WHERE user_id = ${ID}; DELETE FROM users WHERE id = ${ID}`);
  fs.rmSync(file, { force: true });
  console.log('taken out:', /"n":\s*0/.test(sql(`SELECT COUNT(*) AS n FROM users WHERE id = ${ID}`)));
}
