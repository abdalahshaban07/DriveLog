/**
 * Serves built pages the way `ng serve` does, for the browser tests on GitHub: any address
 * that is not a file gets index.html. Much lighter than the development server, so several
 * tests can run side by side.
 *
 *   node scripts/serve-spa.mjs <folder> <port>
 */
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(process.argv[2]);
const port = Number(process.argv[3]);
const TYPES = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.mjs': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

const size = (file) => {
  const info = statSync(file, { throwIfNoEntry: false });
  return info?.isFile() ? info.size : null;
};

createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const asked = join(root, normalize(path));
  const found = asked.startsWith(root) && size(asked) != null;
  if (!found && extname(path)) {
    response.writeHead(404).end();
    return;
  }
  const file = found ? asked : join(root, 'index.html');
  response.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'content-length': size(file),
    'cache-control': 'no-cache',
  });
  if (request.method === 'HEAD') response.end();
  else createReadStream(file).pipe(response);
}).listen(port, '127.0.0.1');
