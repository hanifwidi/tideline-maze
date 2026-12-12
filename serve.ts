// Local preview server for TIDELINE: serves game/ as static files so the
// maze can be played and photographed in a desktop browser. Standard
// library only, binds to localhost, answers nothing outside game/.
import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const gameRoot = join(repoRoot, 'game');
const port = Number(process.env.PORT || 8080);

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function resolveGameFile(urlPath: string): string | null {
  const clean = normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, '');
  const relative = clean === '/' || clean === '.' ? 'index.html' : clean.replace(/^[/\\]/, '');
  const full = join(gameRoot, relative);
  if (!full.startsWith(gameRoot)) return null;
  try {
    return statSync(full).isFile() ? full : null;
  } catch {
    return null;
  }
}

const server = createServer((request, response) => {
  const url = new URL(request.url || '/', 'http://localhost');
  const file = resolveGameFile(url.pathname);
  if (file === null) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('not found: ' + url.pathname);
    return;
  }
  const type = CONTENT_TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
  response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
  response.end(readFileSync(file));
});

server.listen(port, '127.0.0.1', () => {
  console.log('TIDELINE preview at http://localhost:' + port + '/ (serving game/)');
});
