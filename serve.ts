// Local static file server for Bola Kilat (Node 22, standard library only).
// Usage: node serve.ts [--port 8080]

import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME_ROOT = resolve(fileURLToPath(new URL('./game', import.meta.url)));

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
};

function parsePortArg(argv: string[]): number {
  const flagIndex = argv.indexOf('--port');
  if (flagIndex === -1 || flagIndex + 1 >= argv.length) {
    return 8080;
  }
  const parsed = Number(argv[flagIndex + 1]);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    return 8080;
  }
  return parsed;
}

const listenPort = parsePortArg(process.argv.slice(2));

const server = createServer((req, res) => {
  const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
  let cleanPath: string;
  try {
    cleanPath = decodeURIComponent(parsedUrl.pathname);
  } catch {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Invalid URL encoding');
    return;
  }

  if (cleanPath === '/' || cleanPath.endsWith('/')) {
    cleanPath += 'index.html';
  }

  const candidatePath = resolve(join(GAME_ROOT, normalize(cleanPath)));
  if (candidatePath !== GAME_ROOT && !candidatePath.startsWith(GAME_ROOT + sep)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  let fileSize = 0;
  try {
    const info = statSync(candidatePath);
    if (!info.isFile()) {
      throw new Error('Not a regular file');
    }
    fileSize = info.size;
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const extension = extname(candidatePath).toLowerCase();
  res.writeHead(200, {
    'content-type': CONTENT_TYPES[extension] ?? 'application/octet-stream',
    'content-length': fileSize,
    'cache-control': 'no-store',
  });
  createReadStream(candidatePath).pipe(res);
});

server.listen(listenPort, '127.0.0.1', () => {
  console.log(`Bola Kilat serving game/ at http://localhost:${listenPort}`);
});
