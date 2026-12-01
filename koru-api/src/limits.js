// How much room people may use, so storage stays inside Cloudflare's free part and can't cost money by surprise.
// The database counts every stored file by itself (the triggers in 0011_safety.sql), so nothing has to be added up here.
//   CREATOR_MB   what one creator may store (works and profile pictures)
//   STORE_MB     what everything together may be, chat pictures included (the free part is 10 GB for the whole account)
//   FILES_HOUR   how many files one creator may upload in an hour
import { err } from './util.js';

const MB = 1e6, of = (env, k, d) => (Number(env[k]) > 0 ? Number(env[k]) : d);
export const creatorMax = env => of(env, 'CREATOR_MB', 1000) * MB;
const storeMax = env => of(env, 'STORE_MB', 2000) * MB;
const total = async env => (await env.DB.prepare('SELECT bytes FROM storage WHERE owner = 0').first('bytes')) || 0;
export const used = async (env, owner) => (await env.DB.prepare('SELECT bytes FROM storage WHERE owner = ?').bind(owner).first('bytes')) || 0;

const FULL = 'Koru\'s storage is full right now. The team has to make room first; what you have is safe.';
// null when there's room. Counts this try towards the hour
export async function noRoom(env, owner, bytes, now) {
  const hour = Math.floor(now / 36e5), r = await env.DB.prepare('INSERT INTO storage (owner, bytes, hour, n) VALUES (?1, 0, ?2, 1) ON CONFLICT (owner) DO UPDATE SET n = CASE WHEN hour = ?2 THEN n + 1 ELSE 1 END, hour = ?2 RETURNING bytes, n').bind(owner, hour).first();
  if (r.n > of(env, 'FILES_HOUR', 1500)) return err(429, 'That\'s a lot of uploads. Try again in an hour.');
  if (r.bytes + bytes > creatorMax(env)) return err(413, `You've used your ${creatorMax(env) >= 1e9 ? creatorMax(env) / 1e9 + ' GB' : creatorMax(env) / MB + ' MB'}. Delete pages or works you don't need, then try again.`);
  if (await total(env) + bytes > storeMax(env)) return err(507, FULL);
  return null;
}
// chat pictures: only the whole store is checked, with a little kept free for chat when Studio is already full
export const chatFull = async (env, bytes) => await total(env) + bytes > storeMax(env) + 500 * MB ? err(507, FULL) : null;
