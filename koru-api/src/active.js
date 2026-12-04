// How many people use Koru, without knowing who.
//
// POST /v1/count/open {day, week, month, app}   from Koru Reader, no sign-in and nothing about the person
//   The Reader remembers by itself what it already told: true = the first time open this (UTC) day, week or month. The server only adds one
//   to that day's, week's and month's number. There's no code or id for a person or a device, so nobody can be followed.
//   Team members' Readers don't send it. One network can add at most 40 a day: for that a scrambled form of the network address is kept
//   until the day ends, never the address.
//   With {new: true} (the very first time a Reader is opened) it also adds one to that day's new Readers.
// POST /v1/count/day {app, day, minutes, chapters, sessions, crashes, use}   once a day, the totals of one finished day on that Reader:
//   minutes read, chapters finished, times the reader was opened, errors, and which pages were opened (from a fixed list). Each is
//   only added to that day's total for that app (day_totals); nothing says which Reader sent it. The same 40 a day per network applies.
// GET /v1/studio/staff/active   leads: readers (from above), creators and the team (accounts used lately; the team isn't in the other two),
//   sign-ups a day, and the day totals
import { json, err, sha256 } from './util.js';
import { network } from './stats.js';

const DAY = 864e5, MAX_PER_NETWORK = 40, APPS = ['windows', 'android'], MAX_BODY = 300;
export const PAGES = ['library', 'explore', 'search', 'series', 'read', 'together', 'chat', 'music', 'downloads', 'wallet', 'stats', 'wrapped', 'creators', 'settings'];
const CAPS = { minutes: 1440, chapters: 500, sessions: 300, crashes: 200 };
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
    ...(b.new === true && b.day === true ? [add(env, day, b.app, 'new', 1)] : []),
    env.DB.prepare('DELETE FROM open_net WHERE day < ?').bind(day)
  ]);
  return json({ ok: true });
}

const add = (env, day, app, metric, n) => env.DB.prepare('INSERT INTO day_totals (day, app, metric, n) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (day, app, metric) DO UPDATE SET n = n + ?4').bind(day, app, metric, n);
const whole = (v, max) => Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0;
export async function countDay(req, env) {
  if (Number(req.headers.get('Content-Length')) > 1000) return err(413, 'Too big');
  let b; try { const t = await req.text(); b = t.length <= 1000 && JSON.parse(t); } catch {}
  if (!b || typeof b !== 'object' || !APPS.includes(b.app) || typeof b.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.day)) return err(400, 'Bad request');
  const now = Date.now(), today = iso(now);
  if (b.day > iso(now + DAY) || b.day < iso(now - 3 * DAY)) return json({ ok: true });   // too old or in the future: not counted, nothing to retry
  const net = (await sha256(['day', today, env.TICKET_SECRET || '', network(req.headers.get('CF-Connecting-IP') || '')].join('|'))).slice(0, 24);
  const r = await env.DB.prepare('INSERT INTO open_net (day, net, n) VALUES (?1, ?2, 1) ON CONFLICT (day, net) DO UPDATE SET n = n + 1 WHERE n < ?3').bind(today, net, MAX_PER_NETWORK).run();
  if (!r.meta.changes) return json({ ok: true });
  const v = Object.fromEntries(Object.entries(CAPS).map(([k, max]) => [k, whole(b[k], max)]));
  const use = [...new Set(Array.isArray(b.use) ? b.use : [])].filter(p => PAGES.includes(p));
  await env.DB.batch([
    add(env, b.day, b.app, 'reported', 1), ...(v.minutes >= 1 || v.chapters ? [add(env, b.day, b.app, 'readers', 1)] : []),
    ...Object.entries(v).filter(([, n]) => n).map(([k, n]) => add(env, b.day, b.app, k, n)),
    ...use.map(p => add(env, b.day, b.app, 'use:' + p, 1))
  ]);
  return json({ ok: true });
}

const ROLES = `(TRIM(COALESCE(u.roles, '')) != '')`, TEST = `(u.login GLOB 'tester[0-9]*')`;
export async function activeStaff({ env, me, h, staff }) {
  if (!staff.lead) return err(403, 'Only a team lead can see this.');
  const { one, all } = h, now = Date.now(), day = iso(now), from = iso(now - 59 * DAY);
  const [rows, people, totals, signups] = await Promise.all([
    all(env, `SELECT period, key, app, n FROM open_counts WHERE (period = 'day' AND key >= ?1) OR (period = 'week' AND key >= ?2) OR (period = 'month' AND key >= ?3) ORDER BY key`, from, iso(now - 26 * 7 * DAY), iso(now - 365 * DAY).slice(0, 7)),
    one(env, `SELECT ${['day', 'week', 'month'].map((k, i) => `COUNT(DISTINCT CASE WHEN s.last > ?${i + 1} AND NOT ${ROLES} AND c.user_id IS NOT NULL THEN u.id END) AS creators_${k}, COUNT(DISTINCT CASE WHEN s.last > ?${i + 1} AND ${ROLES} THEN u.id END) AS team_${k}, COUNT(DISTINCT CASE WHEN s.last > ?${i + 1} AND NOT ${ROLES} AND c.user_id IS NULL THEN u.id END) AS accounts_${k}`).join(', ')}
      FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN creator_profiles c ON c.user_id = u.id WHERE NOT ${TEST} OR ?4`, now - DAY, now - 7 * DAY, now - 30 * DAY, env.ENVIRONMENT === 'dev' ? 1 : 0),
    all(env, 'SELECT day, app, metric, n FROM day_totals WHERE day >= ? ORDER BY day', from).catch(() => []),
    all(env, `SELECT strftime('%Y-%m-%d', u.joined / 1000, 'unixepoch') AS day, COUNT(*) AS n FROM users u WHERE u.joined >= ?1 AND NOT ${ROLES} AND (NOT ${TEST} OR ?2) GROUP BY day`, now - 59 * DAY, env.ENVIRONMENT === 'dev' ? 1 : 0)
  ]);
  const byDay = {}; for (const t of totals) { const d = byDay[t.day] ||= { key: t.day, use: {} }; if (t.metric.startsWith('use:')) d.use[t.metric.slice(4)] = (d.use[t.metric.slice(4)] || 0) + t.n; else d[t.metric] = (d[t.metric] || 0) + t.n; }
  for (const s of signups) (byDay[s.day] ||= { key: s.day, use: {} }).signups = s.n;
  const part = p => { const o = {}; for (const r of rows) if (r.period === p) { const x = o[r.key] ||= { key: r.key, windows: 0, android: 0, n: 0 }; x[r.app] = r.n; x.n += r.n; } return Object.values(o); };
  const days = part('day'), weeks = part('week'), months = part('month'), at = (l, k) => l.find(x => x.key === k) || { key: k, windows: 0, android: 0, n: 0 };
  const last30 = days.filter(x => x.key < day && x.key >= iso(now - 30 * DAY));
  return json({ readers: { today: at(days, day), week: at(weeks, weekOf(now)), month: at(months, day.slice(0, 7)), daily: Math.round(last30.reduce((n, x) => n + x.n, 0) / 30), days, weeks, months },
    creators: { day: people.creators_day, week: people.creators_week, month: people.creators_month }, team: { day: people.team_day, week: people.team_week, month: people.team_month }, accounts: { day: people.accounts_day, week: people.accounts_week, month: people.accounts_month }, use: Object.values(byDay).sort((a, b) => a.key < b.key ? -1 : 1), pages: PAGES }, 200, { 'Cache-Control': 'private, no-store' });
}
