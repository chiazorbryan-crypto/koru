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

  // ---------- verified creators ✓ (koru-api/src/verify.js) ----------
  const checkList = checks => el('ul.list.vf-checks', checks.map(c => el('li', el('span.vf-mark' + (c.ok ? '.ok' : ''), K.icon(c.ok ? 'check' : 'x')), el('span.grow', { text: c.label }), c.need != null ? el('span.muted.fine', { text: `${c.have} of ${c.need}` }) : null)));
  // the creator's Profile page: the checklist, then the button
  ST.verifyPanel = async () => {
    let d; try { d = await get('/verification'); } catch { return null; }
    const r = d.request;
    const state = d.verified ? el('p', el('span.vtick', K.icon('check')), ' You\'re a verified creator. The ✓ shows on your creator page and comments.')
      : r?.status === 'waiting' ? el('p.muted', { text: `You asked on ${new Date(r.at).toLocaleDateString()}. Someone on the Koru team looks at your work and page, then decides.` })
      : r?.status === 'refused' ? el('p', el('b', { text: 'Not yet. ' }), el('span', { text: (r.note || '') + (r.again > Date.now() ? ` You can ask again on ${new Date(r.again).toLocaleDateString()}.` : '') }))
      : r?.status === 'removed' ? el('p', el('b', { text: 'Your ✓ was taken away. ' }), el('span', { text: (r.note || '') + ' Write to koru.support@gmail.com to appeal.' })) : null;
    return el('div.panel.glass.s8.vf', el('div.head', el('h2', { text: 'Verified creator ✓' })),
      el('p.muted', { text: 'Free. It tells readers you\'re real and the work is yours. It isn\'t a promise of readers or money. Later it lets you sell in Market.' }),
      state, d.verified ? null : checkList(d.checks),
      d.canAsk ? el('div.row', act('Request verification', async () => { await post('/verification/request'); toast('Sent. The Koru team looks at it soon.', 'ok'); ST.render(); }, '.primary'))
        : d.verified || r?.status === 'waiting' ? null : el('p.muted.fine', { text: 'The button shows once every line has a tick. Numbers update by themselves.' }));
  };
  // the team's Creators page: waiting requests
  ST.teamVerify = async () => {
    const s = ST.me?.staff || {}; if (!s.reviewer && !s.lead) return null;
    let d; try { d = await get('/staff/verification'); } catch (e) { return el('div.panel.glass', el('h2', { text: 'Verification requests' }), el('p.err', { text: e.message })); }
    if (!d.requests.length) return null;
    const item = r => {
      const note = ST.ui.val('', { maxLength: 500, placeholder: 'Why not yet (they see this)', 'aria-label': 'Reason for ' + r.name });
      return el('li.vf-req', el('div.grow', el('div', el('b', { text: r.name }), el('span.muted.fine', { text: ` · @${r.login} · asked ${K.ago(r.asked)}${r.own ? ' · your own request (logged)' : ''}` })),
        checkList(r.checks), el('p.muted.fine', { text: 'Check the work is really theirs (Rights records), the page is honest, and the work follows the rules.' }), note),
        el('div.row', ST.ui.link('#/staff/creators/' + r.user, 'Open creator'), act('Verify ✓', async () => { await post('/staff/verification/' + r.id, { decision: 'approve' }); toast('Verified', 'ok'); ST.render(); }, '.primary'),
          act('Not yet', async () => { await post('/staff/verification/' + r.id, { decision: 'refuse', note: note.value.trim() }); toast('Told them not yet', 'ok'); ST.render(); })));
    };
    return el('div.panel.glass', el('div.head', el('h2', { text: 'Verification requests' }), el('span.muted.fine', { text: d.requests.length + ' waiting' })), el('ul.list', d.requests.map(item)));
  };
})();
