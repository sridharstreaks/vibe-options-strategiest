import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { handleDesk } from './desk.mjs';

const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };

export function makeServer(env = process.env, fetcher = fetch) {
  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
    const fail = (code, error) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error }));
    };
    try {
      const port = res.socket.localPort;
      const host = req.headers.host;
      const origin = 'http://' + host;
      if (!['127.0.0.1:' + port, 'localhost:' + port].includes(host) ||
          (req.headers.origin && req.headers.origin !== origin) ||
          req.headers['sec-fetch-site'] === 'cross-site') {
        return fail(403, 'Only local, same-origin requests are accepted.');
      }
      const url = new URL(req.url, origin);
      if (url.origin !== origin) return fail(403, 'Invalid origin.');
      if (url.pathname.startsWith('/api/desk/')) {
        if (req.headers['x-vibe-local'] !== '1') return fail(403, 'Open the app on localhost.');
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 80000) return fail(413, 'Request too large.');
          chunks.push(chunk);
        }
        const request = new Request(url, {
          method: req.method, headers: { origin: req.headers.origin || '', 'content-type': 'application/json' },
          body: req.method === 'POST' ? Buffer.concat(chunks) : undefined
        });
        const result = await handleDesk(request, env, fetcher, true);
        res.writeHead(result.status, { 'Content-Type': 'application/json' });
        res.end(await result.text());
        return;
      }
      const path = url.pathname === '/' ? '/index.html' : url.pathname;
      if (req.method !== 'GET' || !/^\/[a-z0-9-]+\.(html|css|js|svg)$/.test(path)) return fail(404, 'Unknown file.');
      const bytes = await readFile(fileURLToPath(new URL('../public' + path, import.meta.url)));
      res.writeHead(200, { 'Content-Type': types[path.split('.').pop()] + '; charset=utf-8' });
      res.end(bytes);
    } catch (error) {
      fail(error.code === 'ENOENT' ? 404 : 500, 'Request unavailable.');
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.PORT || 8787);
  makeServer().listen(port, '127.0.0.1', () => console.log('Open http://127.0.0.1:' + port));
}
