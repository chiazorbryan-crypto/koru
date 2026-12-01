// Studio's two workspaces: Team (for people on the Koru team) and Creator (for everyone who makes comics).
// - Being on the team comes from users.roles, read again on every request (studio.js). Never from here.
// - An ordinary creator always has the Creator Workspace, and nothing else.
// - Someone on the team starts in the Team Workspace and switches the Creator Workspace on for themselves (Settings → Workspace preferences).
// - It's only about what Studio shows. Switching it on gives no permission, and switching it off takes nothing away: the works stay theirs.
import { json, err } from './util.js';

const row = (env, id) => env.DB.prepare('SELECT creator, last FROM workspace_prefs WHERE user_id = ?').bind(id).first();
export async function workspaces(env, me, onTeam) {
  if (!onTeam) return { team: false, creator: true, start: 'creator' };
  const r = await row(env, me.id), creator = r?.creator === 1;
  return { team: true, creator, start: creator && r.last === 'creator' ? 'creator' : 'team' };
}

// POST /v1/studio/workspace   {creator: true | false}   or   {last: 'team' | 'creator'}
export async function setWorkspace({ env, req, me, ctx, h, onTeam }) {
  if (!onTeam) return err(403, 'This is for people on the Koru team.');
  const b = await h.body(req), now = Date.now(), had = await row(env, me.id);
  if (typeof b.creator === 'boolean') {
    await h.run(env, 'INSERT INTO workspace_prefs (user_id, creator, last, updated) VALUES (?1, ?2, NULL, ?3) ON CONFLICT (user_id) DO UPDATE SET creator = ?2, last = CASE WHEN ?2 = 1 THEN last END, updated = ?3', me.id, b.creator ? 1 : 0, now);
    if ((had?.creator === 1) !== b.creator) ctx.waitUntil(h.audit(env, me.id, 'studio.workspace.' + (b.creator ? 'on' : 'off'), me.id));
  } else if (b.last === 'team' || b.last === 'creator') {
    if (b.last === 'creator' && had?.creator !== 1) return err(409, 'Switch the Creator Workspace on first.');
    await h.run(env, 'INSERT INTO workspace_prefs (user_id, last, updated) VALUES (?1, ?2, ?3) ON CONFLICT (user_id) DO UPDATE SET last = ?2, updated = ?3', me.id, b.last, now);
  } else return err(400, 'Bad request');
  return json({ workspaces: await workspaces(env, me, true) });
}
// off the team: if they come back, they start in the Team Workspace again
export const leftTeam = (env, id) => env.DB.prepare('UPDATE workspace_prefs SET last = NULL WHERE user_id = ?').bind(id);

// ---- private drafts ----
// A work is its creator's alone until it's submitted. The team sees it while there's a submission that wasn't withdrawn, or a publication.
// (s is the series table's name in the query it's used in.)
export const SHARED = '(EXISTS (SELECT 1 FROM submissions x WHERE x.series_id = s.id AND x.status != \'withdrawn\') OR EXISTS (SELECT 1 FROM publications x WHERE x.series_id = s.id))';
// what someone on the team may see of a work that isn't theirs: 'all', only its 'record' (title, details and rights), or null.
// The record of an unsubmitted work is for the people who were handed it: a rights checker when its creator put rights on record, and
// the contracts role when there's a contract draft about it. Never its pages, cover, chapters or submissions.
export async function teamView(env, staff, id) {
  if (!(staff.reviewer || staff.rights || staff.legal || staff.publisher || staff.lead)) return null;
  const r = await env.DB.prepare(`SELECT ${SHARED} AS shared, EXISTS (SELECT 1 FROM rights_records x WHERE x.series_id = s.id AND x.status != 'revoked') AS rights, EXISTS (SELECT 1 FROM contracts x WHERE x.series_id = s.id AND x.status != 'archived') AS contract FROM series s WHERE s.id = ?`).bind(id).first();
  if (!r) return null;
  return r.shared ? 'all' : (staff.rights && r.rights) || (staff.legal && r.contract) ? 'record' : null;
}
