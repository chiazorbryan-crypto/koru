// What readers see of a creator: the pen name, bio, links and picture as the team last checked them. Changes wait for the next check.
const parse = t => { try { return JSON.parse(t) || {}; } catch { return {}; } };
const now = c => ({ pen_name: c.pen_name, bio: c.bio, links: Array.isArray(c.links) ? c.links : (() => { try { return JSON.parse(c.links || '[]'); } catch { return []; } })(), avatar: c.avatar || null });
const same = (a, b) => JSON.stringify([a.pen_name, a.bio, a.links, a.avatar]) === JSON.stringify([b.pen_name, b.bio, b.links, b.avatar]);

// no = readers see only the name; shown = all of it; waiting = asked; changed = readers still see the older one
export function profileShown(c) {
  if (c.pub && same(now(c), parse(c.pub))) return 'shown';
  return c.asked ? 'waiting' : c.pub ? 'changed' : 'no';
}
export async function setShown({ env, run, ctx, c, on, now: at }) {
  const old = parse(c.pub).avatar;
  if (on) await run(env, 'UPDATE creator_profiles SET pub = ?, pub_at = ?, asked = NULL WHERE user_id = ?', JSON.stringify(now(c)), at, c.user_id);
  else await run(env, 'UPDATE creator_profiles SET asked = NULL WHERE user_id = ?', c.user_id);
  if (on && old && old !== c.avatar) ctx.waitUntil(env.MEDIA.delete('studio/' + old));
}
