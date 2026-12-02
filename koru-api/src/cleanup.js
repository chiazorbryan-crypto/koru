// Deleting for good, by a lead only: test works and test creators (made by /test/login, on the test server only), and the lead's own works.
// A real creator's work can be paused or removed from the catalogue, but never deleted here: their drafts and files are theirs.
// Something readers can see right now can't be deleted: take it out of the catalogue first.
import { json, err } from './util.js';
import { dropForge } from './forge.js';

// exactly the accounts /test/login makes: numbers 9,000,000,000 to 9,000,999,999 and a name starting with "tester" (index.js)
export const TEST_USER = 'id BETWEEN 9000000000 AND 9000999999 AND login GLOB \'tester[0-9]*\'';
export const isTest = u => !!u && u.id >= 9e9 && u.id <= 9e9 + 999999 && /^tester\d{1,6}$/.test(u.login || '');

// the rows of these works (ids as a JSON list), in an order that never leaves one pointing at nothing
const WORKS = 'IN (SELECT value FROM json_each(?))';
const workRows = (env, list) => [
  `DELETE FROM submission_events WHERE submission_id IN (SELECT id FROM submissions WHERE series_id ${WORKS})`, `DELETE FROM submissions WHERE series_id ${WORKS}`, `DELETE FROM rights_records WHERE series_id ${WORKS}`,
  `UPDATE contracts SET series_id = NULL WHERE series_id ${WORKS}`, `DELETE FROM publication_files WHERE series_id ${WORKS}`, `DELETE FROM publications WHERE series_id ${WORKS}`, `DELETE FROM stats_daily WHERE series_id ${WORKS}`, `DELETE FROM view_seen WHERE series_id ${WORKS}`,
  `DELETE FROM fans WHERE kind = 'like' AND target ${WORKS}`, `DELETE FROM work_reports WHERE target ${WORKS}`, `DELETE FROM studio_files WHERE series_id ${WORKS}`, `DELETE FROM chapters WHERE series_id ${WORKS}`, `DELETE FROM series WHERE id ${WORKS}`
].map(q => env.DB.prepare(q).bind(list));

