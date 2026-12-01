import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Keep the normal dev command independent of the optional Strava service.
export function startDevelopment(spawnProcess = spawn, runtime = process) {
  const cwd = fileURLToPath(new URL('../', import.meta.url));
  const children = [];
  let stopping = false;
  const stop = (code = 0) => {
    if (stopping) return;
    stopping = true;
    runtime.exitCode = code;
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    }
  };
  runtime.once('SIGINT', () => stop());
  runtime.once('SIGTERM', () => stop());
  for (const args of [
    ['--env-file=.env.local', 'packages/strava-local/server.mjs'],
    ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5173', '--strictPort'],
  ]) {
    const child = spawnProcess(runtime.execPath, args, { cwd, stdio: 'inherit' });
    children.push(child);
    child.once('error', () => {
      console.error('Could not start local development. Check Node and installed dependencies.');
      stop(1);
    });
    child.once('exit', code => stop(code ?? 1));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startDevelopment();
