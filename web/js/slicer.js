// Koru page slicer (runs in a background worker). Decodes a page file and draws it straight into the
// reader's slice canvases from here, so the main thread never touches the big pictures.
'use strict';
const pics = new Map(), canv = new Map(), stopped = new Set();
onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'decode') {
      const b = await createImageBitmap(m.blob);
      pics.set(m.id, b);
      // tiny colour strip of the whole page for the ambient light (16 px wide, keeps the page's shape)
      const ch = Math.max(1, Math.min(1024, Math.round(m.cw * b.height / b.width)));
      const small = await createImageBitmap(b, { resizeWidth: m.cw, resizeHeight: ch, resizeQuality: 'medium' });
      const oc = new OffscreenCanvas(m.cw, ch), cx = oc.getContext('2d', { willReadFrequently: true });
      cx.drawImage(small, 0, 0); small.close();
      const d = cx.getImageData(0, 0, m.cw, ch).data.buffer;
      postMessage({ type: 'size', id: m.id, w: b.width, h: b.height, amb: { w: m.cw, h: ch, d } }, [d]);
    } else if (m.type === 'draw') {
      const b = pics.get(m.id);
      if (!b) { postMessage({ type: 'drawn', id: m.id }); return; }
      pics.delete(m.id);
      m.canvases.forEach((oc, k) => {
        const y = k * m.slice;
        oc.getContext('2d', { alpha: false }).drawImage(b, 0, y, oc.width, oc.height, 0, 0, oc.width, oc.height);
      });
      b.close();
      canv.set(m.id, m.canvases);
      postMessage({ type: 'drawn', id: m.id });
    } else if (m.type === 'tiles') {
      // Phones: the page cut into ready-made pieces at the size of the screen (never bigger than it can show), one at
      // a time, so only one full-size picture is ever in memory.
      const b = await createImageBitmap(m.blob);
      try {
        const w = Math.min(b.width, m.width), k = w / b.width, cut = Math.max(64, Math.round(m.slice / k));
        postMessage({ type: 'size', id: m.id, step: true, w: b.width, h: b.height });
        const count = Math.ceil(b.height / cut), first = Math.max(0, Math.min(count - 1, Math.floor((m.from || 0) * b.height / cut)));
        const order = [...Array(count - first).keys()].map(n => n + first).concat([...Array(first).keys()].reverse());   // from what's on screen down, then back up
        for (const n of order) {
          const y = n * cut;
          if (stopped.has(m.id)) break;
          const sh = Math.min(cut + m.over, b.height - y);
          const t = await createImageBitmap(b, 0, y, b.width, sh, k < 1 ? { resizeWidth: w, resizeHeight: Math.max(1, Math.round(sh * k)), resizeQuality: 'medium' } : undefined);
          postMessage({ type: 'tile', id: m.id, step: true, n, y, sh, H: b.height, bitmap: t }, [t]);
          await new Promise(r => setTimeout(r));   // a stop can get in between pieces
        }
      } finally { b.close(); stopped.delete(m.id); }
      postMessage({ type: 'drawn', id: m.id });
    } else if (m.type === 'stop') {
      stopped.add(m.id); setTimeout(() => stopped.delete(m.id), 20000);
    } else if (m.type === 'thumb') {
      const src = await createImageBitmap(m.blob);
      const w = Math.min(m.w, src.width), h = Math.max(1, Math.round(src.height * w / src.width));
      const oc = new OffscreenCanvas(w, h), c = oc.getContext('2d');
      c.imageSmoothingQuality = 'high';
      c.drawImage(src, 0, 0, w, h);
      src.close();
      const blob = await oc.convertToBlob({ type: 'image/webp', quality: 0.86 });
      postMessage({ type: 'thumb', id: m.id, blob });
    } else if (m.type === 'free') {
      pics.get(m.id)?.close(); pics.delete(m.id);
      for (const oc of canv.get(m.id) || []) { oc.width = 0; oc.height = 0; }
      canv.delete(m.id);
    }
  } catch (e) { postMessage({ type: 'error', id: m.id, error: String(e && e.message || e) }); }
};
