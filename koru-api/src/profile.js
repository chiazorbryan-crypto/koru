// What readers see of a creator: the pen name, bio, links, picture and banner as the team last checked them. Changes wait for the next check.
const parse = t => { try { return JSON.parse(t) || {}; } catch { return {}; } };
const now = c => ({ pen_name: c.pen_name, bio: c.bio, links: Array.isArray(c.links) ? c.links : (() => { try { return JSON.parse(c.links || '[]'); } catch { return []; } })(), avatar: c.avatar || null, banner: c.banner || null });
const same = (a, b) => JSON.stringify([a.pen_name, a.bio, a.links, a.avatar, a.banner]) === JSON.stringify([b.pen_name, b.bio, b.links, b.avatar, b.banner || null]);   // older ones have no banner
// the pictures of a profile that nothing shows any more
export const unused = (before, c) => { const kept = new Set([c.avatar, c.banner, parse(c.pub).avatar, parse(c.pub).banner]), old = parse(before.pub); return [...new Set([before.avatar, before.banner, old.avatar, old.banner])].filter(x => x && !kept.has(x)); };

// no = readers see only the name; shown = all of it; waiting = asked; changed = readers still see the older one
export function profileShown(c) {
  if (c.pub && same(now(c), parse(c.pub))) return 'shown';
  return c.asked ? 'waiting' : c.pub ? 'changed' : 'no';
}
export const dropPics = (env, ids) => ids.length ? Promise.all([env.MEDIA.delete(ids.map(x => 'studio/' + x)), env.DB.prepare('DELETE FROM profile_files WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).run()]) : null;
export async function setShown({ env, run, ctx, c, on, now: at }) {
  const pub = on ? JSON.stringify(now(c)) : c.pub;
  if (on) await run(env, 'UPDATE creator_profiles SET pub = ?, pub_at = ?, asked = NULL WHERE user_id = ?', pub, at, c.user_id);
  else await run(env, 'UPDATE creator_profiles SET asked = NULL WHERE user_id = ?', c.user_id);
  const gone = unused(c, { ...c, pub }); if (gone.length) ctx.waitUntil(dropPics(env, gone));
}
