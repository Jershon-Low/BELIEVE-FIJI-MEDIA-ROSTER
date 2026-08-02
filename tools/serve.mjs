/** Minimal static server for local checks. Run: node tools/serve.mjs */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const TYPES = {
  html: 'text/html', js: 'text/javascript', json: 'application/json',
  webmanifest: 'application/manifest+json', csv: 'text/csv', css: 'text/css',
};

const root = new URL('../', import.meta.url);

createServer(async (request, response) => {
  const path = decodeURIComponent(request.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
  const resolved = new URL(path, root);
  if (!resolved.pathname.startsWith(root.pathname)) {
    response.writeHead(404).end('Not found');
    return;
  }
  try {
    const body = await readFile(resolved);
    response.writeHead(200, { 'content-type': TYPES[path.split('.').pop()] ?? 'text/plain' });
    response.end(body);
  } catch {
    response.writeHead(404).end('Not found');
  }
}).listen(8080, '127.0.0.1', () => console.log('http://localhost:8080'));
