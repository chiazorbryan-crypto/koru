// Koru Studio: reported chapter comments (koru-api/src/comments.js), shown on the team's Reports page for reviewers and leads.
// Three reports hide a comment until someone here looks. Keep shows it again for good; Remove deletes it for everyone.
'use strict';
(function () {
  const { el, get, post, act, toast } = ST;
  ST.teamComments = async () => {
    const s = ST.me?.staff || {}; if (!s.reviewer && !s.lead) return null;
    let d; try { d = await get('/staff/comments'); } catch (e) { return el('div.panel.glass', el('h2', { text: 'Reported comments' }), el('p.err', { text: e.message })); }
    const decide = (c, action) => async () => { await post('/staff/comments/' + c.id, { action }); toast(action === 'remove' ? 'Comment removed' : 'Kept', 'ok'); ST.render(); };
    return el('div.panel.glass.cmq', el('div.head', el('h2', { text: 'Reported comments' }), el('span.muted.fine', { text: d.comments.length ? `${d.comments.length} to look at` : '' })),
      d.comments.length ? el('ul.list', d.comments.map(c => el('li.cmq-item',
        el('div.grow', el('div', el('b', { text: c.user.name }), el('span.muted.fine', { text: ` · @${c.user.login} · ${c.workTitle || c.work} · ${K.ago(c.at)}` })),
          el('p.rep-t', { text: c.body }),
          el('p.muted.fine', { text: `${c.reports} ${c.reports === 1 ? 'report' : 'reports'}${c.hidden ? ' · hidden until you decide' : ''}${c.reasons.length ? ': ' + c.reasons.map(r => '"' + r + '"').join(', ') : ''}` })),
        el('div.row', act('Keep', decide(c, 'keep')), act('Remove', decide(c, 'remove'), '.bad'))))) : el('p.muted', { text: 'No reported comments.' }));
  };
})();
