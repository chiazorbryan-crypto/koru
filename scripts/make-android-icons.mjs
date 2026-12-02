// One Android app icon per Koru theme (the looks in web/js/theme.js), drawn the same way as the themed
// desktop icon (theme.js iconSvg): the background fade and three glows, and the fox's lines from white into the
// accent blend. Android can only switch between icons built into the app, so the phone picks the closest one
// (KoruIcons.java, android.js).   node scripts/make-android-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const res = path.join(root, 'android', 'app', 'src', 'main', 'res');

// the looks, straight from theme.js
const K = { data: { settings: {} } };
vm.runInNewContext(fs.readFileSync(path.join(root, 'web', 'js', 'theme.js'), 'utf8'), { K, window: {}, document: { documentElement: { style: {}, classList: { toggle() {} }, dataset: {} }, getElementById: () => null, querySelector: () => null, addEventListener() {} }, addEventListener() {}, MutationObserver: class { observe() {} }, setTimeout, clearTimeout, structuredClone, console });
export const ICONS = K.theme.PRESETS.map(p => ({ id: p.name.toLowerCase().replace(/[^a-z]+/g, ''), name: p.name, c: p.theme.colors }));

const argb = ([hex, a = 100]) => '#' + Math.round(Math.max(0, Math.min(100, a)) / 100 * 255).toString(16).padStart(2, '0').toUpperCase() + hex.replace('#', '').toUpperCase();
const op = ([hex, a]) => [hex, Math.max(15, a)];
const glow = (c, x, y, r) => `    <path android:pathData="M0,0 H256 V256 H0 Z">
        <aapt:attr name="android:fillColor"><gradient android:type="radial" android:centerX="${x}" android:centerY="${y}" android:gradientRadius="${r}">
            <item android:offset="0" android:color="${argb(op(c))}"/><item android:offset="1" android:color="${argb([c[0], 0])}"/></gradient></aapt:attr>
    </path>`;
const background = c => `<?xml version="1.0" encoding="utf-8"?>
<!-- Made by scripts/make-android-icons.mjs from a Koru look in web/js/theme.js. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt"
    android:width="108dp" android:height="108dp" android:viewportWidth="256" android:viewportHeight="256">
    <path android:pathData="M0,0 H256 V256 H0 Z">
        <aapt:attr name="android:fillColor"><gradient android:type="linear" android:startX="0" android:startY="0" android:endX="256" android:endY="256">
            <item android:offset="0" android:color="${argb([c.bg2[0], 100])}"/><item android:offset="1" android:color="${argb([c.bg[0], 100])}"/></gradient></aapt:attr>
    </path>
${glow(c.glow1, 51, 38, 179)}
${glow(c.glow2, 230, 243, 179)}
${glow(c.glow3, 218, 26, 128)}
</vector>
`;
// the fox: the existing foreground with its line colour (white into a light blue) changed to white into the accent blend
const fg = fs.readFileSync(path.join(res, 'drawable', 'ic_launcher_foreground.xml'), 'utf8');
const ends = [...new Set([...fg.matchAll(/android:offset="1" android:color="(#[0-9A-Fa-f]{8})"/g)].map(m => m[1]))];
if (ends.length !== 1) throw new Error('The foreground has ' + ends.length + ' line colours; expected one.');
const foreground = c => fg.replace('<!-- Generated from', '<!-- Made by scripts/make-android-icons.mjs; the lines from').split(ends[0]).join(argb([c.accent2[0], 100]));
const adaptive = id => `<?xml version="1.0" encoding="utf-8"?>
<!-- Made by scripts/make-android-icons.mjs. -->
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_look_${id}_bg"/>
    <foreground android:drawable="@drawable/ic_look_${id}_fg"/>
    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const { id, c } of ICONS.slice(1)) {   // the first look (Liquid glass) keeps Koru's own icon
    fs.writeFileSync(path.join(res, 'drawable', `ic_look_${id}_bg.xml`), background(c));
    fs.writeFileSync(path.join(res, 'drawable', `ic_look_${id}_fg.xml`), foreground(c));
    fs.writeFileSync(path.join(res, 'mipmap-anydpi-v26', `ic_look_${id}.xml`), adaptive(id));
  }
  console.log(ICONS.slice(1).map(i => i.id).join(' '));
}
