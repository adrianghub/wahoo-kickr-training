import { randomUUID } from 'node:crypto';
import { createConnection } from 'node:net';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Plugin, ViteDevServer, PreviewServer } from 'vite';
import { buildAppInfo, CLICK_ACTIONS, OBC_HUD_TOGGLE, OBC_SELECT, OBC_SKIP } from '../src/connections/obc/obc';

// Each advertised ID represents a distinct controller action (one pair per report).
// Swift Click's continuous Move Left/Right actions deliver both edges.
const moveLeft = 0x18;
const moveRight = 0x19;
const actions = Object.keys(CLICK_ACTIONS).map(Number);
// Local shortcuts are separate from the actions advertised to OBC clients.
const shortcuts = new Map([['Z', OBC_HUD_TOGGLE], ['A', OBC_SELECT], ['Y', OBC_SKIP]]);

export function swiftClick(): Plugin {
  function configure(server: ViteDevServer | PreviewServer) {
    const focusHandlers = new Map<string, (state: string) => void>();
    server.middlewares.use('/api/swift-click', (req, res) => {
      const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
      if (!loopback.includes(req.socket.remoteAddress ?? '') || req.headers['sec-fetch-site'] !== 'same-origin') {
        res.writeHead(403).end();
        return;
      }
      const focus = /^\/focus\/([a-f0-9-]+)\/(foreground|background)$/.exec(req.url ?? '');
      if (req.method === 'POST' && focus) {
        focusHandlers.get(focus[1])?.(focus[2]);
        res.writeHead(204).end();
        return;
      }
      if (req.method !== 'GET' || req.headers.accept !== 'text/event-stream') {
        res.writeHead(403).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      res.write('retry: 3000\n\n');
      const status = (message: string) => res.write('event: status\ndata: ' + message + '\n\n');
      let socket: ReturnType<typeof createConnection> | undefined;
      const browse = spawn('/usr/bin/dns-sd', ['-Z', '_openbikecontrol._tcp', 'local.']);
      const lines = createInterface({ input: browse.stdout });
      const candidates = new Set<number>();
      const timeout = setTimeout(() => res.end(), 5000);
      function stopDiscovery() {
        clearTimeout(timeout);
        lines.close();
        browse.kill();
      }
      function connectNext() {
        if (socket || res.destroyed || res.writableEnded) return;
        const port = candidates.values().next().value;
        if (!port) return;
        candidates.delete(port);
        let connected = false;
        // Only accept connections to bridges running on this Mac.
        const client = createConnection({ host: '127.0.0.1', port }, () => {
          connected = true;
          stopDiscovery();
          // Swift Click forwards shifts exclusively to its MyWhoosh profile.
          client.write(Buffer.from(buildAppInfo([...actions, moveLeft, moveRight], 'mywhoosh')));
          status('Swift Click connected');
          if (process.platform === 'darwin') {
            const helper = spawn('/usr/bin/swift', ['scripts/click-shortcuts.swift'], {
              cwd: server.config.root, stdio: ['pipe', 'pipe', 'inherit'],
            });
            const token = randomUUID();
            helper.stdin.on('error', () => helper.kill());
            focusHandlers.set(token, state => {
              if (helper.stdin.writable) helper.stdin.write(state + '\n');
            });
            res.write('event: focus-token\ndata: ' + token + '\n\n');
            const keys = createInterface({ input: helper.stdout });
            keys.on('line', key => {
              if (res.destroyed || res.writableEnded) return;
              if (key === 'ready') status('Swift Click + shortcuts connected');
              const id = shortcuts.get(key);
              if (id !== undefined) res.write('data: ' + id + '\n\n');
            });
            helper.on('error', error => console.warn('Swift Click shortcuts:', error.message));
            helper.on('close', () => {
              if (!res.destroyed && !res.writableEnded) status('Swift Click connected · shortcuts unavailable');
            });
            res.once('close', () => {
              focusHandlers.delete(token);
              keys.close();
              helper.stdin.end();
              helper.kill();
            });
          }
        });
        socket = client;
        let pending = Buffer.alloc(0);
        client.on('data', chunk => {
          pending = Buffer.concat([pending, chunk]);
          while (pending.length >= 3) {
            const [type, id, state] = pending;
            pending = pending.subarray(3);
            if (type === 1 && (id === moveLeft || id === moveRight) && (state === 0 || state === 1)) {
              const direction = id === moveRight ? 1 : -1;
              res.write('event: hold\ndata: ' + JSON.stringify({ direction, pressed: state === 1 }) + '\n\n');
            }
            if (type === 1 && actions.includes(id) && state === 1) res.write('data: ' + id + '\n\n');
          }
        });
        client.on('error', () => client.destroy());
        client.on('close', () => {
          socket = undefined;
          if (connected) res.end();
          else connectNext();
        });
      }
      lines.on('line', line => {
        // Bonjour escapes spaces as decimal 032 in zone output.
        const record = /^Swift Click(?:-\d+| \(\d+\))?\._openbikecontrol\._tcp\s+SRV\s+\d+\s+\d+\s+(\d+)\s/i.exec(line.replaceAll('\\032', ' '));
        if (!record) return;
        const port = Number(record[1]);
        if (port < 1 || port > 65535) return;
        candidates.add(port);
        connectNext();
      });
      browse.on('error', () => res.end());
      browse.on('close', () => { if (!socket) res.end(); });
      res.on('close', () => {
        stopDiscovery();
        socket?.destroy();
      });
    });
  }
  return { name: 'local-swift-click', configureServer: configure, configurePreviewServer: configure };
}
