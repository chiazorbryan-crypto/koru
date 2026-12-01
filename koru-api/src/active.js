// How many people use Koru, without knowing who.
//
// POST /v1/count/open {day, week, month, app}   from Koru Reader, no sign-in and nothing about the person
//   The Reader remembers by itself what it already told: true = the first time open this (UTC) day, week or month. The server only adds one
//   to that day's, week's and month's number. There's no code or id for a person or a device, so nobody can be followed.
//   Team members' Readers don't send it. One network can add at most 40 a day: for that a scrambled form of the network address is kept
//   until the day ends, never the address.
// GET /v1/studio/staff/active   leads: readers (from above), creators and the team (accounts used lately; the team isn't in the other two)
import { json, err, sha256 } from './util.js';
import { network } from './stats.js';

const DAY = 864e5, MAX_PER_NETWORK = 40, APPS = ['windows', 'android'], MAX_BODY = 300;
const iso = t => new Date(t).toISOString().slice(0, 10);
export const weekOf = t => { const d = new Date(iso(t) + 'T00:00:00Z'); return iso(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY); };   // its Monday

export async function countOpen(req, env) {
  if (Number(req.headers.get('Content-Length')) > MAX_BODY) return err(413, 'Too big');
  let b; try { const t = await req.text(); b = t.length <= MAX_BODY && JSON.parse(t); } catch {}
  if (!b || typeof b !== 'object' || !APPS.includes(b.app)) return err(400, 'Bad request');
  const want = ['day', 'week', 'month'].filter(k => b[k] === true); if (!want.length) return err(400, 'Nothing to count');
  const now = Date.now(), day = iso(now), keys = { day, week: weekOf(now), month: day.slice(0, 7) };
  const net = (await sha256(['open', day, env.TICKET_SECRET || '', network(req.headers.get('CF-Connecting-IP') || '')].join('|'))).slice(0, 24);
  const r = await env.DB.prepare('INSERT INTO open_net (day, net, n) VALUES (?1, ?2, 1) ON CONFLICT (day, net) DO UPDATE SET n = n + 1 WHERE n < ?3').bind(day, net, MAX_PER_NETWORK).run();
  if (!r.meta.changes) return json({ ok: true });   // enough from there today; the app needn't try again
  await env.DB.batch([
    ...want.map(k => env.DB.prepare('INSERT INTO open_counts (period, key, app, n) VALUES (?, ?, ?, 1) ON CONFLICT (period, key, app) DO UPDATE SET n = n + 1').bind(k, keys[k], b.app)),
    env.DB.prepare('DELETE FROM open_net WHERE day < ?').bind(day)
  ]);
  return json({ ok: true });
}

const ROLES = `(TRIM(COALESCE(u.roles, '')) != '')`, TEST = `(u.login GLOB 'tester[0-9]*')`;
export async function activeStaff({ env, me, h, staff }) {
  if (!staff.lead) return err(403, 'Only a team lead can see this.');
  const { one, all } = h, now = Date.now(), day = iso(now), from = iso(now - 59 * DAY);
  const [rows, people] = await Promise.all([
    all(env, `SELECT period, key, app, n FROM open_counts WHERE (period = 'day' AND key >= ?1) OR (period = 'week' AND key >= ?2) OR (period = 'month' AND key >= ?3) ORDER BY key`, from, iso(now - 26 * 7 * DAY), iso(now - 365 * DAY).slice(0, 7)),
    one(env, `SELECT ${['day', 'week', 'month'].map((k, i) => `COUNT(DISTINCT CASE WHEN s.last > ?${i + 1} AND NOT ${ROLES} AND c.user_id IS NOT NULL THEN u.id END) AS creators_${k}, COUNT(DISTINCT CASE WHEN s.last > ?${i + 1} AND ${ROLES} THEN u.id END) AS team_${k}, COUNT(DISTINCT CASE WHEN s.last > ?${i + 1} AND NOT ${ROLES} AND c.user_id IS NULL THEN u.id END) AS accounts_${k}`).join(', ')}
      FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN creator_profiles c ON c.user_id = u.id WHERE NOT ${TEST} OR ?4`, now - DAY, now - 7 * DAY, now - 30 * DAY, env.ENVIRONMENT === 'dev' ? 1 : 0)
  ]);
  const part = p => { const o = {}; for (const r of rows) if (r.period === p) { const x = o[r.key] ||= { key: r.key, windows: 0, android: 0, n: 0 }; x[r.app] = r.n; x.n += r.n; } return Object.values(o); };
  const days = part('day'), weeks = part('week'), months = part('month'), at = (l, k) => l.find(x => x.key === k) || { key: k, windows: 0, android: 0, n: 0 };
  const last30 = days.filter(x => x.key < day && x.key >= iso(now - 30 * DAY));
  return json({ readers: { today: at(days, day), week: at(weeks, weekOf(now)), month: at(months, day.slice(0, 7)), daily: Math.round(last30.reduce((n, x) => n + x.n, 0) / 30), days, weeks, months },
    creators: { day: people.creators_day, week: people.creators_week, month: people.creators_month }, team: { day: people.team_day, week: people.team_week, month: people.team_month }, accounts: { day: people.accounts_day, week: people.accounts_week, month: people.accounts_month } }, 200, { 'Cache-Control': 'private, no-store' });
}
