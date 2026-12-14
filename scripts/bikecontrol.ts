import { createConnection } from 'node:net';
import { execFile } from 'node:child_process';
import type { Plugin, ViteDevServer, PreviewServer } from 'vite';
import { buildAppInfo, CLICK_ACTIONS } from '../src/connections/obc/obc';

// Each advertised ID represents a distinct BikeControl action (one pair per report).
const actions = Object.keys(CLICK_ACTIONS).map(Number);
export function bikeControl(): Plugin {
  function configure(server: ViteDevServer | PreviewServer) {
    server.middlewares.use('/api/bikecontrol', (req, res) => {
      const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
      if (req.method !== 'GET' || !loopback.includes(req.socket.remoteAddress ?? '') ||
          req.headers['sec-fetch-site'] !== 'same-origin' || req.headers.accept !== 'text/event-stream') {
        res.writeHead(403).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      res.write('retry: 3000\n\n');
      const status = (message: string) => res.write('event: status\ndata: ' + message + '\n\n');
      let socket: ReturnType<typeof createConnection> | undefined;
      // Resolve the port advertised by the Mac app. Always dial loopback.
      const resolve = execFile('/usr/bin/dns-sd', ['-L', 'BikeControl', '_openbikecontrol._tcp', 'local.']);
      let output = '';
      const timeout = setTimeout(() => resolve.kill(), 5000);
      resolve.stdout?.on('data', chunk => {
        output = (output + chunk).slice(-4096);
        const port = /can be reached at [^\s]+:(\d+)\s/.exec(output)?.[1];
        if (!port || socket || res.destroyed) return;
        resolve.kill();
        socket = createConnection({ host: '127.0.0.1', port: Number(port) }, () => {
          socket!.write(Buffer.from(buildAppInfo(actions)));
          status('BikeControl connected');
        });
        let pending = Buffer.alloc(0);
        socket.on('data', chunk => {
          pending = Buffer.concat([pending, chunk]);
          while (pending.length >= 3) {
            const [type, id, state] = pending;
            pending = pending.subarray(3);
            if (type === 1 && actions.includes(id) && state === 1) res.write('data: ' + id + '\n\n');
          }
        });
        socket.on('error', () => socket?.destroy());
        socket.on('close', () => res.end());
      });
      resolve.on('error', () => res.end());
      resolve.on('close', () => {
        clearTimeout(timeout);
        if (!socket) res.end();
      });
      res.on('close', () => { clearTimeout(timeout); resolve.kill(); socket?.destroy(); });
    });
  }
  return { name: 'local-bikecontrol', configureServer: configure, configurePreviewServer: configure };
}
