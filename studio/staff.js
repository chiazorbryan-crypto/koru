// Koru Studio: the team's pages. Only shown to people the server says are staff, and the server checks every request.
'use strict';
(function () {
  const { el, get, post, act, field, form, tag, when, toast } = ST, { head, link, val, area, select, sure } = ST.ui;
  const cap = s => s[0].toUpperCase() + s.slice(1);

  ST.pages.staff = async (tab, status) => {
    const s = ST.me.staff, team = s.reviewer || s.rights || s.legal || s.publisher || s.lead, tabs = [(s.member || s.recruiter) && !team && ['start', 'Start'], team && ['home', 'Overview'], s.reviewer && ['review', 'Submissions'], team && ['creators', 'Creators'], s.publisher && ['publish', 'Publishing'], (s.reviewer || s.publisher || s.lead) && ['reports', 'Reports'], s.rights && ['rights', 'Rights'], s.legal && ['contracts', 'Contract drafts'], team && ['members', 'Team members'], ST.canRecruit() && ['recruit', 'Recruitment']].filter(Boolean);
    if (!tabs.length) return [head('Not allowed', 'This part is for Koru\'s team.')];
    if (!tabs.some(t => t[0] === tab)) tab = tabs[0][0];
    const body = await { home: ST.teamHome, creators: ST.teamCreators, members: ST.teamMembers, review: x => review(x || 'submitted'), publish, rights, contracts, reports: ST.teamReports, recruit: ST.teamRecruit, start: async () => (await ST.teamStart()) || el('div.panel.glass.empty', el('p.muted', { text: 'This is the Koru team.' })) }[tab](status);
    return [head('Koru team', 'Every decision here is kept in the audit log.'),
      el('div.tabs', { role: 'tablist' }, tabs.map(([k, t]) => el('button.chip' + (k === tab ? '.on' : ''), { type: 'button', role: 'tab', 'aria-selected': String(k === tab), onclick: () => { location.hash = '#/staff/' + k; } }, t))), body];
  };
  async function review(status) {
    const { submissions } = await get('/staff/submissions?status=' + encodeURIComponent(status));
    const pick = select(Object.entries(ST.STATUS).map(([k, v]) => [k, v[0]]), status, { onchange: () => { location.hash = '#/staff/review/' + pick.value; } });
    const NEXT = { submitted: [['in_review', 'Start review'], ['declined', 'Reject']], in_review: [['accepted', 'Approve'], ['changes', 'Request changes'], ['declined', 'Reject']], changes: [['in_review', 'Take back into review'], ['declined', 'Reject']] };
    return el('div.panels', el('div.panel.glass.s4', field('Show', pick)), submissions.length ? submissions.map(b => {
      const note = area('', { placeholder: 'Reason (needed to reject or request changes)', 'aria-label': 'Reason' });
      return el('div.panel.glass', el('div.head', el('div', el('h2', { text: b.title }), el('p.muted.fine', { text: `${b.pen_name || 'Creator'} · ${ST.formatName(b.format)} · ${cap(b.track)} · ${when(b.updated)}` })), link(`#/works/${b.series_id}`, 'Open the work')), b.pitch ? el('p', { text: b.pitch }) : null,
        NEXT[b.status] ? [note, el('div.row', NEXT[b.status].map(([to, t]) => act(t, async () => { await post('/staff/submissions/' + b.id, { status: to, note: note.value }); toast('Done: ' + ST.STATUS[to][0]); ST.render(); }, to === 'accepted' ? '.primary' : to === 'declined' ? '.bad' : '')))] : null);
    }) : el('div.panel.glass.empty', el('p.muted', { text: 'Nothing here.' })));
  }
  async function publish() {
    const d = await get('/staff/publications');
    return el('div.panels', el('p.note', { text: d.test ? 'Test server: publishing here only reaches a Koru Reader that has the test catalogue switched on.' : 'What you publish here shows to every Koru reader within a minute.' }),
      el('div.panel.glass', el('h2', { text: 'Approved, ready to publish' }), d.ready.length ? el('ul.list', d.ready.map(r => {
        const day = el('input.txt', { type: 'date', 'aria-label': 'Publish date for ' + r.title });
        return el('li', el('div.grow', el('b', { text: r.title }), el('span.muted.fine', { text: ST.formatName(r.format) + ' · approved ' + when(r.updated) })), el('div.row', el('span.muted.fine', { text: 'On (empty = now)' }), day, act('Publish', async () => { await post('/staff/publish/' + r.series_id, { label: 'independent', publish_at: day.value ? new Date(day.value + 'T00:00').getTime() : undefined }); toast('Published'); ST.render(); }, '.primary'), link(`#/works/${r.series_id}`, 'Open the work')));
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
        el('div.row', [['documented', 'Mark as checked', '.primary'], ['disputed', 'Mark disputed', '.bad']].map(([to, t, c]) => act(t, mark(to), c)), link(`#/works/${sid}/rights`, 'Open the work')));
    }) : el('div.panel.glass.empty', el('p.muted', { text: 'No rights waiting to be checked.' })));
  }
  const label = k => cap(k.replace(/_/g, ' '));
  async function contracts() {
    const { contracts, notice } = await get('/contracts');
    const kind = select(Object.keys(ST.me.contractFields).map(k => [k, cap(k)]), 'independent'), title = val('', { maxLength: 160 }), party = val('', { maxLength: 40 }), work = val('', { maxLength: 12 });
    return el('div.panels', el('p.note.draft', { text: notice }),
      el('div.panel.glass.s7', el('h2', { text: 'Drafts' }), contracts.length ? el('ul.list', contracts.map(c => el('li', el('a.grow', { href: '#/contracts/' + c.id, text: c.title }), el('span.muted.fine', { text: `${cap(c.kind)} · v${c.version}${c.party_name ? ' · ' + c.party_name : ''}` }), tag(null, c.status)))) : el('p.muted', { text: 'No drafts yet.' })),
      el('div.panel.glass.s5', el('h2', { text: 'New draft' }), form([field('Kind', kind), field('Title', title), field('Other party (GitHub username)', party, 'They must have signed in to Koru once.'), field('Work id', work, 'Optional.')],
        async () => { const r = await post('/staff/contracts', { kind: kind.value, title: title.value, party_login: party.value.trim(), series_id: work.value.trim() }); ST.dirty = false; location.hash = '#/contracts/' + r.id; return 'Made'; }, 'Make draft')));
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
