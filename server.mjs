// Serves ONLY the files listed here, on this Mac only. Safe to put behind a tunnel:
// nothing else in the folder, or on the computer, can be asked for.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const JS = 'text/javascript; charset=utf-8', root = new URL('.', import.meta.url);
const FILES = {
  'index.html': 'text/html; charset=utf-8', 'app.js': JS, 'engine.js': JS, 'sound.js': JS,
  'vendor/vision_bundle.mjs': JS, 'vendor/wasm/vision_wasm_internal.js': JS,
  'vendor/wasm/vision_wasm_internal.wasm': 'application/wasm', 'vendor/hand_landmarker.task': 'application/octet-stream',
};
const big = new Map();
function load(name) {
  if (big.has(name)) return big.get(name);
  const raw = readFileSync(new URL(name, root));
  const file = { raw, gz: name.endsWith('.task') ? null : gzipSync(raw), tag: '"' + createHash('sha1').update(raw).digest('hex') + '"' };
  if (name.startsWith('vendor/')) big.set(name, file);   // the app's own files are read fresh, so edits show on reload
  return file;
}
Object.keys(FILES).forEach(load);

const port = Number(process.env.PORT || 8790);
http.createServer((req, res) => {
  const path = (req.url || '/').split('?')[0], name = path === '/' ? 'index.html' : path.slice(1);
  if (!Object.hasOwn(FILES, name) || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404); return res.end('Not found'); }
  const f = load(name), zip = f.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const head = {
    'Content-Type': FILES[name], ETag: f.tag, Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    // Google's hand tracking library can report usage statistics to Google. This stops it.
    'Content-Security-Policy': "connect-src 'self' https://storage.googleapis.com",
    'Cache-Control': name.startsWith('vendor/') ? 'public, max-age=2592000' : 'no-cache',
  };
  if (req.headers['if-none-match'] === f.tag) { res.writeHead(304, head); return res.end(); }
  const body = zip ? f.gz : f.raw;
  if (zip) head['Content-Encoding'] = 'gzip';
  res.writeHead(200, { ...head, 'Content-Length': body.length });
  res.end(req.method === 'HEAD' ? undefined : body);
}).listen(port, '127.0.0.1', () => console.log(`Air strings: http://localhost:${port}`));
