import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createService } from './service.mjs';

export function createHandler(service, { origin = 'http://localhost:5173', port = 8787 } = {}) {
  const csrf = randomBytes(32).toString('hex');
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const json = (code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host)) return json(403, { error: 'Invalid host.' });
    const url = new URL(req.url, `http://localhost:${port}`);
    try {
      if (url.pathname === '/callback' && req.method === 'GET') {
        await service.callback(url.searchParams);
        // Do not mount a second workout app: it could recover an active recording as interrupted.
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" });
        return res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Strava connected</title><body style="background:#101715;color:#eef4ef;font:18px system-ui;padding:3rem;max-width:40rem;margin:auto"><h1>Strava connected</h1><p>You can close this tab and return to your workout. Your trainer connection stays in the original tab.</p></body></html>');
      }
      if (req.headers.origin !== origin) return json(403, { error: 'Invalid origin.' });
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type, X-Strava-CSRF' }); return res.end();
      }
      if (req.method === 'GET' && url.pathname === '/status') return json(200, { ...service.status(), csrf });
      if (req.method !== 'POST' || req.headers['x-strava-csrf'] !== csrf) return json(403, { error: 'Invalid CSRF token.' });
      if (url.pathname === '/authorize') return json(200, { url: await service.authorize() });
      if (url.pathname === '/disconnect') { await service.disconnect(); return json(200, { ok: true }); }
      const match = url.pathname.match(/^\/uploads\/([a-zA-Z0-9-]{1,100})(\/poll)?$/);
      if (!match) return json(404, { error: 'Not found.' });
      if (match[2]) return json(200, await service.poll(match[1]));
      if (req.headers['content-type'] !== 'application/octet-stream') return json(415, { error: 'Expected FIT bytes.' });
      const chunks = []; let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 20 * 1024 * 1024) return json(413, { error: 'FIT exceeds 20 MiB.' });
        chunks.push(chunk);
      }
      const meta = { name: req.headers['x-strava-name'], description: req.headers['x-strava-description'] };
      return json(200, await service.upload(match[1], Buffer.concat(chunks), url.searchParams.get('retry') === '1', meta));
    } catch (e) { return json(e.status || 500, { error: e.status ? e.message : 'Local service error; pending activity retained.' }); }
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = 8787;
  const origin = process.env.STRAVA_APP_ORIGIN || 'http://localhost:5173';
  if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) throw new Error('App origin must be an explicit loopback HTTP origin.');
  const directory = process.env.STRAVA_DATA_DIR || join(homedir(), '.kickr-strava');
  // Exclusive lifetime lock prevents two processes from racing durable upload state.
  const { mkdir, open, unlink } = await import('node:fs/promises');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const lockPath = join(directory, 'service.lock');
  const lock = await open(lockPath, 'wx', 0o600);
  await lock.writeFile(String(process.pid));
  const service = await createService({ directory, clientId: process.env.STRAVA_CLIENT_ID, clientSecret: process.env.STRAVA_CLIENT_SECRET, redirectUri: `http://localhost:${port}/callback` });
  const server = http.createServer(createHandler(service, { origin, port }));
  const shutdown = () => server.close(async () => { await lock.close(); await unlink(lockPath); process.exit(0); });
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
  server.listen(port, '127.0.0.1', () => console.log(`Optional Strava service: http://localhost:${port}`));
}
