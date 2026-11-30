// Opens Koru Studio on this computer:  node studio/serve.mjs [port]   ->  http://127.0.0.1:8795
// /reader/ is the Reader's web folder, so Studio always has the Reader's current styles and themes.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const STUDIO = path.dirname(fileURLToPath(import.meta.url)), READER = path.resolve(STUDIO, '../web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
export function serve(port) {
  return http.createServer((q, s) => {
    let p; try { p = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { s.writeHead(400); return s.end(); }
    const [root, rel] = p.startsWith('/reader/') ? [READER, p.slice(8)] : [STUDIO, p.slice(1) || 'index.html'];
    const f = path.resolve(root, rel);
    if (!f.startsWith(root + path.sep) || !TYPES[path.extname(f)] || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)], 'Cache-Control': 'no-store' }); s.end(fs.readFileSync(f));
  }).listen(port, '127.0.0.1');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { const port = Number(process.argv[2]) || 8795; serve(port); console.log(`Koru Studio: http://127.0.0.1:${port}  (Ctrl+C to stop)`); }