export async function cleanup({ env, p, M, me, ctx, h, staff }) {
  const { one, all, audit } = h; let m;
  if (M !== 'POST') return null;
  const lead = () => staff.lead ? null : err(403, 'Only a team lead can delete things for good.');
  const filesOf = async list => (await all(env, `SELECT id FROM studio_files WHERE series_id ${WORKS}`, list)).map(f => 'studio/' + f.id);
  const dropFiles = keys => { for (let i = 0; i < keys.length; i += 1000) ctx.waitUntil(env.MEDIA.delete(keys.slice(i, i + 1000))); };

  if ((m = p.match(/^\/staff\/works\/([a-z2-9]{12})\/delete$/))) {
    const no = lead(); if (no) return no;
    const s = await one(env, 'SELECT s.id, s.title, s.owner, u.login, (SELECT status FROM publications WHERE series_id = s.id) AS pub FROM series s JOIN users u ON u.id = s.owner WHERE s.id = ?', m[1]);
    if (!s) return err(404, 'Not found');
    if (s.owner !== me.id && !isTest({ id: s.owner, login: s.login })) return err(403, 'Only test works and your own can be deleted. Someone else\'s work can be removed from the catalogue.');
    if (s.pub === 'published') return err(409, 'Readers can see it. Pause or remove it first.');
    const list = JSON.stringify([s.id]), keys = await filesOf(list);
    await env.DB.batch(workRows(env, list)); dropFiles(keys);
    ctx.waitUntil(audit(env, me.id, 'studio.work.delete', s.id, { title: s.title, owner: s.owner, files: keys.length }));
    return json({ ok: true, files: keys.length });
  }

  // accounts: a list of test people. Their works, files, profile, sign-ins and their own test chats go with them.
  async function dropPeople(ids) {
    const who = JSON.stringify(ids), works = (await all(env, `SELECT id FROM series WHERE owner ${WORKS}`, who)).map(x => x.id), list = JSON.stringify(works), keys = works.length ? await filesOf(list) : [];
    for (const c of await all(env, `SELECT avatar, banner, json_extract(pub, '$.avatar') AS old, json_extract(pub, '$.banner') AS old2 FROM creator_profiles WHERE user_id ${WORKS}`, who)) for (const f of new Set([c.avatar, c.old, c.banner, c.old2])) if (f) keys.push('studio/' + f);
    keys.push(...await dropForge(env, h, who));
    const q = t => env.DB.prepare(t).bind(who);
    await env.DB.batch([
      ...(works.length ? workRows(env, list) : []),
      q(`UPDATE contracts SET party = NULL WHERE party ${WORKS}`), q(`DELETE FROM fans WHERE kind = 'sub' AND target IN (SELECT pub_id FROM creator_profiles WHERE user_id ${WORKS})`), q(`DELETE FROM work_reports WHERE target IN (SELECT pub_id FROM creator_profiles WHERE user_id ${WORKS})`), q(`DELETE FROM profile_files WHERE owner ${WORKS}`), q(`DELETE FROM creator_profiles WHERE user_id ${WORKS}`), q(`UPDATE team_ids SET revoked_at = COALESCE(revoked_at, ${Date.now()}) WHERE user_id ${WORKS}`),
      // a chat a test person owns goes only if everybody in it is a test person
      env.DB.prepare(`DELETE FROM conversations WHERE owner ${WORKS} AND NOT EXISTS (SELECT 1 FROM conversation_members x JOIN users u ON u.id = x.user_id WHERE x.conversation_id = conversations.id AND NOT (u.${TEST_USER.replace('login GLOB', 'u.login GLOB')}))`).bind(who),
      q(`DELETE FROM sessions WHERE user_id ${WORKS}`), q(`DELETE FROM conversation_members WHERE user_id ${WORKS} AND conversation_id NOT IN (SELECT id FROM conversations WHERE owner = user_id)`),
      q(`DELETE FROM users WHERE id ${WORKS} AND id NOT IN (SELECT owner FROM conversations WHERE owner IS NOT NULL)`)
    ]);
    dropFiles(keys); return { works: works.length, files: keys.length };
  }
  if ((m = p.match(/^\/staff\/creators\/(\d{1,12})\/delete$/))) {
    const no = lead(); if (no) return no;
    const u = await one(env, 'SELECT id, login FROM users WHERE id = ?', Number(m[1]));
    if (!u) return err(404, 'Not found');
    if (!isTest(u)) return err(403, 'Only test creators can be deleted here.');
    if (u.id === me.id) return err(403, 'You can\'t delete yourself.');
    if (await one(env, 'SELECT 1 AS x FROM series s JOIN publications p ON p.series_id = s.id WHERE s.owner = ? AND p.status = \'published\'', u.id)) return err(409, 'Readers can see one of their works. Pause or remove it first.');
    const r = await dropPeople([u.id]);
    ctx.waitUntil(audit(env, me.id, 'studio.creator.delete', u.id, { login: u.login, ...r }));
    return json({ ok: true, ...r });
  }
  // every test creator whose works aren't public, a few at a time; asked again until none are left
  if (p === '/staff/test/clear') {
    const no = lead(); if (no) return no;
    const rest = `FROM users u WHERE u.${TEST_USER.replace('login GLOB', 'u.login GLOB')} AND u.id != ? AND (EXISTS (SELECT 1 FROM creator_profiles c WHERE c.user_id = u.id) OR EXISTS (SELECT 1 FROM series s WHERE s.owner = u.id) OR TRIM(COALESCE(u.roles, '')) != '') AND NOT EXISTS (SELECT 1 FROM series s JOIN publications p ON p.series_id = s.id WHERE s.owner = u.id AND p.status = 'published')`;
    const ids = (await all(env, `SELECT u.id ${rest} ORDER BY u.id LIMIT 10`, me.id)).map(x => x.id);
    if (!ids.length) return json({ removed: 0, works: 0, left: 0 });
    const r = await dropPeople(ids), left = (await one(env, `SELECT COUNT(*) AS n ${rest}`, me.id)).n;
    ctx.waitUntil(audit(env, me.id, 'studio.test.clear', null, { people: ids, ...r }));
    return json({ removed: ids.length, works: r.works, left });
  }
  return null;
}
