// Koru Studio: the creator pages. Everything shown here is checked again on the server.
'use strict';
(function () {
  const { el, get, post, act, field, form, tag, when, toast } = ST;
  const P = ST.pages = {};
  const head = (title, sub, ...right) => el('div.head', el('div', el('h1', { text: title }), sub ? el('div.sub', { text: sub }) : null), el('div.sp'), right.filter(Boolean).length ? el('div.row', ...right) : null);
  const link = (href, text, cls = '.btn') => el('a' + cls, { href }, text);
  const val = (v = '', x = {}) => el('input.txt', { type: 'text', value: v || '', ...x });
  const area = (v = '', x = {}) => el('textarea.txt', { value: v || '', ...x });
  const select = (opts, v, x = {}) => el('select.sel-in', x, opts.map(([k, t]) => el('option', { value: k, text: t, selected: k === v })));
  const sure = (label, fn, cls = '.bad') => { let armed = 0; const b = act(label, async () => { if (Date.now() - armed > 4000) { armed = Date.now(); toast('Press again to confirm.'); return; } await fn(); }, cls); return b; };
  ST.ui = { head, link, val, area, select, sure };
  const cap = s => s[0].toUpperCase() + s.slice(1);
  const needProfile = () => !ST.me.profile;
  const profileFirst = () => el('div.panel.glass.empty', el('h2', { text: 'Make your creator profile first' }), el('p.muted', { text: 'It takes a minute. Your works are kept under it.' }), link('#/profile', 'Creator profile', '.btn.primary'));

  P.overview = async () => {
    const [{ series }, n] = await Promise.all([get('/series'), ST.api('/notifications').catch(() => ({ items: [] }))]);
    const open = series.filter(s => ['submitted', 'in_review', 'changes'].includes(s.submission));
    const news = (n.items || []).map(x => ({ at: x.at, ...ST.notice(x) })).filter(x => x.ws === 'creator').slice(0, 6);
    const step = needProfile() ? ['Make your creator profile', '#/profile'] : !series.length ? ['Add your first work', '#/works/new'] : !open.length ? ['Prepare a work for submission', '#/works'] : ['See your submissions', '#/submissions'];
    return [head('Overview', `Signed in as @${ST.me.user.login}`),
      el('div.panels',
        el('div.panel.glass.s3', el('p.muted', { text: 'Works' }), el('div.num', { text: String(series.length) })),
        el('div.panel.glass.s3', el('p.muted', { text: 'Open submissions' }), el('div.num', { text: String(open.length) })),
        el('div.panel.glass.s6', el('p.muted', { text: 'Next step' }), el('h2', { text: step[0] }), link(step[1], 'Go', '.btn.primary')),
        el('div.panel.glass', el('h2', { text: 'Latest from Koru' }), news.length ? el('ul.list', news.map(x => el('li', el('span.grow', { text: x.text }), el('span.muted.fine', { text: when(x.at) })))) : el('p.muted', { text: 'Nothing yet. Review decisions and shared contract drafts show up here.' })))];
  };

  P.works = async () => {
    const { series } = await get('/series');
    return [head('My works', null, needProfile() ? null : link('#/works/new', 'New work', '.btn.primary')),
      needProfile() ? profileFirst() : !series.length ? el('div.panel.glass.empty', el('h2', { text: 'No works yet' }), el('p.muted', { text: 'A work is one comic: its details, chapters, pages and rights.' }), link('#/works/new', 'New work', '.btn.primary'))
        : el('div.grid', series.map(s => el('a.card', { href: '#/works/' + s.id }, el('div.cv' + (s.cover ? '' : '.letter'), s.cover ? Object.assign(ST.img(s.cover, ''), { className: 'ready' }) : s.title[0].toUpperCase(), el('div.cap', el('div.t', { text: s.title }), el('div.s', { text: `${ST.formatName(s.format)} · ${s.chapters} ${s.chapters === 1 ? 'chapter' : 'chapters'}` }), el('div.s', { text: s.publication ? ST.PUB[s.publication][0] : s.submission ? ST.STATUS[s.submission][0] : 'Private draft' })))))) ];
  };

  function detailsForm(s, save) {
    const t = val(s.title, { maxLength: 120, required: true }), f = ST.formatPicker(s.format || 'manga', false, s.reads), y = area(s.synopsis, { maxLength: 3000 }), g = val(s.genres, { maxLength: 150 }), l = val(s.language || 'en', { maxLength: 20 }), ra = select([['', 'Choose…'], ['everyone', 'Everyone'], ['teen', 'Teen'], ['mature', 'Mature']], s.rating || '');
    const c = area((s.contributors || []).map(x => x.name + (x.role ? ', ' + x.role : '')).join('\n'), { placeholder: 'One per line: Name, role' });
    return form([field('Title', t), el('div.f', el('span', { text: 'Format' }), f), field('Synopsis', y, 'What the story is about, for readers and reviewers.'), field('Genres', g, 'Separate with commas.'), field('Language', l), field('Audience', ra, 'Needed before it can be published.'), field('Contributors', c, 'Everyone who worked on it, one per line, like: Ada, colours')],
      () => save({ title: t.value, format: f.value, reads: f.reads, synopsis: y.value, genres: g.value, language: l.value, rating: ra.value, contributors: c.value.split('\n').map(x => { const [n, ...r] = x.split(','); return { name: n.trim(), role: r.join(',').trim() }; }).filter(x => x.name) }), s.id ? 'Save details' : 'Make this work');
  }
  P.newWork = async () => needProfile() ? [head('New work'), profileFirst()] : [head('New work', 'Only you can see it until you submit it.'), el('div.panel.glass.s8', detailsForm({}, async b => { const r = await post('/series', b); ST.dirty = false; location.hash = '#/works/' + r.series.id; return 'Made'; }))];

  // team: opened from the Team Workspace, where nothing can be changed, not even your own work
  P.work = async (id, tab = 'details', team = false) => {
    const d = await get('/series/' + id), isOwn = d.mine; if (!isOwn && !team) throw Object.assign(new Error('Not found'), { status: 404 }); if (team) d.mine = false;
    const s = d.series, sub = d.submissions[0], locked = !!sub && ['submitted', 'in_review'].includes(sub.status), edit = d.mine && !locked, pub = d.publication, pubState = pub && (pub.status === 'published' && pub.publish_at > Date.now() ? 'scheduled' : pub.status);
    const again = () => ST.render();
    const tabs = d.record ? [['details', 'Details'], ['rights', 'Rights']] : [['details', 'Details'], ['chapters', 'Chapters'], ['rights', 'Rights'], ['submit', 'Submission']]; if (!tabs.some(t => t[0] === tab)) tab = 'details';
    const body = { details, chapters, rights, submit }[tab] ? { details, chapters, rights, submit }[tab]() : details();
    return [head(s.title, [ST.formatName(s.format), pubState ? ST.PUB[pubState][0] + (pubState === 'scheduled' ? ' for ' + when(pub.publish_at) : '') : null, sub ? ST.STATUS[sub.status][0] : 'Private draft'].filter(Boolean).join(' · '), link(team ? '#/staff' : '#/works', 'Back')),
      locked && d.mine ? el('p.note', { text: 'The reviewers have this work, so it can\'t be changed. Withdraw the submission to edit it.' }) : null,
      team ? el('p.note.staff-view', { text: d.record ? 'This work hasn\'t been submitted, so you only see its details and rights. Its pages are private to its creator.' : isOwn ? 'This is your own work, as the team sees it. Change it in your Creator Workspace.' : 'You\'re looking at another creator\'s work as Koru staff. You can\'t change it.' }) : null,
      el('div.tabs', { role: 'tablist' }, tabs.map(([k, t]) => el('button.chip' + (k === tab ? '.on' : ''), { type: 'button', role: 'tab', 'aria-selected': String(k === tab), onclick: () => { location.hash = `#/${team ? 'staff/' : ''}works/${id}/${k}`; } }, t))), body];

    function details() {
      const cover = d.files.find(f => f.role === 'cover');
      const pick = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, onchange: async () => { const f = pick.files[0]; if (!f) return; try { await ST.upload(`/series/${id}/files?role=cover`, f); toast('Cover saved'); again(); } catch (e) { toast('Cover not saved: ' + e.message); } } });
      return el('div.panels', el('div.panel.glass.s8', edit ? detailsForm(s, async b => { await post('/series/' + id, b); return 'Saved'; })
        : el('dl.kv', [['Title', s.title], ['Format', ST.formatName(s.format)], ['Synopsis', s.synopsis || 'None'], ['Genres', s.genres || 'None'], ['Language', s.language], ['Audience', s.rating ? cap(s.rating) : 'Not chosen'], ['Contributors', s.contributors.map(x => x.name + (x.role ? ' (' + x.role + ')' : '')).join(', ') || 'None']].flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })]))),
        el('div.panel.glass.s4', el('h2', { text: 'Cover' }), el('div.coverbox', cover ? ST.img(cover.id, 'Cover of ' + s.title) : s.title[0].toUpperCase()), edit ? [pick, el('button.btn', { type: 'button', onclick: () => pick.click() }, cover ? 'Replace cover' : 'Add a cover')] : null, el('p.muted.fine', { text: 'PNG, JPEG or WebP, up to 10 MB.' })));
    }
    function chapters() {
      const no = el('input.txt', { type: 'number', min: 0, step: 'any', value: String((d.chapters.at(-1)?.number || 0) + 1) }), ti = val('', { maxLength: 120 });
      // fn answers false when it only wants a second press
      const tool = (ic, title, fn) => el('button', { type: 'button', title, 'aria-label': title, onclick: async e => { const t = e.currentTarget; if (t.disabled) return; t.disabled = true; try { if (await fn() !== false) again(); } catch (x) { toast(x.message, 'error'); } t.disabled = false; } }, K.icon(ic));
      // a published work's chapters go out from here, now or on a date, without review (koru-api studio.js /release)
      const canGo = d.mine && pub?.status === 'published', dt = t => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      const localNow = () => { const x = new Date(Date.now() + 5 * 60e3); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
      const release = (c, pages) => {
        if (!d.mine || d.record) return null;
        const out = d.live?.[c.id], isOut = out && out <= Date.now();
        if (!canGo) return out || pub ? null : el('p.muted.fine', { text: 'Once the work is approved and published, its chapters go out from here, now or on a date, without review.' });
        const go = body => post(`/series/${id}/chapters/${c.id}/release`, body);
        const when = el('input.txt.ch-when', { type: 'datetime-local', min: localNow(), 'aria-label': `When chapter ${c.number} comes out` });
        const sched = act(out && !isOut ? 'Change date' : 'Schedule', async () => { if (!when.value) throw new Error('Pick a date and time first.'); const r = await go({ at: new Date(when.value).getTime() }); toast('Comes out ' + dt(r.at), 'ok'); again(); });
        return el('div.ch-out' + (isOut ? '.on' : out ? '.soon' : ''),
          el('b', { text: isOut ? `Out for readers since ${dt(out)}` : out ? `Comes out ${dt(out)}` : 'Not out yet' }),
          el('div.row',
            !pages ? el('span.muted.fine', { text: 'Add its pages first.' }) : null,
            pages && !isOut ? act('Publish now', async () => { await go({}); toast(`Chapter ${c.number} is out`, 'ok'); again(); }, '.primary') : null,
            pages && !isOut ? [when, sched] : null,
            pages && isOut ? act('Update for readers', async () => { await go({}); toast('Readers now see the pages as they are here', 'ok'); again(); }) : null,
            out ? sure(isOut ? 'Take down' : 'Cancel', async () => { await post(`/series/${id}/chapters/${c.id}/unrelease`); toast(isOut ? 'Taken down' : 'Not scheduled any more', 'ok'); again(); }) : null),
          isOut ? el('p.muted.fine', { text: 'Changed pages reach readers when you press Update for readers.' }) : null);
      };
      const removeTool = (f, i) => { let at = 0; return tool('trash', `Remove page ${i + 1}`, () => { if (Date.now() - at > 4000) { at = Date.now(); toast('Press again to remove this page.'); return false; } return post(`/series/${id}/files/${f.id}/remove`); }); };
      return el('div.panels', d.chapters.length ? d.chapters.map(c => {
        const files = d.files.filter(f => f.chapter_id === c.id), bar = el('progress', { max: 1, value: 0, hidden: true, 'aria-label': 'Upload progress' }), line = el('p.save', { role: 'status' });
        const pick = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, hidden: true, onchange: async () => {
          const list = [...pick.files], failed = [];
          if (K.data.settings.studioSort !== false) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
          if (!list.length) return;
          bar.hidden = false; ST.dirty = true;
          for (let i = 0; i < list.length; i++) { line.textContent = `Uploading ${i + 1} of ${list.length}: ${list[i].name}`; try { await ST.upload(`/series/${id}/files?role=page&chapter=${c.id}`, list[i], p => { bar.value = (i + p) / list.length; }); } catch (e) { failed.push(`${list[i].name}: ${e.message}`); } }
          ST.dirty = false; bar.hidden = true;
          toast(failed.length ? `${list.length - failed.length} uploaded, ${failed.length} didn't` : `${list.length} ${list.length === 1 ? 'page' : 'pages'} uploaded`);
          if (failed.length) { line.className = 'err'; line.textContent = 'Not uploaded: ' + failed.join(' · ') + '. The pages already there are safe.'; } else again();
        } });
        return el('div.panel.glass', el('h2', { text: `Chapter ${c.number}${c.title ? ': ' + c.title : ''}` }), el('p.muted.fine', { text: `${files.length} ${files.length === 1 ? 'page' : 'pages'}` }), release(c, files.length),
          files.length ? el('div.pages', files.slice(0, 300).map((f, i) => el('div', ST.img(f.id, 'Page ' + (i + 1)), edit ? el('span.pg-tools', i ? tool('back', `Move page ${i + 1} earlier`, () => post(`/series/${id}/files/${f.id}/move`, { by: -1 })) : null, removeTool(f, i), i < files.length - 1 ? tool('next', `Move page ${i + 1} later`, () => post(`/series/${id}/files/${f.id}/move`, { by: 1 })) : null) : null))) : null, 
          edit ? [pick, el('div.row', el('button.btn', { type: 'button', onclick: () => pick.click() }, 'Add pages'), files.length ? sure('Remove all pages', async () => { const r = await post(`/series/${id}/chapters/${c.id}/clear`); toast(`${r.removed} ${r.removed === 1 ? 'page' : 'pages'} removed`); again(); }) : null), el('p.muted.fine', { text: 'Pages go in by file name (1, 2, 3…). Up to 10 MB each.' }), bar, line] : null);
      }) : el('div.panel.glass.empty', el('h2', { text: 'No chapters yet' }), el('p.muted', { text: 'Add one, then add its pages.' })),
      edit ? el('div.panel.glass.s6', el('h2', { text: 'Add a chapter' }), form([field('Number', no), field('Title', ti, 'Optional.')], async () => { await post(`/series/${id}/chapters`, { number: no.value, title: ti.value }); ST.dirty = false; again(); return 'Added'; }, 'Add chapter')) : null);
    }
    // the rights a work needs before it can be approved: added by its creator, then checked by someone on the team
    function needed() {
      const st = k => { const rs = d.rights.filter(r => r.right_kind === k && r.state !== 'revoked'); return rs.some(r => r.state === 'disputed') ? 'disputed' : !d.missingRights.includes(k) ? 'documented' : rs.length ? 'claimed' : null; };
      const list = ST.me.required, todo = list.filter(k => !st(k)), wait = list.filter(k => st(k) === 'claimed'), mayCheck = team && ST.me.staff?.rights && (!isOwn || ST.me.staff.lead);
      const own = el('input', { type: 'checkbox' }), how = val('I made it myself', { maxLength: 1000, 'aria-label': 'How you hold them' });
      const WHAT = { ownership: 'It\'s yours', publishing: 'Koru may publish it', distribution: 'Koru may send it to readers', hosting: 'Koru may keep the files', display: 'Koru may show it in the app' };
      return el('div.panel.glass', el('h2', { text: 'Needed before approval' }), el('p.muted.fine', { text: todo.length ? 'Add each one, then someone on the Koru team checks it.' : wait.length ? 'All added. Someone on the Koru team still has to check them. No file or document is needed.' : 'All of them are checked.' }),
        el('ul.list', list.map(k => el('li', el('div.grow', el('b', { text: cap(k) }), el('span.muted.fine', { text: WHAT[k] || '' })), tag(st(k) ? ST.RSTATE[st(k)] : ['Not added', 'bad'])))),
        d.mine && todo.length ? form([field('How you hold them', how), el('label.c', own, `I hold these rights and agree to them being on record: ${todo.join(', ')}.`)], async () => { if (!own.checked) throw new Error('tick the box first.'); for (const k of todo) await post(`/series/${id}/rights`, { right_kind: k, holder: ST.me.profile?.pen_name || ST.me.user.name, basis: how.value, territory: 'worldwide' }); ST.dirty = false; again(); return 'Added'; }, todo.length === 1 ? 'Add it' : `Add these ${todo.length}`) : null,
        mayCheck && wait.length ? el('div.row', link('#/staff/rights', 'Check them now (Team, Rights)', '.btn.primary')) : null);
    }
    function rights() {
      const k = select(ST.me.rights.map(r => [r, cap(r)]), 'ownership'), h = val(ST.me.profile?.pen_name, { maxLength: 120 }), b = area('', { maxLength: 1000 }), t = val('worldwide', { maxLength: 120 }), a = el('input.txt', { type: 'date' }), z = el('input.txt', { type: 'date' }), x = el('input', { type: 'checkbox' });
      const ms = i => i.value ? new Date(i.value + 'T00:00').getTime() : null;
      return el('div.panels',
        needed(),
        el('div.panel.glass', el('h2', { text: 'Rights on record' }), d.rights.length ? el('ul.list', d.rights.map(r => el('li', el('div.grow', el('b', { text: cap(r.right_kind) + (r.exclusive ? ' (exclusive)' : '') }), el('span.muted.fine', { text: [r.holder, r.territory, r.language === 'all' ? null : r.language, r.starts ? 'from ' + when(r.starts) : null, r.ends ? 'until ' + when(r.ends) : null, r.basis].filter(Boolean).join(' · ') }), r.evidence ? el('span.muted.fine', { text: ' Checked: ' + r.evidence }) : null), tag(ST.RSTATE[r.state], r.state), d.mine && r.status !== 'revoked' ? sure('Withdraw', async () => { await post(`/rights/${r.id}/withdraw`); again(); }, '') : null))) : el('p.muted', { text: 'Nothing yet. Start with ownership: who made this and who owns it.' })),
        d.mine ? el('div.panel.glass.s8', el('h2', { text: 'Add a right' }), el('p.muted.fine', { text: 'You keep what you own. This records who holds each right. Koru\'s rights team checks it; it isn\'t a contract.' }),
          form([field('Right', k), field('Held by', h), field('How', b, 'For example: I drew and wrote it myself.'), field('Where', t), field('From', a, 'Optional.'), field('Until', z, 'Optional.'), el('label.c', x, 'Exclusive')],
            async () => { await post(`/series/${id}/rights`, { right_kind: k.value, holder: h.value, basis: b.value, territory: t.value, starts: ms(a), ends: ms(z), exclusive: x.checked }); ST.dirty = false; again(); return 'Added'; }, 'Add right')) : null);
    }
    function submit() {
      const pt = area(sub?.status === 'changes' ? sub.pitch : '', { maxLength: 4000 }), decl = el('input', { type: 'checkbox' });
      const hist = el('div', el('p.muted', { text: 'Loading the history…' }));
      if (sub) get('/submissions/' + sub.id).then(r => hist.replaceChildren(el('ul.list', r.events.map(e => el('li', el('div.grow', el('b', { text: ST.STATUS[e.to_status]?.[0] || e.to_status }), el('span.muted.fine', { text: e.who + (e.note ? ': ' + e.note : '') })), el('span.muted.fine', { text: when(e.at) }))))), e => hist.replaceChildren(el('p.err', { text: e.message })));
      const has = { cover: d.files.some(f => f.role === 'cover'), syn: !!s.synopsis, ch: d.chapters.length > 0, pg: d.chapters.length > 0 && d.chapters.every(c => c.pages > 0), own: d.rights.some(r => r.right_kind === 'ownership' && r.status !== 'revoked') };
      const can = d.mine && (!sub || ['changes', 'withdrawn', 'declined', 'accepted'].includes(sub.status));
      return el('div.panels',
        el('div.panel.glass.s6', el('h2', { text: 'Ready?' }), el('ul.list', [['A cover', has.cover], ['A synopsis', has.syn], ['At least one chapter', has.ch], ['Pages in every chapter', has.pg], ['An ownership record', has.own]].map(([t, y]) => el('li', el('span.grow', { text: t }), tag(y ? ['Done', 'ok'] : ['Missing', 'warn']))))),
        el('div.panel.glass.s6', el('h2', { text: 'Where it is' }), pubState ? el('p', tag(ST.PUB[pubState]), ' ', pub.reason ? el('span.muted.fine', { text: pub.reason }) : null) : null, sub ? [tag(ST.STATUS[sub.status]), hist, d.mine && ['submitted', 'in_review', 'changes'].includes(sub.status) ? sure('Withdraw submission', async () => { await post(`/submissions/${sub.id}/withdraw`); again(); }) : null] : el('p.muted', { text: 'Private draft. Nobody but you can see it.' })),
        can ? el('div.panel.glass.s8', el('h2', { text: sub?.status === 'changes' ? 'Send it again' : 'Submit for review' }), el('p.muted.fine', { text: 'Approval isn\'t publication: a publisher puts approved work in the catalogue, where every Koru reader can see it. Publishing is free and unpaid, and the work stays yours. To publish new chapters, add them and submit again.' }),
          form([field('Note to the reviewers', pt), el('label.c', decl, 'I made this work or have the right to submit it, and the rights I recorded are true.')],
            async () => { if (!decl.checked) throw new Error('tick the declaration first.'); if (!has.cover || !has.syn || !has.pg) throw new Error('finish the checklist first.'); await post(`/series/${id}/submit`, { track: 'independent', pitch: pt.value }); ST.dirty = false; again(); return 'Submitted'; }, 'Submit')) : null);
    }
  };

  P.submissions = async () => {
    const { series } = await get('/series'), list = series.filter(s => s.submission);
    return [head('Submissions', 'Works you\'ve sent for review.'), list.length ? el('div.panel.glass', el('ul.list', list.map(s => el('li', el('a.grow', { href: `#/works/${s.id}/submit`, text: s.title }), tag(ST.STATUS[s.submission]))))) : el('div.panel.glass.empty', el('h2', { text: 'Nothing submitted' }), el('p.muted', { text: 'Open a work and use its Submission tab.' }), link('#/works', 'My works'))];
  };

  P.rights = async () => {
    const [{ series }, { contracts, notice }] = await Promise.all([get('/series'), get('/contracts?mine=1')]);
    return [head('Rights and licensing', 'Who holds what, and contract drafts shared with you.'),
      el('div.panels', el('div.panel.glass.s6', el('h2', { text: 'Rights by work' }), series.length ? el('ul.list', series.map(s => el('li', el('a.grow', { href: `#/works/${s.id}/rights`, text: s.title })))) : el('p.muted', { text: 'No works yet.' })),
        el('div.panel.glass.s6', el('h2', { text: 'Contract drafts' }), el('p.note.draft', { text: notice }), contracts.length ? el('ul.list', contracts.map(c => el('li', el('a.grow', { href: '#/contracts/' + c.id, text: c.title }), tag(null, c.status)))) : el('p.muted', { text: 'Nothing has been shared with you.' })))];
  };
  P.contract = async (id, team = false) => {
    const { contract: c, versions, notice } = await get('/contracts/' + id + (team ? '' : '?mine=1')), v = versions[0], legal = team && ST.me.staff.legal;
    const label = k => cap(k.replace(/_/g, ' '));
    return [head(c.title, `${cap(c.kind)} · version ${v.version} · ${c.status}`, link(team ? '#/staff/contracts' : '#/rights', 'Back')), el('p.note.draft', { text: notice }),
      el('div.panels', el('div.panel.glass', Object.keys(v.fields).length ? el('dl.kv', Object.entries(v.fields).flatMap(([k, t]) => [el('dt', { text: label(k) }), el('dd', { text: t })])) : el('p.muted', { text: 'No terms filled in.' })),
        legal ? ST.staffContract(c, v, versions) : null)];
  };

  P.profile = async () => {
    if (ST.me.profile?.chat) await ST.chat.sync();
    const p = ST.me.profile || {}, isNew = !ST.me.profile, from = p.chat ? 'Locked: it comes from your chat profile. Change it in Koru Reader (Chat, your profile), or press Stop following above to write it here.' : '';
    const pen = val(p.pen_name || (ST.me.workspaces?.team ? '' : ST.me.user.name), { maxLength: 60, readOnly: !!from }), bio = area(p.bio, { maxLength: 1500, readOnly: !!from, ...(from ? { placeholder: 'Comes from your chat profile', title: 'Comes from your chat profile' } : {}) }), links = area((p.links || []).join('\n'), { placeholder: 'https://…' }), lang = val(p.languages, { maxLength: 100 });
    const fm = ST.formatPicker(p.formats || [], true), adult = el('input', { type: 'checkbox' });
    return [head('Creator profile', isNew ? 'This is the same Koru account as the Reader. Studio can\'t see your library, history or chats.' : `Creator since ${when(p.created)}.`),
      isNew || !p.shown ? null : el('div.panel.glass.s8', await ST.shownPanel(p)),
      isNew || !ST.verifyPanel ? null : await ST.verifyPanel(),
      el('div.panel.glass.s8', form([field('Pen name', pen, from), field('About you', bio, from), field('Links', links, 'One per line, starting with https://. Up to 6.'), field('Languages', lang), el('div.f', el('span', { text: 'What you make' }), fm, el('small', { text: 'Pick as many as you like, and add your own.' })),
        isNew ? el('p.muted.fine', 'Koru\'s ', el('a', { href: ST.SITE + 'terms.html', target: '_blank', rel: 'noopener', text: 'terms' }), ' and ', el('a', { href: ST.SITE + 'privacy.html', target: '_blank', rel: 'noopener', text: 'privacy page' }), ' apply.') : null,
        isNew ? el('label.c', adult, el('span', 'I\'m 18 or over. ', el('span.muted', { text: 'Ages 15 to 17 need a verified guardian, and that system isn\'t open yet.' }))) : null],
      async () => { const r = await post('/profile', { pen_name: pen.value, bio: bio.value, links: links.value.split('\n').map(x => x.trim()).filter(Boolean), languages: lang.value, formats: fm.value, adult: adult.checked }); ST.me.profile = r.profile; if (isNew) { ST.dirty = false; location.hash = '#/works'; } return 'Saved'; }, isNew ? 'Make my profile' : 'Save profile'))];
  };
})();
