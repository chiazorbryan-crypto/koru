// Koru Studio: the team's overview, creators and members. Shown only to people the server says are on the team.
'use strict';
(function () {
  const { el, get, post, act, field, form, tag, when, toast } = ST, { head, link, val, select, sure } = ST.ui, { icon } = K, D = ST.dash;
  const ROLE = { finance: ['Finance', 'Card payments, refunds and Koin corrections'], reviewer: ['Reviewer', 'Reviews, approves and rejects submissions'], rights: ['Rights', 'Checks who holds which rights'], legal: ['Contracts', 'Writes contract drafts'], publisher: ['Publisher', 'Publishes, pauses and removes works'], recruiter: ['Recruiter', 'Sees and decides applications to the team'], member: ['Team member', 'The Team Workspace, nothing else'], lead: ['Team lead', 'Adds and removes team members'], admin: ['Admin', 'Everything'] };
  ST.ROLE = ROLE;
  const age = t => { const d = Math.floor((Date.now() - t) / 864e5); return d < 1 ? 'today' : d === 1 ? '1 day' : d + ' days'; };
  const tab = (k, parts) => { location.hash = ['#/staff', k, ...(parts || [])].join('/'); };
  const tile = (label, n, sub, to, warn) => el(to ? 'a.panel.glass.s3.stat.go' : 'div.panel.glass.s3.stat', to ? { href: to } : {}, el('div.muted', { text: label }), el('div.num', { text: typeof n === 'number' ? D.num(n) : n }), el('div.fine' + (warn ? '.warn' : '.muted'), { text: sub }));

  // ---------- home: what's waiting and how the catalogue is doing ----------
  ST.teamHome = async () => {
    const o = await get('/staff/overview'), s = ST.me.staff, sub = k => o.submissions.find(x => x.status === k) || { n: 0 }, pub = k => o.publications.find(x => x.status === k)?.n || 0;
    const wait = sub('submitted');
    return el('div', await ST.teamStart(), el('div.panels',
      tile('Waiting for review', wait.n, wait.n ? 'oldest: ' + age(wait.oldest) : 'nothing waiting', s.reviewer ? '#/staff/review/submitted' : '', wait.n && Date.now() - wait.oldest > 7 * 864e5),
      tile('In review', sub('in_review').n, sub('changes').n + ' with changes requested', s.reviewer ? '#/staff/review/in_review' : ''),
      tile('Rights to check', o.rights.claimed, o.rights.disputed ? o.rights.disputed + ' disputed' : 'none disputed', s.rights ? '#/staff/rights' : '', o.rights.disputed),
      tile('Published works', pub('published'), `${pub('scheduled')} scheduled · ${pub('paused')} paused`, s.publisher ? '#/staff/publish' : ''),
      o.reports ? tile('Reports', o.reports.n, o.reports.n ? 'oldest: ' + age(o.reports.oldest) : 'none open', s.reviewer || s.publisher || s.lead ? '#/staff/reports' : '', o.reports.n) : null,
      o.store ? tile('Storage used', Math.round(o.store.used / 1e6) + ' MB', `of ${Math.round(o.store.max / 1e6)} MB for everyone together`, '', o.store.used > o.store.max * .8) : null,
      tile('Creators', o.creators.n, o.creators.fresh + ' new in 28 days', '#/staff/creators'), tile('Works in Studio', o.works, 'drafts and published'), tile('Contract drafts', o.drafts, 'none can be signed yet', s.legal ? '#/staff/contracts' : ''),
      el('div.panel.glass.s3.stat', el('div.muted', { text: 'Your roles' }), el('div.row.roles', Object.keys(ROLE).filter(k => s[k]).map(k => el('span.tag.acc', { title: ROLE[k][1], text: ROLE[k][0] })))),
      el('div.panel.glass', el('h2', { text: 'Latest decisions' }), o.recent.length ? el('ul.list', o.recent.map(x => el('li', el('a.grow', { href: '#/staff/works/' + x.series, text: x.title }), el('span.muted.fine', { text: `${x.by || 'Someone'} · ${K.ago(x.at)}` }), tag(ST.STATUS[x.status], x.status)))) : el('p.muted', { text: 'None yet.' }))),
      el('h2.gap', { text: 'The whole catalogue' }), await ST.dashView({ path: '/staff/dashboard', key: 'team', empty: 'Nothing is published yet, so there\'s nothing to count.', workLink: id => '#/staff/works/' + id }));
  };

  // ---------- reports from readers ----------
  ST.teamReports = async status => {
    const d = await get('/staff/reports?status=' + encodeURIComponent(status || 'open')), s = ST.me.staff, open = !status || status === 'open';
    const pickS = select([['open', 'Open'], ['done', 'Done'], ['dismissed', 'Dismissed']], status || 'open', { 'aria-label': 'Show', onchange: () => { location.hash = '#/staff/reports/' + pickS.value; } });
    const close = (r, to, note) => async () => { await post('/staff/reports/' + r.id, { status: to, note: note.value.trim() }); toast('Closed', 'ok'); ST.render(); };
    const item = r => {
      const note = val('', { maxLength: 500, placeholder: 'What you found or did', 'aria-label': 'Note for ' + r.title }), need = () => { if (note.value.trim().length < 3) throw new Error('Write down why first.'); return note.value.trim(); };
      return el('div.panel.glass.rep', el('div.head', el('div', el('h2', { text: r.title }), el('p.muted.fine', { text: `${d.kinds[r.kind] || r.kind} · ${r.what === 'work' ? 'published work' : 'creator page'} · ${K.ago(r.at)}${r.same > 1 ? ` · ${r.same} reports about this` : ''}` })), r.what === 'work' ? link('#/staff/works/' + r.target, 'Open the work') : r.creator ? link('#/staff/creators/' + r.creator, 'Open the creator') : null),
        el('p.rep-t', { text: r.text }), r.contact ? el('p.fine', el('span.muted', { text: 'They can be reached at: ' }), el('span.sel', { text: r.contact })) : null, r.what === 'work' ? tag(ST.PUB[r.publication] || ['Not in the catalogue', '']) : tag(r.shown ? ['Shown to readers', 'ok'] : ['Not shown', '']),
        r.status === 'open' ? [note, el('div.row', r.what === 'work' && r.publication === 'published' && s.publisher ? act('Pause the work', async () => { await post(`/staff/publications/${r.target}/status`, { status: 'paused', reason: need() }); toast('Paused', 'ok'); ST.render(); }) : null,
          r.what === 'work' && r.publication === 'published' && s.publisher ? act('Take it down', async () => { await post(`/staff/publications/${r.target}/status`, { status: 'removed', reason: need() }); toast('Taken down', 'ok'); ST.render(); }, '.bad') : null,
          r.what === 'creator' && r.shown && (s.reviewer || s.lead) ? act('Hide the page', async () => { await post(`/staff/creators/${r.creator}/profile`, { hide: true, note: need() }); toast('Hidden', 'ok'); ST.render(); }, '.bad') : null,
          act('Done', close(r, 'done', note), '.primary'), act('Nothing wrong', close(r, 'dismissed', note)))] : el('p.muted.fine', { text: `${r.status === 'done' ? 'Done' : 'Nothing wrong'} · ${r.closed_by || 'Someone'} · ${K.ago(r.closed_at)}${r.note ? ' · ' + r.note : ''}` }));
    };
    const comments = open && ST.teamComments ? await ST.teamComments() : null;
    return el('div.panels', el('div.panel.glass.s4', field('Show', pickS)), comments, d.reports.length ? d.reports.map(item) : el('div.panel.glass.empty', el('p.muted', { text: open ? 'No open reports.' : 'Nothing here.' })),
      d.chat.length ? el('div.panel.glass', el('h2', { text: 'From chat' }), el('ul.list', d.chat.map(c => el('li', el('div.grow', el('b', { text: c.about || 'Someone' }), el('p.rep-t', { text: c.reason }), c.message ? el('p.muted.fine', { text: 'Message: ' + c.message }) : null, el('span.muted.fine', { text: `from ${c.by || 'someone'} · ${K.ago(c.created)}` })), el('div.row', act('Done', async () => { await post('/staff/reports/chat/' + c.id, { status: 'done' }); ST.render(); }), act('Nothing wrong', async () => { await post('/staff/reports/chat/' + c.id, { status: 'dismissed' }); ST.render(); })))))) : null);
  };

  // ---------- creators ----------
  let q = '', sort = 'active';
  ST.teamCreators = async id => id ? creator(id) : el('div', ST.teamVerify ? await ST.teamVerify() : null, await creatorsList());
  async function creatorsList() {
    const box = el('div.panel.glass'), more = el('div.row');
    const inp = val(q, { placeholder: 'Find a creator', 'aria-label': 'Find a creator', oninput: K.debounce(() => { q = inp.value.trim(); load(1); }, 250) });
    const pick = select([['active', 'Latest activity'], ['views', 'Most views in 28 days'], ['new', 'Newest']], sort, { 'aria-label': 'Order', onchange: () => { sort = pick.value; load(1); } });
    let run = 0, list = [];
    async function load(page) {
      const mine = ++run; let d; try { d = await get(`/staff/creators?page=${page}&sort=${sort}&q=${encodeURIComponent(q)}`); } catch (e) { toast(e.message, 'error'); return; }
      if (mine !== run) return;
      list = page === 1 ? d.creators : [...list, ...d.creators]; hasMore = d.hasMore; at = page; draw();
    }
    let hasMore = false, at = 1; const lead = ST.me.staff.lead;
    function draw() {
      box.replaceChildren(list.length ? ST.dashTable(['Creator', 'Works', 'Published', 'In review', 'Views, 28 days', 'Subscribers', 'Last active', ...(lead ? [''] : [])], list.map(c => [el('a', { href: '#/staff/creators/' + c.id }, el('b', { text: c.pen_name }), el('span.muted.fine', { text: ' @' + c.login }), c.test ? ST.tag(['Test', '']) : null, c.status !== 'active' ? ST.tag(['Suspended', 'bad']) : null, c.asked ? ST.tag(['Page to check', 'warn']) : null), c.works, c.live, c.open || '', D.num(c.views), D.num(c.subs || 0), K.ago(c.active), ...(lead ? [c.test ? ST.ui.sure('Delete', async () => { await ST.post(`/staff/creators/${c.id}/delete`); toast('Deleted for good'); list = list.filter(x => x !== c); draw(); }, '.small.bad') : ''] : [])])) : el('p.muted', { text: q ? 'Nobody matches that.' : 'No creators yet.' }));
      more.replaceChildren(...(hasMore ? [act('Show more', () => load(at + 1))] : []));
    }
    await load(1);
    // every test creator at once. Asks first with what it does; what readers can see is kept
    const clear = lead ? el('button.btn.bad', { type: 'button', onclick: () => {
      const line = el('p.save', { role: 'status' }), close = () => card.remove(), go = el('button.btn.bad', { type: 'button', onclick: async () => {
        go.disabled = no.disabled = true; let n = 0, w = 0;
        try { for (;;) { const r = await post('/staff/test/clear'); n += r.removed; w += r.works; line.textContent = `${n} deleted, ${r.left} left`; if (!r.removed || !r.left) break; } toast(n ? `${n} test accounts and ${w} test works deleted` : 'There were none', 'ok'); ST.render(); }
        catch (e) { line.className = 'err'; line.textContent = `${n} deleted, then: ${e.message}`; go.disabled = no.disabled = false; }
      } }, 'Delete them'), no = el('button.btn', { type: 'button', onclick: close }, 'Keep them');
      const card = el('div.panel.glass', el('h2', { text: 'Delete all test creators?' }), el('p', { text: 'Test creators, test team members and their works, pages and chats are deleted for good. It can\'t be undone. Real people are never touched, and a test creator with a work readers can see is kept.' }), line, el('div.row', go, no)); box.before(card); go.focus();
    } }, icon('trash'), 'Delete all test creators') : null;
    return [el('div.dash-bar', inp, pick, clear), box, more];
  }
  // how far one work is: the same steps the creator sees before submitting
  function progress(w) {
    const steps = [['Cover', !!w.cover], ['Synopsis', !!w.synopsis], ['Audience', !!w.rating], ['Pages', w.pages > 0], ['Rights', w.documented >= ST.me.required.length], ['Approved', w.submission === 'accepted' || !!w.publication], ['Published', ['published', 'scheduled'].includes(w.publication)]], n = steps.filter(s => s[1]).length;
    return el('div.prog', { title: steps.map(s => (s[1] ? '✓ ' : '○ ') + s[0]).join('\n') }, el('div.prog-bar', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': steps.length, 'aria-valuenow': n, 'aria-label': `${n} of ${steps.length} steps` }, steps.map(s => el('i' + (s[1] ? '.on' : '')))), el('span.fine.muted', { text: n === steps.length ? 'Done' : 'Next: ' + steps.find(s => !s[1])[0].toLowerCase() }));
  }
  async function creator(id) {
    const d = await get('/staff/creators/' + encodeURIComponent(id)), c = d.creator;
    return el('div', el('div.row.gap-b', link('#/staff/creators', 'All creators')),
      el('div.panels',
        el('div.panel.glass.s5', el('div.acc-me', ST.face({ name: c.pen_name, avatar: c.avatar }), el('div.grow', el('h2', { text: c.pen_name }), el('div.muted.fine', { text: `@${c.login} · creator since ${when(c.created)}` })), c.status !== 'active' ? ST.tag(['Suspended', 'bad']) : null), c.bio ? el('p', { text: c.bio }) : null,
          c.formats.length ? el('div.row.roles', c.formats.map(f => el('span.tag', { text: ST.formatName(f) }))) : null, c.links.length ? el('ul.plain', c.links.map(x => el('li', { text: x }))) : null),
        c.shown === 'waiting' ? el('div.panel.glass.s7', el('h2', { text: 'Show this page to readers?' }), el('p.muted', { text: 'They asked for it. Check the pen name, picture, banner, bio and links: readers will see exactly this.' }), c.banner ? ST.banner(c.banner, 'Their banner') : null, c.picture ? el('span.avatar.big', ST.img(c.picture, 'Their picture', 'avatars')) : null, el('div.row', c.id !== ST.me.user.id || ST.me.staff.lead ? [act('Show it', async () => { await post(`/staff/creators/${c.id}/profile`, { ok: true, updated: c.updated }); toast('Readers can see it', 'ok'); ST.render(); }, '.primary'), act('Not like this', async () => { await post(`/staff/creators/${c.id}/profile`, { ok: false }); toast('They\'re told'); ST.render(); })] : el('span.muted', { text: 'Someone else on the team has to check yours.' }))) : null,
        el('div.panel.glass.s7', el('h2', { text: 'Progress' }), d.works.length ? el('ul.list', d.works.map(w => w.private ? el('li', el('div.grow', el('b', { text: 'Private draft' }), el('span.muted.fine', { text: `${w.chapters} ${w.chapters === 1 ? 'chapter' : 'chapters'} · ${w.pages} ${w.pages === 1 ? 'page' : 'pages'} · only its creator can open it` })), progress(w), ST.tag(['Draft', ''])) : el('li', el('div.grow', el('a', { href: '#/staff/works/' + w.id }, el('b', { text: w.title })), el('span.muted.fine', { text: `${ST.formatName(w.format)} · ${w.chapters} ${w.chapters === 1 ? 'chapter' : 'chapters'} · ${w.pages} ${w.pages === 1 ? 'page' : 'pages'}` })), progress(w), w.publication ? ST.tag(ST.PUB[w.publication]) : w.submission ? ST.tag(ST.STATUS[w.submission]) : ST.tag(['Draft', ''])))) : el('p.muted', { text: 'No works yet.' })),
        el('div.panel.glass', el('h2', { text: 'Submissions' }), d.submissions.length ? el('ul.list', d.submissions.map(b => el('li', el('a.grow', { href: '#/staff/works/' + b.series_id, text: b.title }), el('span.muted.fine', { text: `${b.track} · sent ${when(b.created)}` }), ['submitted', 'in_review', 'changes'].includes(b.status) && ST.me.staff.reviewer && c.id !== ST.me.user.id ? link('#/staff/review/' + b.status, 'Review', '.btn.small') : null, tag(ST.STATUS[b.status])))) : el('p.muted', { text: 'Nothing submitted.' }))),
      el('h2.gap', { text: 'Their dashboard' }), await ST.dashView({ path: `/staff/creators/${c.id}/dashboard`, key: 'c' + c.id, empty: 'None of their works are published yet.', workLink: x => '#/staff/works/' + x }));
  }

  // ---------- members ----------
  ST.teamMembers = async () => {
    const d = await get('/staff/team'), can = d.canChange;
    const boxes = on => d.roles.map(r => { const i = el('input', { type: 'checkbox', value: r, checked: on.includes(r) }); return el('label.c', i, el('span', el('b', { text: ROLE[r][0] }), el('span.muted.fine', { text: ' ' + ROLE[r][1] }))); });
    const read = list => list.map(l => l.querySelector('input')).filter(i => i.checked).map(i => i.value);
    const note = val('', { maxLength: 80, placeholder: 'For example: Ada' }), fresh = boxes(['reviewer']), out = el('div');
    const showNew = id => { out.replaceChildren(el('div.idnew', el('div.cap', { text: 'New Team ID. It\'s shown only once.' }), el('div.code', { text: id }), el('div.row.mid', el('button.btn.primary', { type: 'button', onclick: () => navigator.clipboard?.writeText(id).then(() => toast('Copied', 'ok'), () => {}) }, icon('copy'), 'Copy'), el('button.btn', { type: 'button', onclick: () => ST.render() }, 'Done')))); out.scrollIntoView({ block: 'center' }); };
    const ids = can ? (await get('/staff/team/ids')).ids : [], ST_ID = { waiting: ['Waiting', 'warn'], active: ['In use', 'ok'], expired: ['Expired', ''], revoked: ['Taken back', 'bad'] };
    return el('div.panels',
      ...d.members.map(u => {
        const fixed = !can || u.me || u.roles.some(r => ['lead', 'admin'].includes(r)), list = boxes(u.roles);
        return el('div.panel.glass.s6', el('div.acc-me', ST.face(u), el('div.grow', el('b', { text: u.name + (u.me ? ' (you)' : '') }), el('div.muted.fine', { text: '@' + u.login }))),
          fixed ? el('div.row.roles', u.roles.map(r => el('span.tag.acc', { title: ROLE[r]?.[1] || '', text: ROLE[r]?.[0] || r })))
            : el('div', list, el('div.row', act('Save roles', async () => { await post('/staff/team', { login: u.login, roles: read(list) }); toast('Saved'); ST.render(); }, '.primary'), sure('Remove from the team', async () => { await post('/staff/team', { login: u.login, roles: [] }); toast('Removed from the team'); ST.render(); }))),
          can && u.test && !u.me ? el('div.row', sure('Delete test account', async () => { await post(`/staff/creators/${u.id}/delete`); toast('Deleted for good'); ST.render(); })) : null);
      }),
      can ? el('div.panel.glass', el('h2', { text: 'Add someone' }), el('p.muted.fine', { text: 'Make a Team ID and send it to them privately. They paste it on the sign-in page of Koru Studio or Koru Reader: no GitHub needed, and their history is saved to their own account. It must first be used within 7 days. Only a lead can review, check or publish their own work, and it\'s recorded.' }),
        form([field('Who it\'s for', note, 'Only you and other leads see this.'), ...fresh], async () => {
          const r = await post('/staff/team/ids', { roles: read(fresh), note: note.value }); ST.dirty = false;
          showNew(r.id);
          return 'Made. Copy it now.';
        }, 'Make a Team ID'), out) : null,
      can ? el('div.panel.glass', el('h2', { text: 'Team IDs' }), ids.length ? el('ul.list', ids.map(x => el('li', el('div.grow', el('b.mono', { text: 'TEAM-••••-••••-••••-' + x.tail }), el('small.muted', { text: [x.note, x.roles.map(r => ROLE[r]?.[0] || r).join(', '), x.who ? `${x.who.name} (@${x.who.login}${x.who.koruId ? ', ' + x.who.koruId : ''})` : x.state === 'waiting' ? 'use before ' + when(x.expires) : ''].filter(Boolean).join(' · ') })), tag(ST_ID[x.state]),
        x.who && !x.who.github && !x.who.lead && ['active', 'revoked'].includes(x.state) ? sure(x.state === 'revoked' ? 'Give back' : 'New ID', async () => { const r = await post(`/staff/team/ids/${x.key}/replace`); showNew(r.id); }, '.small') : null,
        ['waiting', 'active'].includes(x.state) && !x.who?.lead ? sure('Take back', async () => { await post(`/staff/team/ids/${x.key}/revoke`); toast('Taken back'); ST.render(); }, '.small') : null))) : el('p.muted', { text: 'None made yet.' })) : null);
  };
})();
