// Koru Studio: the team's pages. Only shown to people the server says are staff, and the server checks every request.
'use strict';
(function () {
  const { el, get, post, act, field, form, tag, when, toast } = ST, { head, link, val, area, select, sure } = ST.ui;
  const cap = s => s[0].toUpperCase() + s.slice(1);

  // the Team Workspace's sections for the roles this person has. The server checks every one of them again
  ST.teamTabs = () => {
    const s = ST.me?.staff || {}, team = s.reviewer || s.rights || s.legal || s.publisher || s.lead, any = team || s.recruiter || s.finance || s.member;
    return [any && ['home', team ? 'Overview' : 'Start', 'library'], s.reviewer && ['review', 'Submissions', 'send'], team && ['creators', 'Creators', 'smile'], s.publisher && ['publish', 'Publishing', 'book'], (s.reviewer || s.publisher || s.lead) && ['reports', 'Reports', 'chat'], (s.reviewer || s.lead) && ['market', 'Market items', 'folder', 'Market'], (s.finance || s.lead) && ['payments', 'Payments', 'coin'], s.rights && ['rights', 'Rights', 'lock'], s.legal && ['contracts', 'Contract drafts', 'folder', 'Contracts'], team && ['members', 'Team members', 'users', 'Members'], s.lead && ['people', 'People', 'chart'], ST.canRecruit() && ['recruit', 'Recruitment', 'plus', 'Recruit'], any && ['notices', 'Notifications', 'sparkle']].filter(Boolean);
  };
  const start = async () => (await ST.teamStart()) || el('div.panel.glass.empty', el('p.muted', { text: 'You\'re on the Koru team. What you may do shows up here.' }));
  ST.pages.staff = async (tab = 'home', status) => {
    const t = ST.teamTabs().find(x => x[0] === tab);
    if (!t) return [head('Not allowed', ST.teamTabs().length ? 'Your roles on the Koru team don\'t include this.' : 'This part is for Koru\'s team.')];
    const body = await { home: t[1] === 'Start' ? start : ST.teamHome, recruit: ST.teamRecruit, people: ST.teamPeople, creators: ST.teamCreators, members: ST.teamMembers, review: x => review(x || 'submitted'), publish, rights, contracts, reports: ST.teamReports, market: x => ST.teamMarket(x), payments: () => ST.teamPayments(), notices }[tab](status);
    return [head(tab === 'home' ? 'Koru team' : t[1], 'Every decision here is kept in the audit log.'), body];
  };
  // ---- someone on the team who hasn't switched their Creator Workspace on ----
  ST.pages.creatorOff = () => [head('Creator Workspace is off'), el('div.panel.glass.empty', el('p.muted', { text: 'You\'re on the Koru team, so Studio opens in the Team Workspace. Your own works are kept and stay yours. Switch your Creator Workspace on to make comics.' }), el('div.row.mid', link('#/settings', 'Open Settings', '.btn.primary'), link('#/staff/home', 'Team Workspace')))];
  ST.workspacePanel = redraw => {
    const w = ST.me?.workspaces; if (!w?.team) return null;
    return K.setUI.panel('users', 'Workspace preferences', 'You\'re on the Koru team, so Studio opens in the Team Workspace.',
      K.setUI.toggle('Enable Creator Workspace', w.creator, async v => {
        try { ST.me.workspaces = (await post('/workspace', { creator: v })).workspaces; toast(v ? 'Creator Workspace is on. Switch at the top of the sidebar.' : 'Creator Workspace is off. Your works are kept.', 'ok'); } catch (e) { toast(e.message, 'error'); }
        ST.render();
      }, 'For your own comics. It doesn\'t change what you may do on the team. Switching it off hides it and deletes nothing.'));
  };
  // what's new for the team; what's about their own comics is in their Creator Workspace
  async function notices() {
    const { items = [] } = await ST.api('/notifications'), list = items.map(x => ({ at: x.at, ...ST.notice(x) })).filter(x => x.ws === 'team');
    return el('div.panel.glass', list.length ? el('ul.list', list.map(x => el('li', el('span.grow', { text: x.text }), el('span.muted.fine', { text: when(x.at) })))) : el('p.muted', { text: 'Nothing new. When someone uses a Team ID you made, or yours changes, it\'s here.' }));
  }
  ST.notice = x => {
    if (x.kind !== 'studio') return {}; let d = x.data || {}; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = {}; } }
    if (d.team) return { ws: 'team', text: `${d.team} joined the Koru team` };
    if (d.welcome) return { ws: 'team', text: `Welcome to the Koru team: ${d.welcome}` };
    if (d.membership) return { ws: 'team', text: { roles: 'Your permissions on the team changed', extended: 'Your trial is a little longer', confirmed: 'You\'re a full team member now', suspended: 'Your team access is paused', restored: 'Your team access is back', removed: 'You\'re no longer on the Koru team' }[d.membership] || 'Your membership changed' };
    if (d.teamIdChanged) return { ws: 'team', text: 'A lead gave you a new Team ID' };
    if (d.market) return { ws: 'creator', text: `Market: “${d.name || 'your item'}” ` + ({ approve: 'is in the Koin Shop', reject: 'needs changes', remove: 'was removed by the team' }[d.status] || 'changed') + (d.note ? ': ' + d.note : '') };
    return { ws: 'creator', text: d.contract ? 'A contract draft was shared with you' : d.profile ? { shown: 'Your creator page is shown to readers', hidden: 'The team hid your creator page', refused: 'Your creator page wasn\'t shown' }[d.profile] + (d.note ? ': ' + d.note : '') : d.series ? 'A work is now: ' + (ST.PUB[d.status]?.[0] || d.status) : 'A submission is now: ' + (ST.STATUS[d.status]?.[0] || d.status) };
  };
  async function review(status) {
    const { submissions } = await get('/staff/submissions?status=' + encodeURIComponent(status));
    const pick = select(Object.entries(ST.STATUS).map(([k, v]) => [k, v[0]]), status, { onchange: () => { location.hash = '#/staff/review/' + pick.value; } });
    const NEXT = { submitted: [['in_review', 'Start review'], ['declined', 'Reject']], in_review: [['accepted', 'Approve'], ['changes', 'Request changes'], ['declined', 'Reject']], changes: [['in_review', 'Take back into review'], ['declined', 'Reject']] };
    return el('div.panels', el('div.panel.glass.s4', field('Show', pick)), submissions.length ? submissions.map(b => {
      const note = area('', { placeholder: 'Reason (needed to reject or request changes)', 'aria-label': 'Reason' });
      return el('div.panel.glass', el('div.head', el('div', el('h2', { text: b.title }), el('p.muted.fine', { text: `${b.pen_name || 'Creator'} · ${ST.formatName(b.format)} · ${cap(b.track)} · ${when(b.updated)}` })), link(`#/staff/works/${b.series_id}`, 'Open the work')), b.pitch ? el('p', { text: b.pitch }) : null,
        NEXT[b.status] ? [note, el('div.row', NEXT[b.status].map(([to, t]) => act(t, async () => { await post('/staff/submissions/' + b.id, { status: to, note: note.value }); toast('Done: ' + ST.STATUS[to][0]); ST.render(); }, to === 'accepted' ? '.primary' : to === 'declined' ? '.bad' : '')))] : null);
    }) : el('div.panel.glass.empty', el('p.muted', { text: 'Nothing here.' })));
  }
  async function publish() {
    const d = await get('/staff/publications');
    return el('div.panels', el('p.note', { text: d.test ? 'Test server: publishing here only reaches a Koru Reader that has the test catalogue switched on.' : 'What you publish here shows to every Koru reader within a minute.' }),
      el('div.panel.glass', el('h2', { text: 'Approved, ready to publish' }), d.ready.length ? el('ul.list', d.ready.map(r => {
        const day = el('input.txt', { type: 'date', 'aria-label': 'Publish date for ' + r.title });
        return el('li', el('div.grow', el('b', { text: r.title }), el('span.muted.fine', { text: ST.formatName(r.format) + ' · approved ' + when(r.updated) })), el('div.row', el('span.muted.fine', { text: 'On (empty = now)' }), day, act('Publish', async () => { await post('/staff/publish/' + r.series_id, { label: 'independent', publish_at: day.value ? new Date(day.value + 'T00:00').getTime() : undefined }); toast('Published'); ST.render(); }, '.primary'), link(`#/staff/works/${r.series_id}`, 'Open the work')));
      })) : el('p.muted', { text: 'Nothing waiting.' })),
      el('div.panel.glass', el('h2', { text: 'In the catalogue' }), d.publications.length ? el('ul.list', d.publications.map(x => {
        const why = val('', { placeholder: 'Reason', 'aria-label': 'Reason for ' + x.title }), st = x.status === 'published' && x.publish_at > Date.now() ? 'scheduled' : x.status;
        const set = to => async () => { await post(`/staff/publications/${x.series_id}/status`, { status: to, reason: why.value }); toast('Now: ' + to); ST.render(); };
        return el('li', el('div.grow', el('b', { text: x.title }), x.test ? tag(['Test', '']) : null, el('span.muted.fine', { text: d.labels[x.label] + (st === 'scheduled' ? ' · on ' + when(x.publish_at) : ' · since ' + when(x.first_at)) + (x.reason ? ' · ' + x.reason : '') })), tag(ST.PUB[st]),
          x.status === 'published' ? el('div.row', why, act('Pause', set('paused')), act('Remove', set('removed'), '.bad')) : el('div.row', act('Put back', async () => { await post('/staff/publish/' + x.series_id, { label: x.label }); toast('Published'); ST.render(); }),
            ST.me.staff.lead && (x.test || x.mine) ? sure('Delete', async () => { await post(`/staff/works/${x.series_id}/delete`); toast('Deleted for good'); ST.render(); }) : null));
      })) : el('p.muted', { text: 'Nothing published.' })));
  }
  async function rights() {
    const { rights } = await get('/staff/rights');
    // one box per work: what's ticked is checked together, with one note about what was looked at
    const works = new Map(); for (const r of rights) { if (!works.has(r.series_id)) works.set(r.series_id, []); works.get(r.series_id).push(r); }
    return el('div.panels', works.size ? [...works].map(([sid, rs]) => {
      const ev = area('', { placeholder: 'What you checked (needed). For example: my own original work, made by me. Never paste ID documents.', 'aria-label': 'What you checked' }), on = new Map(rs.map(r => [r.id, r.status === 'claimed']));
      const mark = to => async () => { const ids = rs.filter(r => on.get(r.id)); if (!ids.length) throw new Error('Tick at least one.'); if (!ev.value.trim()) throw new Error('Write down what you checked.'); let n = 0; try { for (const r of ids) { await post('/staff/rights/' + r.id, { status: to, evidence: ev.value }); n++; } toast(n === 1 ? '1 saved' : n + ' saved'); } catch (e) { toast(n ? `${n} saved, then: ${e.message}` : e.message, 'error'); } ST.render(); };
      return el('div.panel.glass', el('div.head', el('div', el('h2', { text: rs[0].title }), el('p.muted.fine', { text: rs[0].pen_name || '' }))),
        el('ul.list', rs.map(r => { const i = el('input', { type: 'checkbox', checked: on.get(r.id), onchange: () => on.set(r.id, i.checked) }); return el('li', el('label.c.grow', i, el('span', el('b', { text: cap(r.right_kind) + (r.exclusive ? ' (exclusive)' : '') }), el('span.muted.fine', { text: ' ' + [r.holder, r.territory, r.ends ? 'until ' + when(r.ends) : null, r.basis].filter(Boolean).join(' · ') }))), tag(ST.RSTATE[r.status])); })), ev,
        el('div.row', [['documented', 'Mark as checked', '.primary'], ['disputed', 'Mark disputed', '.bad']].map(([to, t, c]) => act(t, mark(to), c)), link(`#/staff/works/${sid}/rights`, 'Open the work')));
    }) : el('div.panel.glass.empty', el('p.muted', { text: 'No rights waiting to be checked.' })));
  }
  const label = k => cap(k.replace(/_/g, ' '));
  async function contracts() {
    const { contracts, notice } = await get('/contracts');
    const kind = select(Object.keys(ST.me.contractFields).map(k => [k, cap(k)]), 'independent'), title = val('', { maxLength: 160 }), party = val('', { maxLength: 40 }), work = val('', { maxLength: 12 });
    return el('div.panels', el('p.note.draft', { text: notice }),
      el('div.panel.glass.s7', el('h2', { text: 'Drafts' }), contracts.length ? el('ul.list', contracts.map(c => el('li', el('a.grow', { href: '#/staff/contracts/' + c.id, text: c.title }), el('span.muted.fine', { text: `${cap(c.kind)} · v${c.version}${c.party_name ? ' · ' + c.party_name : ''}` }), tag(null, c.status)))) : el('p.muted', { text: 'No drafts yet.' })),
      el('div.panel.glass.s5', el('h2', { text: 'New draft' }), form([field('Kind', kind), field('Title', title), field('Other party (GitHub username)', party, 'They must have signed in to Koru once.'), field('Work id', work, 'Optional.')],
        async () => { const r = await post('/staff/contracts', { kind: kind.value, title: title.value, party_login: party.value.trim(), series_id: work.value.trim() }); ST.dirty = false; location.hash = '#/staff/contracts/' + r.id; return 'Made'; }, 'Make draft')));
  }
  // the editor under a contract draft, for legal staff
  ST.staffContract = (c, v, versions) => {
    const inputs = Object.fromEntries(ST.me.contractFields[c.kind].map(k => [k, area(v.fields[k] || '', { maxLength: 4000, rows: 2 })])), note = val('', { maxLength: 500 });
    const set = to => post(`/staff/contracts/${c.id}/status`, { status: to }).then(() => { toast('Now: ' + to); ST.render(); });
    return [el('div.panel.glass.s7', el('h2', { text: 'Edit (saves a new version)' }), el('p.muted.fine', { text: 'Write plain business terms. Legal clauses come from a lawyer.' }),
      form([...Object.entries(inputs).map(([k, i]) => field(label(k), i)), field('Note for the team', note)], async () => { await post(`/staff/contracts/${c.id}/version`, { base: c.version, fields: Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value])), note: note.value }); ST.dirty = false; ST.render(); return 'Saved'; }, 'Save new version')),
    el('div.panel.glass.s5', el('h2', { text: 'Status: ' + c.status }), el('div.row', c.status !== 'shared' ? act('Share with the other party', () => set('shared'), '.primary') : act('Stop sharing', () => set('draft')), c.status !== 'archived' ? act('Archive', () => set('archived')) : act('Reopen', () => set('draft'))),
      el('p.muted.fine', { text: 'There\'s no signing. It needs a lawyer and a signature provider first.' }), el('h3', { text: 'Versions' }), el('ul.list', versions.map(x => el('li', el('span.grow', { text: 'Version ' + x.version + (x.note ? ': ' + x.note : '') }), el('span.muted.fine', { text: when(x.created) })))))];
  };
})();
