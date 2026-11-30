// Vault: one Durable Object per person. Everything Koru saves to your account (library, history, read marks,
// ratings, notes, shelves, stats, streaks, look), one file per device; the app merges them.
// Same as the old server's Vault, except an unchanged file isn't written again (Koru re-sends every few minutes).
import { DurableObject } from 'cloudflare:workers';
import { sha256 } from './util.js';

const PART = 900 * 1024, MAX_DEVICES = 10;

export class Vault extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS files (device TEXT NOT NULL, part INTEGER NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (device, part))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS hashes (device TEXT PRIMARY KEY, hash TEXT NOT NULL, at INTEGER NOT NULL)`);
  }
  async put(device, text) {
    const hash = await sha256(text);
    const had = this.sql.exec('SELECT hash, at FROM hashes WHERE device = ?', device).toArray()[0];
    if (had && had.hash === hash) return { at: had.at, unchanged: true };
    const at = Date.now();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM files WHERE device = ?', device);
      for (let i = 0, part = 0; i < text.length || part === 0; i += PART, part++) this.sql.exec('INSERT INTO files (device, part, at, body) VALUES (?, ?, ?, ?)', device, part, at, text.slice(i, i + PART));
      this.sql.exec('INSERT INTO hashes (device, hash, at) VALUES (?, ?, ?) ON CONFLICT(device) DO UPDATE SET hash = excluded.hash, at = excluded.at', device, hash, at);
      for (const o of this.sql.exec('SELECT device FROM hashes ORDER BY at DESC LIMIT -1 OFFSET ?', MAX_DEVICES).toArray()) {
        this.sql.exec('DELETE FROM files WHERE device = ?', o.device); this.sql.exec('DELETE FROM hashes WHERE device = ?', o.device);
      }
    });
    return { at };
  }
  async list() {
    const by = new Map();
    for (const r of this.sql.exec('SELECT device, part, body FROM files ORDER BY device, part').toArray()) by.set(r.device, (by.get(r.device) || '') + r.body);
    const out = [];
    for (const t of by.values()) { try { out.push(JSON.parse(t)); } catch {} }
    return out;
  }
  async times() { return this.sql.exec('SELECT device, at FROM hashes').toArray(); }
  async drop(device) { this.sql.exec('DELETE FROM files WHERE device = ?', device); this.sql.exec('DELETE FROM hashes WHERE device = ?', device); }
  async dropAll() { this.sql.exec('DELETE FROM files'); this.sql.exec('DELETE FROM hashes'); }
}
