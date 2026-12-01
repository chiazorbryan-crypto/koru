// The Reader keeps settings through its app; Studio keeps its own in its window's storage (in its app and in a browser).
// Nothing from the Reader's library is loaded here. Only settings (your look and Studio's own options) exist.
'use strict';
(function () {
  const KEY = 'koru-studio-settings';
  K.info = { platform: 'studio' };
  K.api.load = async k => { if (k !== 'settings') return {}; try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  K.api.save = async (k, v) => { if (k !== 'settings') return; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { throw new Error('This browser won\'t keep settings.'); } };
  K.api.get = async () => ({});
  // the window and taskbar icon in your theme's colours; nothing to do in a browser
  K.api.post = async (p, b) => { if (p === '/k/window-icon' && location.protocol === 'korustudio:') await fetch(p, { method: 'POST', body: JSON.stringify(b) }); return {}; };
  try { K.data.settings = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { K.data.settings = {}; }   // before the theme is painted
  // the same segmented control as the Reader (views.js)
  K.segmented = function (options, value, onChange) {
    const seg = K.el('div.seg'), knob = K.el('i.knob'); seg.append(knob);
    const place = () => { const on = seg.querySelector('button.on'); if (on) { knob.style.left = on.offsetLeft + 'px'; knob.style.width = on.offsetWidth + 'px'; } };
    for (const [v, label, ic] of options) seg.append(K.el('button' + (v === value ? '.on' : ''), { type: 'button', 'aria-pressed': String(v === value), onclick: e => {
      seg.querySelectorAll('button').forEach(b => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); });
      e.currentTarget.classList.add('on'); e.currentTarget.setAttribute('aria-pressed', 'true'); place(); onChange(v);
    } }, ic ? K.icon(ic) : null, label));
    requestAnimationFrame(() => requestAnimationFrame(place)); new ResizeObserver(place).observe(seg);
    return seg;
  };
})();
