// Earned badges: small badges people earn by using Koru, shown next to their name in chat, comments and on their profile card.
// The server works them out and keeps them in the profile as `earned` (the app can't write that field), so nobody can
// give themselves one. Team, creator, supporter and early supporter come from what the server knows; reading streaks and
// chapters come from the reading stats the app syncs.
//
// Worked out again when the app opens (GET /me), when reading stats sync (POST /me/profile) and when the wallet opens.
import { prof, EARNED_IDS } from './util.js';
import { LIVE } from './catalogue.js';

export const EARLY_UNTIL = Date.UTC(2027, 0, 1);   // joined Koru in 2026
const TEAM = /(^| )(admin|lead|reviewer|rights|legal|publisher|recruiter|finance|member)( |$)/;
const STREAK = [[365, 'streak365'], [100, 'streak100'], [30, 'streak30'], [7, 'streak7']];      // the best one only
const CHAPTERS = [[5000, 'ch5000'], [1000, 'ch1000'], [100, 'ch100']];

// the badges this account has earned, in the order they're shown
export async function earnedFor(env, u, stats = prof(u).stats) {
  const got = new Set(), now = Date.now();
  if (TEAM.test(u.roles || '')) got.add('team');
  const creator = await env.DB.prepare(`SELECT 1 AS x FROM publications p JOIN series s ON s.id = p.series_id WHERE s.owner = ?2 AND ${LIVE.replace(/status|publish_at|rights_until/g, 'p.$&')} LIMIT 1`).bind(now, u.id).first().catch(() => null);
  if (creator) got.add('creator');
  // a real card payment (test payments count only on the local test server)
  const paid = await env.DB.prepare("SELECT 1 AS x FROM koin_payments WHERE user_id = ? AND status = 'paid' AND (mode = 'live' OR ? = 1) LIMIT 1").bind(u.id, env.ENVIRONMENT === 'dev' ? 1 : 0).first().catch(() => null);
  if (paid) got.add('supporter');
  if (u.joined && u.joined < EARLY_UNTIL) got.add('early');
  const best = Math.max(Number(stats?.best) || 0, Number(stats?.streak) || 0), read = Number(stats?.chapters) || 0;
  const s = STREAK.find(([n]) => best >= n); if (s) got.add(s[1]);
  const c = CHAPTERS.find(([n]) => read >= n); if (c) got.add(c[1]);
  return EARNED_IDS.filter(id => got.has(id));
}

// work them out and save them if they changed (only the `earned` field, so nothing else in the profile is touched)
export async function refreshEarned(env, u) {
  const ids = await earnedFor(env, u), had = prof(u).earned;
  if (Array.isArray(had) && had.join() === ids.join()) return ids;
  await env.DB.prepare("UPDATE users SET profile = json_set(COALESCE(NULLIF(profile, ''), '{}'), '$.earned', json(?)) WHERE id = ?").bind(JSON.stringify(ids), u.id).run();
  try { const p = prof(u); p.earned = ids; u.profile = JSON.stringify(p); } catch {}   // the caller's copy shows them at once
  return ids;
}
