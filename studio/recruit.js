// Koru Studio: the team's recruitment pages (applications, Team IDs with a profile in them, members, the log) and a member's own start page.
// Shown only to people the server says may see them; the server checks every request again (koru-api/src/recruit.js).
'use strict';
(function () {
  const { el, get, post, act, field, form, tag, when, toast } = ST, { link, val, area, select, sure } = ST.ui, { icon } = K;
  const APP = { submitted: ['Submitted', 'acc'], under_review: ['Under review', 'acc'], assessment: ['Assessment requested', 'warn'], interview: ['Interview requested', 'warn'], accepted: ['Accepted', 'ok'], waitlisted: ['Waitlisted', ''], rejected: ['Rejected', 'bad'], withdrawn: ['Withdrawn', ''] };
  const MEMBER = { probation: ['On trial', 'warn'], active: ['Team member', 'ok'], suspended: ['Suspended', 'bad'], removed: ['Removed', ''] };
  const ROLE = { member: ['Team member', 'The Team Workspace, nothing else'], reviewer: ['Reviewer', 'Reviews, approves and rejects submissions'], rights: ['Rights', 'Checks who holds which rights'], legal: ['Contracts', 'Writes contract drafts'], publisher: ['Publisher', 'Publishes, pauses and removes works'], recruiter: ['Recruiter', 'Sees and decides applications'] };
  const DONE = { open: 'opened an application', note: 'wrote a private note', question: 'asked a question', assessment: 'gave a task', score: 'filled in a score sheet', status: 'changed a status', invite: 'made a Team ID', joined: 'joined with a Team ID', roles: 'changed roles', position: 'changed a position', checklist: 'ticked the list', extend: 'made a trial longer', confirm: 'confirmed a member', suspend: 'suspended', restore: 'restored', remove: 'removed', left: 'left the team' };
  const may = () => { const s = ST.me?.staff; return !!s && (s.recruiter || s.lead); };
  ST.canRecruit = may;
  const opts = o => Object.entries(o);
  const tiles = (label, n, to) => el(to ? 'a.panel.glass.s3.stat.go' : 'div.panel.glass.s3.stat', to ? { href: to } : {}, el('div.muted', { text: label }), el('div.num', { text: String(n) }));
  const boxes = (keys, on) => keys.filter(k => k !== 'member').map(r => { const i = el('input', { type: 'checkbox', value: r, checked: on.includes(r) }); return el('label.c', i, el('span', el('b', { text: ROLE[r][0] }), el('span.muted.fine', { text: ' ' + ROLE[r][1] }))); });
  const read = list => list.map(l => l.querySelector('input')).filter(i => i.checked).map(i => i.value);
  // a new Team ID: shown once
  const showId = (out, id, name) => { out.replaceChildren(el('div.idnew', el('div.cap', { text: `Team ID for ${name}. It's shown only once.` }), el('div.code', { text: id }), el('p.muted.fine', { text: 'Send it to them privately. They paste it on the sign-in page of Koru Studio or Koru Reader within 7 days, and their profile is already filled in.' }), el('div.row.mid', el('button.btn.primary', { type: 'button', onclick: () => navigator.clipboard?.writeText(id).then(() => toast('Copied', 'ok'), () => {}) }, icon('copy'), 'Copy'), el('button.btn', { type: 'button', onclick: () => navigator.clipboard?.writeText(`Welcome to the Koru team, ${name}!

Your Team ID: ${id}

1. Download Koru Studio: https://koru-reader.github.io/studio.html
2. Open it and choose Sign in with Team ID.
3. Paste your Team ID.
Use it within 7 days. After that it stops working and you'd have to ask for a new one. Keep it private: it's your sign-in.`).then(() => toast('Message copied', 'ok'), () => {}) }, icon('copy'), 'Copy a message with the steps'), el('button.btn', { type: 'button', onclick: () => ST.render() }, 'Done')))); out.scrollIntoView?.({ block: 'center' }); };

  const TABS = [['', 'Overview'], ['applications', 'Applications'], ['add', 'Add someone', 'lead'], ['members', 'Members'], ['log', 'Log', 'lead']];
  // #/staff/recruit/<tab or application id>
  ST.teamRecruit = async sub => {
    const info = await get('/staff/recruit'), lead = info.canManage, id = /^[a-z2-9]{12}$/.test(sub || '') && !TABS.some(t => t[0] === sub) ? sub : null, at = id ? 'applications' : TABS.some(t => t[0] === sub && (!t[2] || lead)) ? sub || '' : APP[sub] || sub === 'all' ? 'applications' : '';
    const body = id ? await application(id, info) : at === 'applications' ? await applications(APP[sub] || sub === 'all' ? sub : 'submitted') : at === 'add' ? await add(info) : at === 'members' ? await members(info) : at === 'log' ? await log() : overview(info);
    return el('div', el('div.tabs.sub', { role: 'tablist', 'aria-label': 'Recruitment' }, TABS.filter(t => !t[2] || lead).map(([k, t]) => el('button.chip' + (k === at ? '.on' : ''), { type: 'button', role: 'tab', 'aria-selected': String(k === at), onclick: () => { location.hash = '#/staff/recruit' + (k ? '/' + k : ''); } }, t))), body);
  };
  function overview(info) {
    const n = k => info.counts.find(c => c.status === k)?.n || 0, m = k => info.members.find(c => c.state === k)?.n || 0;
    return el('div.panels', el('div.panel.glass', el('h2', { text: info.open ? 'Applications are open' : 'Applications are closed' }), el('p.muted', { text: info.open ? 'The form on the website takes applications.' : 'The form takes nothing until it\'s switched on at the server, once the privacy notice, the terms and the safeguarding rules are ready.' })),
      tiles('New', n('submitted'), '#/staff/recruit/submitted'), tiles('Under review', n('under_review'), '#/staff/recruit/under_review'), tiles('Tasks and interviews', n('assessment') + n('interview'), '#/staff/recruit/all'), tiles('Accepted', n('accepted'), '#/staff/recruit/accepted'),
      tiles('On trial', m('probation'), '#/staff/recruit/members'), tiles('Team members', m('active'), '#/staff/recruit/members'), tiles('Suspended', m('suspended'), '#/staff/recruit/members'), tiles('Unused Team IDs', info.invites, info.canManage ? '#/staff/recruit/add' : ''),
      el('div.panel.glass', el('p.muted', { text: 'Taking part is unpaid. Nobody here may promise pay, a share of advertising money or a job later.' })));
  }
  // ---------- applications ----------
  async function applications(status) {
    const { applications: list } = await get('/staff/recruit/applications?status=' + encodeURIComponent(status)), pos = (await get('/staff/recruit')).positions;
    const pick = select([...opts(APP).map(([k, v]) => [k, v[0]]), ['all', 'All']], status, { 'aria-label': 'Show', onchange: () => { location.hash = '#/staff/recruit/' + pick.value; } });
    return el('div.panels', el('div.panel.glass.s4', field('Show', pick)), el('div.panel.glass', list.length ? el('ul.list', list.map(a => el('li', el('div.grow', el('a', { href: '#/staff/recruit/' + a.id }, el('b', { text: a.name })), el('span.muted.fine', { text: [pos[a.position], a.country, a.hours ? a.hours + ' h a week' : '', 'sent ' + when(a.created), a.sheets ? a.sheets + (a.sheets === 1 ? ' score sheet' : ' score sheets') : ''].filter(Boolean).join(' · ') })), a.user_id ? tag(['Joined', 'ok']) : null, tag(APP[a.status])))) : el('p.muted', { text: 'Nothing here.' })));
  }
  async function application(id, info) {
    const d = await get('/staff/recruit/applications/' + id), a = d.application, x = a.data, P = info.positions, path = '/staff/recruit/applications/' + id, open = ['submitted', 'under_review', 'assessment', 'interview', 'waitlisted'].includes(a.status), out = el('div');
    const row = (k, v) => v ? el('div.f', el('span', { text: k }), el('p.rep-t.sel', { text: String(v) })) : null;
    const go = async (what, b, msg) => { await post(`${path}/${what}`, b); ST.dirty = false; toast(msg, 'ok'); ST.render(); };
    const write = (title, help, what, label, done) => { const t = area('', { maxLength: 3000, 'aria-label': title }); return el('div.panel.glass.s4', el('h2', { text: title }), el('p.muted.fine', { text: help }), t, el('div.row', act(label, () => go(what, { text: t.value }, done)))); };
    // scores
    const mine = d.sheets.find(s => s.mine), picks = Object.fromEntries(opts(info.rubric).map(([k]) => [k, select([['', 'Not scored'], ['1', '1 · weak'], ['2', '2'], ['3', '3 · fine'], ['4', '4'], ['5', '5 · strong']], mine ? String(mine.scores[k]) : '')])), comment = area(mine?.comment || '', { maxLength: 1500 });
    const sheets = d.sheets.length ? ST.dashTable(['', ...d.sheets.map(s => s.by)], [...opts(info.rubric).map(([k, t]) => [t, ...d.sheets.map(s => String(s.scores[k]))]), ['Comment', ...d.sheets.map(s => s.comment || '–')]]) : el('p.muted', { text: 'No sheets yet.' });
    // decisions
    const reason = area('', { maxLength: 1500, placeholder: 'Why (needed to accept, waitlist or reject)', 'aria-label': 'Reason' }), give = select(opts(P), a.given || a.position), date = el('input.txt', { type: 'date', value: new Date().toISOString().slice(0, 10) });
    const NAME = { under_review: 'Under review', assessment: 'Assessment requested', interview: 'Request an interview', accepted: 'Accept', waitlisted: 'Waitlist', rejected: 'Reject' }, next = a.user_id ? [] : (info.next[a.status] || []).filter(s => s !== 'assessment');
    const decide = next.length ? el('div.panel.glass.s6', el('h2', { text: 'Decide' }), el('p.muted.fine', { text: 'A person decides, never the scores. Applicants see the status, not the reason.' }), reason, next.includes('accepted') ? el('div.row', field('Accepted for', give), field('Acceptance date', date)) : null,
      el('div.row', next.map(s => act(NAME[s], () => go('status', { status: s, reason: reason.value, position: give.value, acceptedAt: date.value ? new Date(date.value + 'T12:00').getTime() : undefined }, APP[s][0]), s === 'accepted' ? '.primary' : s === 'rejected' ? '.bad' : '')))) : null;
    // the Team ID, for leads
    const nm = val(x.display || '', { maxLength: 32 }), sup = val('', { maxLength: 40, placeholder: 'You, if empty' }), trial = val('30', { type: 'number', min: 7, max: 90 }), rs = boxes(info.onTrial, []);
    const invite = info.canManage && a.status === 'accepted' && !a.user_id ? el('div.panel.glass.s6', el('h2', { text: 'Give them access' }), el('p.muted.fine', { text: d.invite ? `A Team ID ending ${d.invite.tail} is waiting. A new one replaces it.` : 'Make a Team ID with their profile filled in and send it to them privately. Only the account that signs in with it joins.' }),
      field('Profile name', nm), field('Supervisor\'s username', sup), field('Trial, in days', trial), ...rs, el('div.row', act('Make a Team ID', async () => { const r = await post(path + '/invite', { name: nm.value, supervisor: sup.value, trial: Number(trial.value), roles: read(rs) }); showId(out, r.id, nm.value); }, '.primary')), out) : null;
    const EV = { status: e => 'Status: ' + (APP[e.text]?.[0] || e.text), note: e => e.text, question: e => e.text, assessment: e => e.text, answer: e => e.text, invite: e => e.text === 'joined' ? 'Joined with the Team ID' : e.text }, KIND = { status: '', note: 'Private note', question: 'Question to them', assessment: 'Task for them', answer: 'Their answer', invite: 'Team ID' };
    return el('div', el('div.row.gap-b', link('#/staff/recruit/applications', 'All applications')), el('div.panels',
      el('div.panel.glass.s6', el('div.head', el('div', el('h2', { text: x.display || 'Cleared' }), el('p.muted.fine', { text: `${P[a.position]} · sent ${when(a.created)}` })), tag(APP[a.status])), a.cleared ? el('p.muted', { text: 'What they wrote was deleted after 180 days.' }) : [row('Full name', x.name), row('Email', x.email), row('Country', x.country), row('Hours a week', x.hours), row('Usually free', x.schedule), row('Koru ID (their own words, not checked)', x.koruId), row('GitHub (not checked)', x.github), el('p.muted.fine', { text: 'Private. Don\'t share it outside this page.' })]),
      el('div.panel.glass.s6', el('h2', { text: 'What they wrote' }), row('Why they want to join', x.why), row('Experience', x.experience), row('Skills', x.skills), row('Work samples', x.samples)),
      decide, invite, a.given ? el('div.panel.glass.s6', el('h2', { text: 'Accepted for' }), el('p', { text: `${P[a.given]}, ${when(a.accepted_at)}` }), a.member ? el('p.muted', { text: `${a.member} joined with their Team ID.` }) : null) : null,
      open ? [write('Private note', 'Only recruiters and leads see it.', 'note', 'Save note', 'Saved'), write('Ask for more', 'They see this.', 'question', 'Send question', 'Sent'), a.status === 'submitted' ? null : write('Give a task', 'They see this. The status becomes Assessment requested.', 'assessment', 'Send task', 'Sent')] : null,
      open ? el('div.panel.glass.s6', el('h2', { text: mine ? 'Your score sheet' : 'Fill in a score sheet' }), form([...opts(info.rubric).map(([k, t]) => field(t, picks[k])), field('Comment', comment)], async () => { await post(path + '/score', { scores: Object.fromEntries(opts(picks).map(([k, s]) => [k, Number(s.value)])), comment: comment.value }); ST.dirty = false; ST.render(); return 'Saved'; }, 'Save sheet')) : null,
      el('div.panel.glass.s6', el('h2', { text: 'Score sheets' }), sheets),
      el('div.panel.glass', el('h2', { text: 'What happened' }), el('ul.list', d.events.map(e => el('li', el('div.grow', KIND[e.kind] ? el('b', { text: KIND[e.kind] }) : null, el('p.rep-t', { text: EV[e.kind](e) })), el('span.muted.fine', { text: `${e.by} · ${K.ago(e.at)}` }), e.shown ? tag(['They see it', '']) : null))))));
  }
  // ---------- the owner types a profile and gets a Team ID ----------
  async function add(info) {
    const name = val('', { maxLength: 32, placeholder: 'How everyone sees them' }), pos = select(opts(info.positions), 'community'), bio = val('', { maxLength: 300 }), pro = val('', { maxLength: 30 }), sup = val('', { maxLength: 40, placeholder: 'You, if empty' }), kind = select([['30', 'On trial, 30 days'], ['60', 'On trial, 60 days'], ['0', 'Full member now']], '30'), out = el('div'), hold = el('div');
    let rs = []; const draw = () => { rs = boxes(kind.value === '0' ? info.roles : info.onTrial, read(rs)); hold.replaceChildren(...rs); }; kind.onchange = draw; draw();
    const { invites } = await get('/staff/recruit/invites');
    return el('div.panels', el('div.panel.glass.s7', el('h2', { text: 'Add a team member' }), el('p.muted.fine', { text: 'Type their profile. You get a Team ID with all of it in it. When they sign in with it, they\'re on the team under that name.' }),
      form([field('Profile name', name), field('Position', pos), field('Short bio', bio, 'Optional.'), field('Pronouns', pro, 'Optional, if they told you.'), field('Supervisor\'s username', sup), field('Start as', kind), el('p.muted.fine', { text: 'Everyone gets the Team Workspace. Add only what they need:' }), hold], async () => { const r = await post('/staff/recruit/members', { name: name.value, position: pos.value, bio: bio.value, pronouns: pro.value, supervisor: sup.value, trial: Number(kind.value), roles: read(rs) }); ST.dirty = false; showId(out, r.id, name.value); return 'Made. Copy it now.'; }, 'Make a Team ID'), out),
      el('div.panel.glass.s5', el('h2', { text: 'Not used yet' }), invites.length ? el('ul.list', invites.map(i => el('li', el('div.grow', el('b', { text: i.name }), el('span.muted.fine', { text: `${i.position} · ends in ${i.tail} · ${i.expired ? 'expired' : 'use before ' + when(i.expires)}` })), sure('Take back', async () => { await post(`/staff/team/ids/${i.key}/revoke`); toast('Taken back'); ST.render(); }, '.small')))) : el('p.muted', { text: 'None.' })));
  }
  // ---------- members ----------
  async function members(info) {
    const { members: list } = await get('/staff/recruit/members'), lead = info.canManage;
    const card = u => {
      const path = '/staff/recruit/members/' + u.id, go = async (b, m) => { await post(path, b); toast(m, 'ok'); ST.render(); }, here = ['probation', 'active'].includes(u.state), can = lead && !u.me && !u.lead, left = opts(info.checklist).filter(([k]) => !u.checklist[k]).length;
      const rs = can && here ? boxes(u.state === 'probation' ? info.onTrial : info.roles, u.roles) : [], why = val('', { maxLength: 500, placeholder: 'Reason, for the log', 'aria-label': 'Reason' }), pos = select(opts(info.positions), u.position);
      return el('div.panel.glass.s6', el('div.head', el('div.acc-me', ST.face(u), el('div.grow', el('b', { text: u.name + (u.me ? ' (you)' : '') }), el('div.muted.fine', { text: `@${u.login}${u.koruId ? ' · ' + u.koruId : ''}` }))), tag(MEMBER[u.state])),
        el('p', { text: info.positions[u.position] || u.position }), el('p.muted.fine', { text: [u.supervisor ? 'Supervisor: ' + u.supervisor : '', u.state === 'probation' ? 'trial until ' + when(u.trialUntil) : '', u.state === 'probation' ? (left ? left + ' things left on the list' : 'the list is done') : ''].filter(Boolean).join(' · ') }),
        u.roles.length ? el('div.row.roles', u.roles.map(r => el('span.tag.acc', { title: ROLE[r]?.[1] || '', text: ROLE[r]?.[0] || ST.ROLE[r]?.[0] || r }))) : null,
        can && u.state === 'probation' ? el('details', el('summary', { text: 'Trial' }), opts(info.checklist).map(([k, t]) => { const i = el('input', { type: 'checkbox', checked: !!u.checklist[k], onchange: () => post(path, { do: 'check', item: k, on: i.checked }).then(() => { u.checklist[k] = i.checked; }, e => { i.checked = !i.checked; toast(e.message, 'error'); }) }); return el('label.c', i, t); }), el('div.row', act('Confirm as a member', () => go({ do: 'confirm' }, 'Confirmed'), '.primary'), act('14 more days', () => go({ do: 'extend', days: 14 }, 'Longer')))) : null,
        can && here ? el('details', el('summary', { text: 'Position and permissions' }), field('Position', pos), el('div.row', act('Save position', () => go({ do: 'position', position: pos.value }, 'Saved'))), ...rs, el('div.row', act('Save permissions', () => go({ do: 'roles', roles: read(rs) }, 'Saved'), '.primary'))) : null,
        can && u.state !== 'removed' ? el('details', el('summary', { text: 'Access' }), el('p.muted.fine', { text: 'Both end their access at once and sign them out. Suspending can be undone.' }), why, el('div.row', here ? sure('Suspend', () => go({ do: 'suspend', reason: why.value }, 'Suspended')) : act('Restore', () => go({ do: 'restore' }, 'Restored')), sure('Remove from the team', () => go({ do: 'remove', reason: why.value }, 'Removed')))) : null);
    };
    const part = (t, states) => { const l = list.filter(u => states.includes(u.state)); return l.length ? [el('h2.gap', { text: t }), el('div.panels', l.map(card))] : null; };
    return list.length ? el('div', part('On trial', ['probation']), part('Team members', ['active']), part('Suspended', ['suspended']), part('Removed', ['removed'])) : el('div.panel.glass.empty', el('p.muted', { text: 'Nobody has joined with one of these Team IDs yet.' }));
  }
  async function log() {
    const { audit } = await get('/staff/recruit/audit');
    return el('div.panel.glass', audit.length ? el('ul.list', audit.map(a => { const k = a.action.replace(/^recruit\./, ''); return el('li', el('div.grow', el('b', { text: a.by }), el('span', { text: ' ' + (DONE[k] || a.action.replace('studio.team.', 'team: ')) + (['confirm', 'suspend', 'restore', 'remove', 'roles', 'extend', 'position'].includes(k) ? ': ' + a.target : '') }), a.data ? el('span.muted.fine', { text: ' ' + Object.entries(a.data).filter(([, v]) => v != null && v !== '').map(([x, v]) => `${x}: ${Array.isArray(v) ? v.join(', ') || 'none' : v}`).join(' · ') }) : null), el('span.muted.fine', { text: K.ago(a.at) })); })) : el('p.muted', { text: 'Nothing yet.' }));
  }
  // ---------- a member's own start page ----------
  ST.teamStart = async () => {
    const { member: m, items } = await get('/team/mine'); if (!m || !['probation', 'active'].includes(m.state)) return null;
    const own = ['guidelines', 'role', 'confidential'], tick = k => act('Done', async () => { await post('/team/mine', { item: k }); ST.render(); }, '.small');
    return el('div.panels', el('div.panel.glass.s6', el('h2', { text: 'Welcome to the Koru team' }), el('p', { text: `${m.position}${m.state === 'probation' ? ', on trial until ' + when(m.trialUntil) : ''}` }), m.supervisor ? el('p.muted', { text: 'Your supervisor is ' + m.supervisor + '.' }) : null, el('p.muted.fine', { text: 'Taking part is unpaid, and nothing is promised for later. You can stop at any time.' }), el('div.row', sure('Leave the team', async () => { await post('/team/mine', { leave: true }); toast('You\'ve left the team'); location.reload(); }))),
      el('div.panel.glass.s6', el('h2', { text: 'Getting started' }), el('ul.list', opts(items).map(([k, t]) => el('li', el('span.grow', { text: t }), m.checklist[k] ? tag(['Done', 'ok']) : own.includes(k) ? tick(k) : tag(['Your supervisor ticks this', '']))))),
      el('div.panel.glass.s6', el('h2', { text: 'Guidelines' }), el('ul.plain', ['Be kind and fair, also when someone isn\'t.', 'Do what you said you\'d do, or say early that you can\'t.', 'Don\'t decide about your own work or a friend\'s.', 'When something is serious or you\'re unsure, stop and ask your supervisor.', 'Never promise anyone money, a job or a place in Koru Originals.'].map(t => el('li', { text: t })))),
      el('div.panel.glass.s6', el('h2', { text: 'Keeping things private' }), el('ul.plain', ['What you see in the Team Workspace stays there: works that aren\'t out, reports, names and messages.', 'No screenshots or copies outside Koru.', 'Never share your Team ID. If someone else saw it, change it in Settings and tell your supervisor.', 'When you leave, delete anything of Koru\'s you still have.'].map(t => el('li', { text: t })))));
  };
})();
