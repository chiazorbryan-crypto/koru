// Studio's icon in your theme's colours: the window and taskbar, and Studio's own shortcuts and pins (as Koru Reader does).
// The page makes the picture; it's kept as an .ico in Studio's data folder. Only shortcuts that open this Koru Studio.exe are touched.
import { app, nativeImage, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export function pngToIco(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e); head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(png.length, e + 8); head.writeUInt32LE(offset, e + 12); offset += png.length;
  });
  return Buffer.concat([head, ...images.map(x => x.png)]);
}
function linksIn(dir, depth, out = []) {
  let items = []; try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const it of items) {
    const p = path.join(dir, it.name);
    if (it.isDirectory() && depth > 0) linksIn(p, depth - 1, out);
    else if (it.isFile() && it.name.toLowerCase().endsWith('.lnk')) { try { if ((shell.readShortcutLink(p).target || '').toLowerCase() === process.execPath.toLowerCase()) out.push(p); } catch {} }
  }
  return out;
}
export function createIcon({ win, aumid, shortcuts }) {
  const dir = path.join(app.getPath('userData'), 'icons'); let timer = null;
  const pin = file => { try { win()?.setAppDetails({ appId: aumid, appIconPath: file, appIconIndex: 0, relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: 'Koru Studio' }); } catch {} };
  function save(img) {
    const ico = pngToIco([256, 64, 48, 32, 24, 16].map(size => ({ size, png: img.resize({ width: size, height: size, quality: 'best' }).toPNG() }))), file = path.join(dir, `studio-${crypto.createHash('sha1').update(ico).digest('hex').slice(0, 10)}.ico`);
    fs.mkdirSync(dir, { recursive: true }); if (!fs.existsSync(file)) fs.writeFileSync(file, ico);   // a new name per theme, so Windows doesn't show an old cached icon
    return file;
  }
  function links(file) {
    const data = app.getPath('appData'), pinned = path.join(data, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned'), all = new Set([path.join(app.getPath('desktop'), 'Koru Studio.lnk'), path.join(data, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Koru Studio.lnk'), ...linksIn(path.join(pinned, 'TaskBar'), 0), ...linksIn(path.join(pinned, 'ImplicitAppShortcuts'), 2), ...linksIn(path.join(pinned, 'StartMenu'), 0)]);
    let changed = 0, failed = 0;
    for (const l of all) { if (!fs.existsSync(l)) continue; try { const cur = shell.readShortcutLink(l); if ((cur.target || '').toLowerCase() !== process.execPath.toLowerCase() || cur.icon === file) continue; shell.writeShortcutLink(l, 'update', { icon: file, iconIndex: 0 }) ? changed++ : failed++; } catch { failed++; } }
    if (!failed) for (const f of fs.readdirSync(dir)) if (/^studio-[0-9a-f]+\.ico$/.test(f) && path.join(dir, f) !== file) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }   // nothing points at it any more
    if (changed) { try { spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'ie4uinit.exe'), ['-show'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch {} }   // Windows redraws its icons
  }
  // the icon from last time, so the taskbar button is right from the start: Windows keeps the picture it first drew
  const last = () => { try { return fs.readdirSync(dir).filter(f => /^studio-[0-9a-f]+\.ico$/.test(f)).map(f => path.join(dir, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || null; } catch { return null; } };
  // png: what the page drew. true when it was a real picture
  const set = png => {
    if (typeof png !== 'string' || !png.startsWith('data:image/png;base64,') || png.length > 3e6) return false;
    const img = nativeImage.createFromDataURL(png); if (img.isEmpty()) return false;
    win()?.setIcon(img);
    if (shortcuts) { clearTimeout(timer); timer = setTimeout(() => { try { const f = save(img); fs.utimesSync(f, new Date(), new Date()); pin(f); links(f); win()?.setIcon(f); } catch {} }, 1500); }
    return true;
  };
  return { set, last: () => shortcuts ? last() : null, start: () => { const f = shortcuts && last(); if (f) pin(f); } };
}
