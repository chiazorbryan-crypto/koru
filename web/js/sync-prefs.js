// The parts of Settings that follow you between devices (used by sync.js): your look, saved looks, and the sources
// you added or removed. Each one can be turned off on this device (settings.syncLook / settings.syncSources).
// Layout (sidebar side and style, Liquid glass on or off), the wallpaper picture and everything else in Settings
// stay on each device. The newest change wins; a change made before this existed has no time, so it never
// replaces anything on another device.
'use strict';
(function () {
  const S = () => K.data.settings;
  const LAYOUT = K.theme.DEVICE_KEYS;   // layout, sizes and motion: they suit one screen, so they stay here
  const clone = v => JSON.parse(JSON.stringify(v));
  const lookOn = () => S().syncLook !== false, srcOn = () => S().syncSources !== false;
  const HOST = /^(?=.{3,200}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/i, IP = /^(localhost|\d+\.\d+\.\d+\.\d+)$/i;
  const okHost = h => typeof h === 'string' && HOST.test(h) && !IP.test(h);
  // only values a look can really have: known names, right types, colours as [#hex, 0-100]
  function cleanTheme(t) {
    if (!t || typeof t !== 'object') return null;
    const base = K.theme.BASE, out = {};
    for (const [k, v] of Object.entries(t)) {
      if (LAYOUT.includes(k) || k === 'colors' || !(k in base) || typeof v !== typeof base[k]) continue;
      if (typeof v === 'string' ? v.length > 200 : typeof v === 'number' ? !Number.isFinite(v) : typeof v !== 'boolean') continue;
      out[k] = v;
    }
    out.colors = {};
    for (const [k, c] of Object.entries(t.colors || {})) if (k in base.colors && Array.isArray(c) && /^#[0-9a-f]{3,8}$/i.test(c[0]) && Number.isFinite(c[1])) out.colors[k] = [c[0], c[1]];
    return out;
  }
  const own = t => { const o = clone(t); for (const k of LAYOUT) delete o[k]; return o; };

  // what this device sends
  function collect() {
    const s = S(), p = {};
    if (lookOn()) p.look = { at: s.themeAt || 0, theme: own(s.theme || {}), looks: clone(K.theme.myLooks()), looksGone: s.looksGone || {} };
    if (srcOn()) p.sources = { custom: clone(s.customSources || []), gone: s.srcGone || {}, hidden: hiddenMap() };
    return p;
  }
  // built-in sources: id -> [removed?, when]. Removed before times were kept counts as 1 (older than any real change).
  function hiddenMap() {
    const s = S(), at = s.hiddenAt || {}, o = {};
    for (const id of Object.keys(at)) o[id] = [(s.hiddenSources || []).includes(id), at[id]];
    for (const id of s.hiddenSources || []) if (!o[id]) o[id] = [true, 1];
    return o;
  }

  // what another device sent; true when something changed here
  function merge(p) {
    let changed = false;
    if (p?.look && lookOn()) changed = mergeLook(p.look) || changed;
    if (p?.sources && srcOn()) changed = mergeSources(p.sources) || changed;
    return changed;
  }
  function mergeLook(l) {
    const s = S(); let changed = false;
    if ((l.at || 0) > (s.themeAt || 0)) {
      const t = cleanTheme(l.theme);
      if (t) { K.theme.setSynced(t, l.at); changed = true; }
    }
    const gone = s.looksGone ||= {};
    for (const [n, at] of Object.entries(l.looksGone || {})) if (Number(at) > (gone[n] || 0)) { gone[n] = Number(at); changed = true; }
    const by = new Map(K.theme.myLooks().map(x => [x.name, x]));
    for (const x of Array.isArray(l.looks) ? l.looks.slice(0, 60) : []) {
      if (!x || typeof x.name !== 'string' || !x.name || x.name.length > 40) continue;
      const cur = by.get(x.name);
      if (cur && (cur.at || 0) >= (x.at || 0)) continue;
      const t = cleanTheme(x.theme); if (!t) continue;
      by.set(x.name, { name: x.name, theme: t, at: Number(x.at) || 0 }); changed = true;
    }
    const kept = [...by.values()].filter(x => !((gone[x.name] || 0) >= (x.at || 0) && gone[x.name]));
    if (changed) s.looks = kept.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 30);
    const cutoff = Date.now() - 120 * 864e5;
    for (const n of Object.keys(gone)) if (gone[n] < cutoff) delete gone[n];
    return changed;
  }
  function mergeSources(o) {
    const s = S(); let changed = false;
    const gone = s.srcGone ||= {};
    for (const [id, at] of Object.entries(o.gone || {})) if (Number(at) > (gone[id] || 0)) { gone[id] = Number(at); changed = true; }
    const dropped = (s.customSources || []).filter(c => (gone[c.id] || 0) && gone[c.id] >= (c.at || 0));
    for (const c of dropped) { K.customSources.removeSynced(c.id); changed = true; }
    for (const c of Array.isArray(o.custom) ? o.custom.slice(0, 200) : []) {
      const ok = K.customSources.cleanSource(c);
      if (!ok || (s.customSources || []).some(x => x.id === ok.id)) continue;
      if (gone[ok.id] && gone[ok.id] >= ok.at) continue;
      K.customSources.addSynced(ok); changed = true;
    }
    const at = s.hiddenAt ||= {};
    for (const [id, v] of Object.entries(o.hidden || {})) {
      if (!Array.isArray(v) || !/^[a-z0-9-]{2,30}$/.test(id)) continue;
      const mineAt = at[id] ?? ((s.hiddenSources || []).includes(id) ? 1 : 0);
      if (!(v[1] > mineAt)) continue;
      at[id] = v[1]; K.customSources.setHiddenSynced(id, !!v[0]); changed = true;
    }
    return changed;
  }

  // the two switches, for the account and sync cards
  function toggles() {
    const tg = (k, label, sub) => K.el('label.acct-tgl', K.el('input', { type: 'checkbox', checked: S()[k] !== false, onchange: e => { S()[k] = e.target.checked; K.save('settings'); if (e.target.checked) K.sync?.now(true).catch(() => {}); } }),
      K.el('span', label, K.el('small.muted', { text: ' ' + sub })));
    return [tg('syncLook', 'Sync my look and saved looks on this device', '(not the sidebar, sizes, wallpaper or Liquid glass)'), tg('syncSources', 'Sync the sources I add or remove on this device', '')];
  }
  K.syncPrefs = { collect, merge, toggles, cleanTheme };
})();
