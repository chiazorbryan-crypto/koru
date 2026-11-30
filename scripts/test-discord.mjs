// Tests for the Discord status against a pretend Discord (a local pipe); the real Discord is never touched.   node scripts/test-discord.mjs
import net from 'node:net';
import { createDiscord, activity } from '../electron/discord.js';
const results = [], ok = (n, c, x = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms)), PIPE = `\\\\?\\pipe\\koru-discord-test-${process.pid}`;
const until = async f => { for (let i = 0; i < 60 && !f(); i++) await sleep(50); return f(); };
const frame = (op, o) => { const b = Buffer.from(JSON.stringify(o)), h = Buffer.alloc(8); h.writeInt32LE(op, 0); h.writeInt32LE(b.length, 4); return Buffer.concat([h, b]); };
const got = []; let client = null;
const server = net.createServer(s => {
  client = s; let buf = Buffer.alloc(0); s.on('error', () => {});
  s.on('data', d => { buf = Buffer.concat([buf, d]); while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) { const op = buf.readInt32LE(0), len = buf.readInt32LE(4), j = JSON.parse(buf.subarray(8, 8 + len)); buf = buf.subarray(8 + len); got.push({ op, j, at: Date.now() }); if (op === 0) { const r = frame(1, { cmd: 'DISPATCH', evt: 'READY', data: {} }); s.write(r.subarray(0, 5)); setTimeout(() => s.write(r.subarray(5)), 30); } } });
});
await new Promise(r => server.listen(PIPE, r));
const sets = () => got.filter(x => x.j.cmd === 'SET_ACTIVITY');

const a = activity({ details: 'Night Tide', state: 'Chapter 4 · page 3 of 20', image: 'https://x.example/c.jpg', start: 1000, evil: 'x' });
ok('the title, the chapter, the cover, the time and the button', a.details === 'Night Tide' && a.state === 'Chapter 4 · page 3 of 20' && a.assets.large_image === 'https://x.example/c.jpg' && a.timestamps.start === 1000 && a.buttons[0].label === 'Get Koru' && !('evil' in a), a);
ok('nothing to show: nothing', activity(null) === null && activity({}) === null && activity('x') === null && activity({ details: '  ' }) === null);
ok('long and one-letter names fit Discord\'s limits', activity({ details: 'x'.repeat(300) }).details.length === 128 && activity({ details: 'X' }).details.length === 2);
ok('only https pictures; others become Koru\'s own', activity({ details: 'ab', image: 'http://127.0.0.1/x' }).assets.large_image.endsWith('/build/icon.png') && activity({ details: 'ab', image: 'javascript:1' }).assets.large_image.endsWith('/build/icon.png') && !activity({ details: 'ab', button: false }).buttons);
const none = createDiscord('', { pipes: [PIPE] }); none.set({ details: 'ab' }); await sleep(200);
ok('not set up: never connects, and says so', got.length === 0 && none.state().setUp === false && /isn't registered/.test(none.state().why));
const gone = createDiscord('1', { pipes: [PIPE + '-none'], retry: 99999 }); gone.set({ details: 'ab' }); await until(() => gone.state().why);
ok('Discord not open: says so and nothing breaks', /isn't open/.test(gone.state().why), gone.state()); gone.stop();
const d = createDiscord('12345', { pipes: [PIPE + '-none', PIPE], gap: 400, retry: 300 });
ok('off: it doesn\'t connect', got.length === 0 && !d.state().connected);
d.set({ details: 'Night Tide', state: 'Chapter 4' }); await until(() => sets().length === 1);
ok('finds the open Discord, says hello with Koru\'s id, then shows it', got[0].op === 0 && got[0].j.client_id === '12345' && sets()[0].j.args.activity.details === 'Night Tide' && sets()[0].j.args.pid === process.pid && d.state().showing, got);
d.set({ details: 'Night Tide', state: 'Chapter 4' }); await sleep(600); ok('the same thing isn\'t sent twice', sets().length === 1);
for (let i = 1; i <= 8; i++) d.set({ details: 'Night Tide', state: 'Page ' + i }); await sleep(900);
ok('quick changes are joined, and the last one wins', sets().length <= 3 && sets().at(-1).j.args.activity.state === 'Page 8', sets().map(x => x.j.args.activity?.state));
client.write(frame(3, { hi: 1 })); await until(() => got.some(x => x.op === 4)); ok('answers Discord\'s check', got.some(x => x.op === 4 && x.j.hi === 1));
d.set(null); await sleep(150); ok('turned off: cleared at once', sets().at(-1).j.args.activity === undefined && !d.state().showing);
d.set({ details: 'Paper City' }); await sleep(600); const n0 = got.filter(x => x.op === 0).length; client.destroy(); await until(() => got.filter(x => x.op === 0).length > n0 && d.state().showing);
ok('Discord restarted: it comes back by itself', got.filter(x => x.op === 0).length === n0 + 1 && d.state().connected, d.state());
client.write(frame(2, { code: 4000, message: 'Invalid Client ID' })); await until(() => /Invalid/.test(d.state().why)); ok('a refusal is shown', /Invalid Client ID/.test(d.state().why), d.state());
d.stop(); server.close();
const g = results.filter(Boolean).length; console.log(`\n${g}/${results.length} passed`); process.exit(g === results.length ? 0 : 1);
